// Send to Build: a plan the owner confirmed on the Ask page becomes a project,
// and the chosen team starts on it. Pressing "Build it" is the owner's Send.
import {ApiError} from '../middleware/errors.js';
import {hasVisibleText} from '../middleware/ai-validation.js';
import {defaultRoles} from './big-three.js';
import {directWorkers} from './direct-team.js';
import {safeWorkspaceContent} from './workspace-inspection.js';
import {pickTeam,teamHistory} from './team-picker.js';

const MAX_BYTES=20000; // The team reads at most 24,000 bytes of task.
const clean=value=>typeof value==='string'?value.replace(/\s*\n\s*/g,' ').trim():'';
const list=(title,items)=>items.length?'\n\n'+title+':\n'+items.map(item=>'- '+item).join('\n'):'';

// The stated goal stays the same for every plan. Dev Squad picks how to work
// from it, so a word like "repair" in the plan cannot turn a new build into a bug fix.
export function planText(name,plan){
 if(!plan||typeof plan!=='object'||!hasVisibleText(plan.about))throw new ApiError(400,'Say what you want built first.');
 const lines=value=>{if(value!==undefined&&!Array.isArray(value))throw new ApiError(400,'That plan could not be read. Write it up again.');return (value||[]).map(clean).filter(Boolean);};
 if(plan.answers!==undefined&&!Array.isArray(plan.answers))throw new ApiError(400,'That plan could not be read. Write it up again.');
 if(plan.said!==undefined&&typeof plan.said!=='string')throw new ApiError(400,'That plan could not be read. Write it up again.');
 const said=(plan.said||'').trim();
 const answers=(plan.answers||[]).map(a=>({question:clean(a?.question),answer:clean(a?.answer)})).filter(a=>a.question);
 const text='Main goal: build this new project end to end.\n\nThe owner planned it in a chat and confirmed the plan below. Follow all of it.\n\nProject: '+clean(name)+'\nWhat it is: '+plan.about.trim()+
  (clean(plan.users)?'\nWho will use it: '+clean(plan.users):'')+
  list('Must be true of the finished project',lines(plan.must))+
  list('It is done when',lines(plan.checks))+
  (said?'\n\nThe owner’s own words from the chat, oldest first. A small model wrote the plan above, with its checks, and can get things wrong. Where the two differ, follow the owner’s words, and the newest message first:\n<owner>\n'+said+'\n</owner>':'')+
  list('Changed by the owner on the plan itself. These win over everything above',lines(plan.changed))+
  list('Decided by the owner',answers.filter(a=>a.answer).map(a=>a.question+' '+a.answer))+
  list('Not decided yet. Choose something simple and say what you chose',answers.filter(a=>!a.answer).map(a=>a.question));
 if(Buffer.byteLength(text)>MAX_BYTES)throw new ApiError(400,'This plan is too long for the team to read. Shorten it, or build it in two parts.');
 return text;
}

