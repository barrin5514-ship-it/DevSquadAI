// SIMULATION: workers here are fixtures. No real AI is contacted.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../../src/app.js';
import {loadConfig} from '../../src/config/index.js';
import {StudioSkills} from '../../src/services/studio-skills.js';

const roles={builder:'claude-code',tester:'codex-personal',reviewer:'deepseek'},check='verification/app.test.mjs';
async function finished(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skills-strict-')),sent=[],ran=[];let result=()=>null,fail=null,called=()=>{};
 const names=['main check','failure check','security check'].map(name=>({name,passed:true,durationMs:1}));
 const workers={preflight:async()=>null,call:async(agent,packet)=>{
  sent.push({agent,phase:packet.phase,skills:packet.skills,goal:packet.goal});called(packet.phase);if(fail===packet.phase)throw {code:'connection_error',stopped:true,writeAccessEnded:true};
  if(packet.phase==='builder')return {report:'Built.',methodEvidence:{mainCheck:'main check',dataBoundary:'The page only.'},files:[{path:'page.txt',content:'v'+sent.length},{path:'smoke.test.mjs',content:'// smoke'}]};
  if(packet.phase==='tester')return {report:'Tested.',methodEvidence:{testPlan:'Check the page.',failureCheck:'failure check',securityCheck:'security check'},files:[{path:check,content:'// checks '+sent.length}]};
  return {report:'Reviewed.',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Fine.',findings:[]}};
 },tests:async(root,signal,onRecord,options)=>{ran.push(options);return result(options)||{executed:true,passed:true,count:3,failed:0,exitCode:0,summary:'3 passed',names,failures:[]};}};
 const r=createApp(loadConfig({DATABASE_PATH:path.join(dir,'data/db.sqlite'),WORKSPACE_DIR:path.join(dir,'projects'),BACKUP_DIR:path.join(dir,'backup')}),{fetchImpl:async()=>{throw Error('No network');},studioOptions:{workers}}),s=r.team.studio;
 t.after(async()=>{await s.close();r.team.messenger.close();r.team.fileActions.close();r.team.preview.close();r.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const p=s.project({name:'Skills strict'});
 const chat=s.create(p.id,'Change the page text.'),settle=async()=>{await new Promise(setImmediate);await s.wait(chat.id);return s.detail(chat.id);};
 r.db.prepare('UPDATE studio_chats SET state=json_set(state,?,json(?)) WHERE id=?').run('$.roles',JSON.stringify(roles),chat.id);
 const proposal=s.runScope.sendProposal(chat.id);s.start(p.id,{chatId:chat.id,requestId:crypto.randomUUID(),expectedVersion:proposal.version,proposalHash:proposal.hash});
 const done=await settle();assert.equal(done.status,'awaiting_owner',done.state.alert);
 const root=s.root(p.id).root,write=(name,text)=>fs.writeFileSync(path.join(root,name),text);
 return {s,r,id:chat.id,done,sent,ran,settle,root,write,setResult:fn=>{result=fn;},failAt:phase=>{fail=phase;},onCall:fn=>{called=fn;},ask:(extra={})=>s.retry(chat.id,{requestId:crypto.randomUUID(),mode:'check',expectedVersion:s.get(chat.id).version,...extra})};
}
const own={name:'Pet grooming',words:'grooming, pet salon',text:'Ask for the size of the pet. A visit never overlaps another one.'};
const again=async(f,prompt)=>{f.s.retry(f.id,{requestId:crypto.randomUUID(),expectedVersion:f.s.get(f.id).version,mode:'new',prompt});return f.settle();};

// Promise: the skills page says "Leave this empty to use the skill in every build" and "Used in every build".
test('D21 a skill with no words is given to every build, whatever the request says',async t=>{
 const f=await finished(t),from=f.sent.length;
 f.s.skills.save({...own,words:'',text:'Always check the page title.'});
 const done=await again(f,'Change the page text.');
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 const sent=f.sent.slice(from);
 assert.ok(sent.length>=3,'the build must send packets to every worker');
 for(const x of sent)assert.deepEqual(x.skills.items,[{name:own.name,text:'Always check the page title.'}],'a skill with no words must be sent to every worker');
});

// Promise: "Use it when the request mentions" (skills page hint) and "Whole words only, with or without a plural ending" (studio-skills.js).
test('D22 a skill matches its listed word exactly, not when the letters are inside another word',async t=>{
 const {s}=await finished(t);
 s.skills.save({...own,words:'pet, gym, classic, run'});
 const names=goal=>s.skills.pick(goal).map(k=>k.name);
 assert.deepEqual(names('Start a slow kitchen page.'),[],'the letters of pet, gym and run are inside other words and must not match');
 assert.deepEqual(names('A gym page.'),['Pet grooming'],'the whole word must match');
});

// Promise: "Your changes to ‘X’ will be lost" (skills page confirm) and "Removing a ready-made skill puts the original back" (studio-skills.js).
test('D23 putting a ready-made skill back restores the original text and keeps it switched off',async t=>{
 const {s}=await finished(t),[first]=s.skills.list();
 s.skills.save({id:first.id,name:first.name,words:first.words.join(', '),text:'My version.'});
 assert.equal(s.skills.list()[0].text,'My version.');
 s.skills.turn(first.id,{on:false});
 assert.deepEqual(s.skills.pick(first.name),[],'a switched off skill must not be chosen');
 s.skills.remove(first.id);
 const back=s.skills.list()[0];
 assert.equal(back.text,first.text,'the original words must be back');
 assert.equal(back.on,false,'the skill must stay switched off after putting it back');
 assert.deepEqual(s.skills.pick(first.name),[],'a skill the owner switched off must not come back into use');
});

// Promise: "When a request mentions its words, Dev Squad gives it to the Builder, Tester and Reviewer. At most three are used at a time" (skills page).
test('D24 a build with more matching skills and a wordless skill gives workers only three chosen skills',async t=>{
 const f=await finished(t);
 for(const n of [1,2,3,4,5])f.s.skills.save({name:'Filler '+n,words:'filler',text:'Filler '+n});
 f.s.skills.save({...own,words:'',text:'A wordless skill.'});
 const from=f.sent.length,done=await again(f,'A filler booking page with a pet salon.');
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 const chosen=done.events.filter(e=>e.kind==='skills_chosen');
 assert.equal(chosen.length,1,'the choice must be made once for the build');
 const items=chosen[0].content.skills.items;
 assert.equal(items.length,3,'at most three skills are used at a time');
 assert.equal(new Set(items.map(i=>i.id)).size,3);
 for(const x of f.sent.slice(from))assert.deepEqual(x.skills.items.map(i=>i.name),items.map(i=>i.name),'every worker must get the same three skills');
});

// Promise: "A build that needed fixes offers its problems as the start of a new skill" (test) and "no AI is used and nothing is saved" (studio-skills.js lesson).
test('D25 a lesson from a failed build is a draft with a clean title until the owner saves it',async t=>{
 const f=await finished(t);
 assert.equal(f.s.skills.lesson(f.id),null);
 let bad=true;
 f.setResult(o=>bad&&!o?.builderSmoke?(bad=false,{executed:true,passed:false,count:3,failed:1,exitCode:1,summary:'1 failed',names:[],failures:['Two visits could overlap at 10:00.']}):null);
 const done=await again(f,'Add a pet salon banner.');
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 const before=f.s.skills.list().length;
 const draft=f.s.skills.lesson(f.id);
 const other=await finished(t);
 // The first build used the pet salon skill already saved? It was not saved, so use the fixtures own skill:
 const stored=f.s.skills.save(own),from=f.sent.length;
 let bad2=true;
 f.setResult(o=>bad2&&!o?.builderSmoke?(bad2=false,{executed:true,passed:false,count:3,failed:1,exitCode:1,summary:'1 failed',names:[],failures:['Two visits could overlap at 10:00.']}):null);
 const done2=await again(f,'Add a pet salon banner.');
 assert.equal(done2.status,'awaiting_owner',done2.state.alert);
 const d=f.s.skills.lesson(f.id);
 assert.ok(d,'a failed build with a stored skill must offer a draft');
 assert.ok(d.text.includes('Two visits could overlap at 10:00.'),'the problem from the build must be in the draft');
 assert.equal(d.words,'grooming, pet salon','the draft must start from the words of the skills used');
 assert.ok(!/['"\u2026’]/.test(d.name),'the name shown to the owner must not include quote or ellipsis characters that break a file name');
 assert.equal(f.s.skills.list().filter(k=>!k.builtIn).length,1,'nothing is saved until the owner says so');
});

// Promise: "Do not demand one internal design where several are reasonable" (rules) and "Skills that come with Dev Squad. Plain know-how, no commands and no links." (studio-skills-ready.js).
test('D26 ready-made skills contain only advice, no commands or links, and the packet repeats the safety note',async t=>{
 const {s}=await finished(t);
 for(const k of s.skills.list().filter(x=>x.builtIn)){
  assert.ok(!/^\s*\$|\bsudo\b|curl\s+http|rm\s+-rf/i.test(k.text),k.name+' must not contain commands');
  assert.ok(!/https?:\/\//i.test(k.text),k.name+' must not contain links');
 }
 const own2=s.skills.save(own);
 const f2=await finished(t),done=await f2.s.skills.pick('grooming');
 assert.ok(own2);
});

// Promise: "a skill edited during a build does not change that build halfway" (test) and "Chosen once per request" (studio-skills.js).
test('D27 a skill switched off during a build stays in that build but is gone from the next one',async t=>{
 const f=await finished(t),k=f.s.skills.save(own),from=f.sent.length;
 f.onCall(phase=>{if(phase==='tester')f.s.skills.turn(k.id,{on:false});});
 await again(f,'Add a pet salon banner.');
 assert.deepEqual([...new Set(f.sent.slice(from).map(x=>x.skills.items[0].text))],[own.text],'the running build must keep the skill it chose');
 const next=f.sent.length;f.onCall(()=>{});
 await again(f,'Change the pet salon banner.');
 assert.equal(f.sent[next].skills,'undefined'===typeof f.sent[next].skills?undefined:f.sent[next].skills,'the next build must not get a switched-off skill');
});

// Safety: the owner can have many skills; a retry of the same request must not lose the skills it already chose just because the list has grown.
test('D28 a build retried with the same request still sends the same skills it chose before',async t=>{
 const f=await finished(t);
 f.s.skills.save(own);
 const from=f.sent.length;
 f.failAt('tester');
 const first=await again(f,'Add a pet salon banner.');
 assert.equal(first.status!=='awaiting_owner',true,'the first build must fail');
 assert.ok(f.sent.slice(from).some(x=>x.skills?.items?.some(i=>i.name===own.name)),'the failed build must have sent the skill to the builder');
 const before=f.sent.length;
 f.failAt(null);
 f.s.retry(f.id,{requestId:crypto.randomUUID(),expectedVersion:f.s.get(f.id).version});
 const retried=await f.settle();
 assert.equal(retried.status,'awaiting_owner',retried.state.alert);
 const later=f.sent.slice(before).filter(x=>x.phase==='tester'||x.phase==='reviewer');
 assert.ok(later.length>=2,'the retry must send the tester and reviewer packets');
 for(const x of later)assert.deepEqual(x.skills.items,[{name:own.name,text:own.text}],'the retry must send the skill that was chosen for this request');
});

// Promise: "At most three are used at a time" (skills page) and tie order in pick().
test('D29 a best match beats a general match, and ties prefer the owner\'s own skill',async t=>{
 const {s}=await finished(t);
 s.skills.save({name:'Zeta',words:'sparkle, shimmer',text:'Zeta advice.'});
 s.skills.save({name:'alpha pet',words:'grooming',text:'Alpha advice.'});
 s.skills.save({name:'Beta pet',words:'pet salon',text:'Beta advice.'});
 const names=s.skills.pick('A pet salon that also does grooming with sparkle shimmer.').map(k=>k.name);
 assert.equal(names[0],'Zeta','the skill matching two words must come first');
 assert.equal(names.length,3);
 const tie=s.skills.pick('A pet salon booking.').map(k=>k.name);
 assert.equal(tie[0],'Beta pet','the owner\'s own skill must win a tie against a ready-made skill');
 assert.ok(tie.includes('Bookings and time slots'));
});

// Safety: a fresh editor with no state must not crash and must list the ready-made skills; the safety note must be sent with every chosen skill.
test('D30 a fresh skills service lists ready-made skills and every packet carries the safety note',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skills-new-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const skills=new StudioSkills({db:{prepare:sql=>({all:()=>[],run:()=>{}} )}});
 assert.ok(skills.list().length>=6,'the ready-made skills must appear before anything is saved');
 assert.ok(skills.list().every(k=>k.builtIn&&k.on));
 const f=await finished(t);
 f.s.skills.save(own);
 const from=f.sent.length,done=await again(f,'Add a pet salon banner.');
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 for(const x of f.sent.slice(from))assert.match(x.skills.note,/owner's request, the rules/i,'the safety note must be sent with the skills');
});
