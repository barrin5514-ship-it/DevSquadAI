// Send to Build: a plan the owner confirmed on the Ask page becomes a project,
// and the chosen team starts on it. Pressing "Build it" is the owner's Send.
import {ApiError} from '../middleware/errors.js';
import {hasVisibleText} from '../middleware/ai-validation.js';
import {defaultRoles} from './big-three.js';
import {directWorkers} from './direct-team.js';

const MAX_BYTES=20000; // The team reads at most 24,000 bytes of task.
const clean=value=>typeof value==='string'?value.replace(/\s*\n\s*/g,' ').trim():'';
const list=(title,items)=>items.length?'\n\n'+title+':\n'+items.map(item=>'- '+item).join('\n'):'';

// The stated goal stays the same for every plan. Dev Squad picks how to work
// from it, so a word like "repair" in the plan cannot turn a new build into a bug fix.
export function planText(name,plan){
 if(!plan||typeof plan!=='object'||!hasVisibleText(plan.about))throw new ApiError(400,'Say what you want built first.');
 const lines=value=>{if(value!==undefined&&!Array.isArray(value))throw new ApiError(400,'That plan could not be read. Write it up again.');return (value||[]).map(clean).filter(Boolean);};
 if(plan.answers!==undefined&&!Array.isArray(plan.answers))throw new ApiError(400,'That plan could not be read. Write it up again.');
 const answers=(plan.answers||[]).map(a=>({question:clean(a?.question),answer:clean(a?.answer)})).filter(a=>a.question);
 const text='Main goal: build this new project end to end.\n\nThe owner planned it in a chat and confirmed the plan below. Follow all of it.\n\nProject: '+clean(name)+'\nWhat it is: '+plan.about.trim()+
  (clean(plan.users)?'\nWho will use it: '+clean(plan.users):'')+
  list('Must be true of the finished project',lines(plan.must))+
  list('It is done when',lines(plan.checks))+
  list('Decided by the owner',answers.filter(a=>a.answer).map(a=>a.question+' '+a.answer))+
  list('Not decided yet. Choose something simple and say what you chose',answers.filter(a=>!a.answer).map(a=>a.question));
 if(Buffer.byteLength(text)>MAX_BYTES)throw new ApiError(400,'This plan is too long for the team to read. Shorten it, or build it in two parts.');
 return text;
}

export class PlanBuilds{
 constructor(team){this.team=team;this.attempts=new Map();}
 // Groq, Gemini and NVIDIA only work as a set of three, which is chosen on the Build page.
 choices(){const direct=new Set(directWorkers(this.team).map(w=>w.id));return {roles:{...defaultRoles},workers:this.team.studio.roleManager.workers().filter(w=>!direct.has(w.id)).map(({id,name,configured})=>({id,name,configured:!!configured}))};}
 // A second press, or a retry after a lost answer, joins the first attempt.
 start(body){
  this.team.fields(body,['requestId','name','folder','roles','plan'],['requestId','name','roles','plan']);
  if(typeof body.requestId!=='string'||!/^[A-Za-z0-9-]{1,100}$/.test(body.requestId))throw new ApiError(400,'That request could not be read. Refresh the page and try again.');
  const saved=this.team.db.prepare('SELECT id,project_id FROM studio_chats WHERE request_id=?').get(body.requestId);
  if(saved)return {projectId:saved.project_id,chatId:saved.id};
  const attempt=this.attempts.get(body.requestId)||{};this.attempts.set(body.requestId,attempt);
  return attempt.running||=this.run(body,attempt).then(result=>{this.attempts.delete(body.requestId);return result;},error=>{if(attempt.projectId)attempt.running=null;else this.attempts.delete(body.requestId);throw error;});
 }
 async run(body,attempt){
  const {studio,projectConnections}=this.team,text=planText(body.name,body.plan),roles=studio.roleManager.validate(body.roles);
  this.team.safe({text});
  // If starting fails after this point, trying again carries on with the same project.
  if(!attempt.projectId){
   const folder=clean(body.folder),{receipt}=projectConnections.inspect({kind:'created',name:body.name,...(folder?{folder,initializeGit:true}:{})});
   attempt.projectId=(await projectConnections.confirm({receipt,confirmed:true})).project.id;
  }
  const {projectId}=attempt,settings=studio.roleManager.get(projectId);
  if(JSON.stringify(settings.roles)!==JSON.stringify(roles)){studio.roleManager.update(projectId,{version:settings.version,roles});attempt.chatId=null;}
  attempt.chatId||=studio.session(projectId,{}).id;
  const proposal=studio.runScope.sendProposal(attempt.chatId);
  if(proposal.issues.length)throw new ApiError(409,proposal.issues[0]);
  studio.start(projectId,{chatId:attempt.chatId,requestId:body.requestId,expectedVersion:proposal.version,proposalHash:proposal.hash,message:{text,submissionId:body.requestId},...(proposal.availabilityFallback?{availabilityFallback:true}:{}),...(proposal.limits.council?{repairCouncil:true}:{})},{requireTeamProposal:true});
  // Otherwise every build made this way would carry the same first words as its title.
  this.team.db.prepare('UPDATE studio_chats SET title=? WHERE id=?').run(('Build '+clean(body.name)).slice(0,100),attempt.chatId);
  return {projectId,chatId:attempt.chatId};
 }
}