export class PlanBuilds{
 constructor(team){this.team=team;this.attempts=new Map();}
 // Groq, Gemini and NVIDIA only work as a set of three, which is chosen on the Build page.
 choices(){const direct=new Set(directWorkers(this.team).map(w=>w.id));return {roles:{...defaultRoles},workers:this.team.studio.roleManager.workers().filter(w=>!direct.has(w.id)).map(({id,name,configured})=>({id,name,configured:!!configured}))};}
 // Dev Squad's suggestion for one job. Nothing starts and nothing is saved.
 suggest(body){
  this.team.fields(body,['plan'],['plan']);
  if(!body.plan||typeof body.plan!=='object'||Array.isArray(body.plan))throw new ApiError(400,'Say what you want built first.');
  return pickTeam({plan:body.plan,workers:this.choices().workers,...teamHistory(this.team.db)});
 }
 // A second press, or a retry after a lost answer, joins the first attempt.
 start(body){
  this.team.fields(body,['requestId','name','folder','roles','plan'],['requestId','name','roles','plan']);
  if(typeof body.requestId!=='string'||!/^[A-Za-z0-9-]{1,100}$/.test(body.requestId))throw new ApiError(400,'That request could not be read. Refresh the page and try again.');
  const saved=this.team.db.prepare("SELECT id,project_id FROM studio_chats WHERE request_id=? OR id IN (SELECT chat_id FROM studio_events WHERE kind='run_requested' AND json_extract(content,'$.requestId')=?)").get(body.requestId,body.requestId);
  const text=planText(body.name,body.plan),other=()=>{throw new ApiError(409,'This build already started from a different plan. Open that project, or press Turn this into a project again to build the new plan.');};
  if(saved){
   this.team.studio.assertKept(saved.project_id);
   const sent=this.team.db.prepare("SELECT json_extract(content,'$.text') AS text FROM studio_events WHERE chat_id=? AND kind IN ('task','message') AND json_extract(content,'$.submissionId')=?").get(saved.id,body.requestId);
   if(sent?.text&&sent.text!==text)other();
   return {projectId:saved.project_id,chatId:saved.id};
  }
  let attempt=this.attempts.get(body.requestId)||this.unfinished(body.requestId);
  // Someone removed the new project's folder before the team started, so it begins again.
  if(!attempt.running&&attempt.projectId&&this.team.projectConnections.missing(attempt.projectId))attempt={};
  if(attempt.running&&attempt.text!==text)other();
  attempt.text=text;this.attempts.set(body.requestId,attempt);
  return attempt.running||=this.run(body,attempt).then(result=>{this.attempts.delete(body.requestId);return result;},error=>{if(attempt.projectId)attempt.running=null;else this.attempts.delete(body.requestId);throw error;});
 }
 // A project made before a restart, when the team had not started on it yet.
 unfinished(requestId){
  const made=this.team.db.prepare('SELECT project_id,chat_id FROM plan_builds WHERE request_id=?').get(requestId);if(!made)return {};
  try{this.team.studio.assertKept(made.project_id);return {projectId:made.project_id,chatId:made.chat_id};}catch{return {};}
 }
 note(requestId,{projectId,chatId}){this.team.db.prepare('INSERT INTO plan_builds VALUES (?,?,?,?) ON CONFLICT(request_id) DO UPDATE SET project_id=excluded.project_id,chat_id=excluded.chat_id').run(requestId,projectId,chatId||null,new Date().toISOString());}
 async run(body,attempt){
  const {studio,projectConnections}=this.team,text=planText(body.name,body.plan),roles=studio.roleManager.validate(body.roles);
  this.team.safe({text});safeWorkspaceContent(studio,{name:body.name,text});
  // If starting fails after this point, trying again carries on with the same project.
  if(!attempt.projectId){
   const folder=clean(body.folder),{receipt}=projectConnections.inspect({kind:'created',name:body.name,...(folder?{folder,initializeGit:true}:{})});
   attempt.projectId=(await projectConnections.confirm({receipt,confirmed:true})).project.id;this.note(body.requestId,attempt);
  }
  const {projectId}=attempt,settings=studio.roleManager.get(projectId);
  if(JSON.stringify(settings.roles)!==JSON.stringify(roles)){studio.roleManager.update(projectId,{version:settings.version,roles});attempt.chatId=null;}
  attempt.chatId||=studio.session(projectId,{}).id;this.note(body.requestId,attempt);
  const proposal=studio.runScope.sendProposal(attempt.chatId);
  if(proposal.issues.length)throw new ApiError(409,proposal.issues[0]);
  studio.start(projectId,{chatId:attempt.chatId,requestId:body.requestId,expectedVersion:proposal.version,proposalHash:proposal.hash,message:{text,submissionId:body.requestId},...(proposal.availabilityFallback?{availabilityFallback:true}:{}),...(proposal.limits.council?{repairCouncil:true}:{})},{requireTeamProposal:true});
  // Otherwise every build made this way would carry the same first words as its title.
  this.team.db.prepare('UPDATE studio_chats SET title=? WHERE id=?').run(('Build '+clean(body.name)).slice(0,100),attempt.chatId);
  return {projectId,chatId:attempt.chatId};
 }
}
