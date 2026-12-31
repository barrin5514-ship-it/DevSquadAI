// Skills: short know-how the owner keeps for the team. Text only. A skill can
// never run anything, and the owner's request and the rulebook outrank it.
import {randomUUID} from 'node:crypto';
import {ApiError} from '../middleware/errors.js';
import {hasVisibleText} from '../middleware/ai-validation.js';
import {hashText} from './project-files.js';
import {safeWorkspaceContent} from './workspace-inspection.js';
import {readyMade} from './studio-skills-ready.js';

const MOST=3,limits={name:80,words:400,text:6000,own:200},now=()=>new Date().toISOString();
const split=words=>[...new Set(words.split(/[,\n]/).map(w=>w.trim().toLowerCase()).filter(Boolean))];
const NOTE="Know-how the owner keeps for the team. Use what fits this project. The owner's request, the rules and the blueprint outrank it. Do not add a feature only because a skill mentions it.";
const LOOK="How the screens should look and work for people. This applies to what people see, not to code without a screen. The owner's request, the rules and the blueprint outrank it. In a small change, keep the look the project already has.";
const SCREEN=/\.(html?|css|jsx|tsx|vue|svelte)$/i;
// Whole words only, with or without a plural ending.
const says=(text,word)=>new RegExp('(?<![\\p{L}\\p{N}])'+word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+')+'(?:e?s)?(?![\\p{L}\\p{N}])','iu').test(text);

export class StudioSkills{
 constructor(studio){this.studio=studio;this.db=studio.db;this.limits=limits;}
 list(){
  const rows=new Map(this.db.prepare('SELECT * FROM studio_skills ORDER BY name COLLATE NOCASE').all().map(r=>[r.id,r])),shape=(r,ready)=>({id:r.id,name:r.name,words:split(r.words),text:r.text,on:!!r.is_on,builtIn:!!ready,screens:!!ready?.screens,changed:!!ready&&(r.name!==ready.name||r.text!==ready.text||split(r.words).join()!==split(ready.words).join())});
  const ready=readyMade.map(k=>shape(rows.get(k.id)||{...k,is_on:1},k)),known=new Set(readyMade.map(k=>k.id));
  return [...ready,...[...rows.values()].filter(r=>!known.has(r.id)).map(r=>shape(r))];
 }
 find(id){const found=this.list().find(k=>k.id===id);if(!found)throw new ApiError(404,'That skill was not found. Refresh the page.');return found;}
 write(k){this.db.prepare('INSERT INTO studio_skills VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,words=excluded.words,text=excluded.text,is_on=excluded.is_on,updated_at=excluded.updated_at').run(k.id,k.name,k.words.join(', '),k.text,k.on?1:0,now());return this.find(k.id);}
 save(body){
  this.studio.team.fields(body,['id','name','words','text'],['name','text']);const {name,words='',text}=body;
  if(!hasVisibleText(name)||name.trim().length>limits.name)throw new ApiError(400,'Give the skill a name of at most '+limits.name+' characters.');
  if(typeof words!=='string'||words.length>limits.words)throw new ApiError(400,'Keep the words under '+limits.words+' characters, with commas between them.');
  if(!hasVisibleText(text)||text.length>limits.text)throw new ApiError(400,'Write what the team should know, in at most '+limits.text.toLocaleString('en-US')+' characters.');
  safeWorkspaceContent(this.studio,{name,words,text});
  const old=body.id===undefined?null:this.find(body.id),list=this.list();
  if(list.some(k=>k.id!==old?.id&&k.name.toLowerCase()===name.trim().toLowerCase()))throw new ApiError(409,'You already have a skill with that name.');
  if(!old&&list.length>=limits.own)throw new ApiError(409,'You have '+limits.own+' skills. Remove one first.');
  return this.write({id:old?.id||randomUUID(),name:name.trim(),words:split(words),text:text.trim(),on:old?old.on:true});
 }
 turn(id,body){this.studio.team.fields(body,['on'],['on']);if(typeof body.on!=='boolean')throw new ApiError(400,'Choose on or off.');return this.write({...this.find(id),on:body.on});}
 // Removing a ready-made skill puts the original back. One that was switched off stays off.
 remove(id){
  const old=this.find(id),ready=readyMade.find(k=>k.id===id);
  if(ready&&this.list().some(k=>k.id!==id&&k.name.toLowerCase()===ready.name.toLowerCase()))throw new ApiError(409,'Another skill is now called “'+ready.name+'”. Rename that one first, then put this one back.');
  this.db.prepare('DELETE FROM studio_skills WHERE id=?').run(id);
  if(ready&&!old.on)this.turn(id,{on:false});
  return this.list();
 }
 pick(goal){
  return this.list().filter(k=>k.on&&!k.screens).map(k=>({...k,hits:k.words.length?k.words.filter(w=>says(goal,w)).length:0.5})).filter(k=>k.hits).sort((a,b)=>b.hits-a.hits||Number(a.builtIn)-Number(b.builtIn)).slice(0,MOST).map(({id,name,text})=>({id,name,text}));
 }
 // Used when the request is about a screen, or the project already has one.
 design(goal,files=[]){
  const has=files.some(name=>SCREEN.test(name));
  return this.list().filter(k=>k.on&&k.screens&&(has||!k.words.length||k.words.some(w=>says(goal,w)))).map(({id,name,text})=>({id,name,text}));
 }
 // Chosen once per request, so an edit cannot change a build halfway.
 forRun(job,files=[]){
  const goal=job.state.goal,key=hashText(JSON.stringify([goal,job.state.attempt||1]));if(job.state.design?.key!==key){const items=this.design(goal,files);if(items.length||job.state.design?.items.length)job=this.studio.change(job.id,job.status,{design:{key,items}},'design_chosen');}
  if(job.state.skills?.key===key)return job;
  const items=this.pick(goal);if(!items.length&&!job.state.skills?.items.length)return job;
  return this.studio.change(job.id,job.status,{skills:{key,items}},'skills_chosen');
 }
 packet(job){
  const plain=list=>list.map(({name,text})=>({name,text})),items=job.state.skills?.items,design=job.state.design?.items;
  return {...(items?.length?{skills:{note:NOTE,items:plain(items)}}:{}),...(design?.length?{design:{note:LOOK,items:plain(design)}}:{})};
 }
 // Reminders about the team's own paperwork are not lessons.
 // A starting point written from saved findings. No AI is used and nothing is saved.
 lesson(chatId){
  const job=this.studio.get(chatId),found=this.db.prepare("SELECT content FROM studio_events WHERE chat_id=? AND kind='correction_started' ORDER BY id").all(chatId).flatMap(r=>JSON.parse(r.content).findings||[]).filter(f=>typeof f==='string'&&f.trim()&&!/methodEvidence|^The Builder smoke test/.test(f)).map(f=>f.replace(/\s+/g,' ').trim().slice(0,400));
  const problems=[...new Set(found)].slice(0,8);
  const used=new Set((job.state.skills?.items||[]).map(k=>k.id)),words=this.list().filter(k=>used.has(k.id)).flatMap(k=>k.words);
  // Without words it would be used in every build, so start from the ones that fit this one.
  while(words.join(', ').length>limits.words)words.pop();
  const title=job.title.length>60?job.title.slice(0,60).replace(/\s+\S*$/,'')+'…':job.title;
  return problems.length?{name:'Lessons from “'+title+'”',words:[...new Set(words)].join(', '),text:'These problems came up in an earlier build. Check for them before saying the work is done:\n'+problems.map(f=>'- '+f).join('\n')}:null;
 }
}
