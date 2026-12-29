import {directTeam,directWorkers} from './direct-team.js';
import {nemotronId,nemotronModel,studioWorkerIds} from './nemotron-worker.js';
import {independentRoles} from './studio-independence.js';
import {ApiError} from '../middleware/errors.js';
import {transaction} from '../middleware/ai-validation.js';
import {availabilityFailures} from './studio-failover.js';
import {defaultRoles} from './big-three.js';
export const studioRoleOrder=['builder','tester','reviewer'];
// Only transports actually supported by this runner appear here. Parked APIs and
// the unconfigured second Codex profile are not silently mapped to another CLI.
export class StudioRoles {
 constructor(studio){this.studio=studio;this.team=studio.team;this.db=studio.db;}
 workers(){const c=this.team.hubConnections.status();return [...directWorkers(this.team),{id:nemotronId,name:'NVIDIA Nemotron — free OpenRouter',configured:!!this.team.config.ai.providers.find(p=>p.id==='openrouter')?.key&&this.team.config.ai.providers.find(p=>p.id==='openrouter')?.free===true,model:nemotronModel,scopeRequired:true,automaticFallback:false,roleCapabilities:{builder:'PARTIALLY VERIFIED',tester:'PARTIALLY VERIFIED',reviewer:'PARTIALLY VERIFIED'},contractEvidence:'Mock integration; real isolated test runner. Live role performance not verified.',capabilityStatus:'Integration contracts tested with mocks; live role performance not verified; bounded approval required'},{id:'deepseek',name:'DeepSeek',configured:c.deepseekConfigured,model:c.deepseekModel},{id:'codex-personal',name:'Codex — Personal',configured:c.codexInstalled&&!!this.studio.workers.profiles?.configured('codex-personal'),model:null},{id:'codex-school',name:'Codex — School',configured:c.codexInstalled&&!!this.studio.workers.profiles?.configured('codex-school'),model:null},{id:'claude-code',name:'Claude Code',configured:c.claudeInstalled,model:null}].map(w=>({...w,compatible:true,accountStatus:'Current login, quota and inference not checked by saving roles'}));}
 get(projectId){this.team.store.project(projectId);const row=this.db.prepare('SELECT * FROM studio_role_preferences WHERE project_id=?').get(projectId);return {projectId,roles:row?JSON.parse(row.roles):{...defaultRoles},order:row?JSON.parse(row.display_order):[...studioRoleOrder],version:row?.version||0,workers:this.workers()};}
 validate(roles,authors=[]){if(roles&&directTeam(roles)&&(!Object.values(roles).every(id=>directWorkers(this.team).some(w=>w.id===id&&w.configured))||new Set(Object.values(roles)).size!==3))throw new ApiError(400,'Assign Groq, Gemini and NVIDIA once each, with configured keys.');if(!roles||Object.values(roles).some(id=>!studioWorkerIds.includes(id)))throw new ApiError(400,'Choose a compatible project worker; parked providers have no project-worker transport');return independentRoles(this.team.coordinator.validateRoles(roles,authors,studioWorkerIds));}
 // What a new team means for work that is not running.
 changed(chat,before,next){
  let patch={roles:next,pendingRoles:null};const failure=chat.state.failure;if(!['paused','stopped'].includes(chat.status))return patch;
  if(failure&&availabilityFailures.has(failure.code)&&before[failure.phase]!==next[failure.phase])patch={...patch,phase:failure.phase,failure:{phase:failure.phase,checkpointHash:failure.checkpointHash,checkpointFiles:failure.checkpointFiles,connectionCleared:true},alert:null,fallbackUnavailable:[],fallbackAttempt:null,fallbackCheck:null};
  if(chat.state.phase==='reviewer'||failure?.phase==='reviewer')patch={...patch,phase:'tester',failure:null,review:null,alert:'Role changed. Resume will rerun the Tester stage before Review.',testerRefresh:true};
  return patch;
 }
 // A team chosen while a worker was busy takes over when the work continues.
 takeOver(chat){const next=this.validate(chat.state.pendingRoles,chat.state.authors);return this.studio.change(chat.id,chat.status,this.changed(chat,chat.state.roles,next),'roles_changed','owner');}
 update(projectId,body){this.team.fields(body,['version','chatId','chatVersion','roles','rotate','order'],['version']);return transaction(this.db,()=>{
  const prior=this.get(projectId);if(!Number.isSafeInteger(body.version)||body.version!==prior.version)throw new ApiError(409,'Role settings changed. Refresh before saving.');
  const chat=body.chatId?this.studio.get(body.chatId):null;if(chat&&(chat.project_id!==projectId||!Number.isSafeInteger(body.chatVersion)||body.chatVersion!==chat.version))throw new ApiError(409,'The session changed or belongs to another project. Refresh first.');
  if(body.rotate!==undefined&&typeof body.rotate!=='boolean'||body.roles&&body.rotate===true)throw new ApiError(400,'Choose assignments or rotation, not both');
  const changesRoles=body.roles!==undefined||body.rotate===true,before=chat?.state.pendingRoles||chat?.state.roles||prior.roles;
  const next=changesRoles?this.validate(body.rotate?{builder:before.reviewer,tester:before.builder,reviewer:before.tester}:body.roles,chat?.state.authors||[]):prior.roles;
  const order=body.order??prior.order;if(!Array.isArray(order)||order.length!==3||order.some(name=>typeof name!=='string')||[...order].sort().join(',')!==[...studioRoleOrder].sort().join(','))throw new ApiError(400,'Move the three role cards without changing their assignments');
  this.db.prepare('INSERT INTO studio_role_preferences VALUES (?,?,?,1,?) ON CONFLICT(project_id) DO UPDATE SET roles=excluded.roles,display_order=excluded.display_order,version=version+1,updated_at=excluded.updated_at').run(projectId,JSON.stringify(next),JSON.stringify(order),new Date().toISOString());
  let queued=false;if(chat&&changesRoles){queued=['running','stopping','awaiting_owner','accepted'].includes(chat.status);const patch=queued?{pendingRoles:next}:this.changed(chat,before,next);this.studio.change(chat.id,chat.status,patch,queued?'roles_queued':'roles_changed','owner');}
  if(!chat||!changesRoles)this.team.fileActions?.record(projectId,changesRoles?'project_roles_changed':'role_positions_changed',{roles:next,order});
  return {...this.get(projectId),queued,chat:chat?this.studio.get(chat.id):null};
 });}
}
