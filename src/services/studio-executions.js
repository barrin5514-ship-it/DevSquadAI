import fs from 'node:fs';
import {observeProcessTree} from './native-process-observer.js';
import {randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {ApiError} from '../middleware/errors.js';
import {transaction} from '../middleware/ai-validation.js';
import {cleanOutput} from './workspace-output.js';
import {safeFailedReply,fullReplyCap} from './studio-failure-evidence.js';
const now=()=>new Date().toISOString(),hash=s=>createHash('sha256').update(s).digest('hex');
const heartbeatFields=new Set(['executionId','progress','lastActivityAt','receivedCharacters']);
export const isWorkerHeartbeat=update=>Object.keys(update).length>0&&Object.keys(update).every(key=>heartbeatFields.has(key));

// PID alone is unsafe: Windows can reuse it. Keep its OS creation identity too.
// Inspection is read-only and fails closed if Windows cannot supply evidence.
export const inspectProcessTree=observeProcessTree;

export class StudioExecutions {
 constructor(studio,{inspect=inspectProcessTree}={}){this.studio=studio;this.db=studio.db;this.inspect=inspect;}
 create(job,agent,phase,root,checkpoint){const id=randomUUID(),stamp=now();this.db.prepare('INSERT INTO studio_executions VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id,job.id,job.request_id,agent,phase,hash(root),checkpoint,'starting',JSON.stringify({projectId:job.project_id,sessionId:job.id,provider:agent.startsWith('codex-')?'codex':agent,profile:agent.startsWith('codex-')?agent:null,stage:phase,checkpointHash:checkpoint,startedAt:stamp}),stamp,stamp);this.studio.event(job.id,'worker_lifecycle',{executionId:id,status:'starting',phase},agent);return id;}
 get(id){const r=this.db.prepare('SELECT * FROM studio_executions WHERE id=?').get(id);if(!r)throw new ApiError(404,'Execution not found');return {...r,evidence:JSON.parse(r.evidence)};}
 list(chat){return this.db.prepare('SELECT id FROM studio_executions WHERE chat_id=? ORDER BY rowid').all(chat).map(r=>this.get(r.id));}
 record(id,update){const r=this.get(id);const content=cleanOutput(this.studio.team,update);this.db.prepare('UPDATE studio_executions SET status=?,evidence=?,updated_at=? WHERE id=?').run(update.status||r.status,JSON.stringify({...r.evidence,...content}),now(),id);if(!isWorkerHeartbeat(content))this.studio.event(r.chat_id,'worker_lifecycle',{...content,executionId:id},r.agent);}
 // Secrets and hidden reasoning are removed first. "changed" marks a reply that
 // no longer matches what the worker sent, so a replay can say so.
 keepReply(id,text){
  if(typeof text!=='string')return;
  const kept=safeFailedReply(this.studio.team,text,fullReplyCap);
  this.db.prepare('INSERT INTO studio_failed_replies VALUES (?,?,?,?) ON CONFLICT(execution_id) DO UPDATE SET reply=excluded.reply,changed=excluded.changed').run(id,kept.text,kept.text===text?0:1,now());
 }
 failure(id,{visibleText,validation,...references}){
  this.keepReply(id,visibleText);
  const r=this.get(id),prior=r.evidence.failureEvidence||{};
  const cleaned=cleanOutput(this.studio.team,references);
  const preLaunch=cleaned.code==='native_configuration'&&cleaned.unknown!==true;
  const evidence={...prior,...cleaned,...(preLaunch?{preLaunch:true,workerLaunched:false,launchAcknowledged:false}:{ } ),...(validation?{validation}:{}),...(visibleText!==undefined?{reply:safeFailedReply(this.studio.team,visibleText)}:{})};
  // Keep the reply on its execution, outside lifecycle and webhook events.
  this.db.prepare('UPDATE studio_executions SET evidence=?,updated_at=? WHERE id=?').run(JSON.stringify({...r.evidence,failureEvidence:evidence}),now(),id);
  return evidence;
 }
 recovery(chat){const j=this.studio.get(chat),lock=this.db.prepare('SELECT * FROM studio_locks WHERE chat_id=?').get(chat);if(!lock)return {needed:false,available:false,reason:'No unresolved folder lock.'};const r=this.list(chat).findLast(x=>x.request_id===j.request_id&&!x.phase.startsWith('council_'));if(r?.evidence.remoteOutcomeUnknown)return {needed:true,available:false,executionId:r.id,reason:'Remote API outcome is unresolved. Local process checks cannot release this lock.'};return {needed:true,available:!!r,executionId:r?.id||null,reason:r?'Reconcile checks recorded process identity, termination evidence and unchanged checkpoint. It never starts a worker.':'This older attempt has no recorded PID or process identity. Safe termination cannot be established; the lock must remain.'};}
 reconcile(chat,{executionId,version}){const j=this.studio.get(chat),r=this.get(executionId);if(this.list(chat).findLast(x=>x.request_id===j.request_id&&!x.phase.startsWith('council_'))?.id!==r.id||r.chat_id!==chat||r.request_id!==j.request_id||j.version!==version||!['paused','stopped'].includes(j.status)||this.studio.active.has(chat))throw new ApiError(409,'Execution scope changed or work is still active.');if(r.evidence.remoteOutcomeUnknown)throw new ApiError(409,'Remote API outcome cannot be reconciled using process evidence. Lock retained.');if(!r.evidence.pid||!r.evidence.birth||!r.evidence.treeCaptured)throw new ApiError(409,'Reliable process identity and descendant evidence are missing. Lock retained.');
  const observed=this.inspect(r.evidence.pid);if(!observed.verified)throw new ApiError(409,observed.reason);if(observed.processes.some(p=>p.pid!==r.evidence.pid||p.birth===r.evidence.birth))throw new ApiError(409,'The recorded worker is still active. Lock retained.');
  // Descendants captured before termination must also be gone. A new process
  // using the same PID is not the old worker and must never be terminated here.
  for(const child of r.evidence.descendants||[]){const check=this.inspect(child.pid);if(!check.verified||check.processes.some(p=>p.pid===child.pid&&p.birth===child.birth))throw new ApiError(409,'A recorded descendant is active or cannot be checked. Lock retained.');}
  if(!r.evidence.closeObserved||r.evidence.terminationRequested&&!r.evidence.treeKillConfirmed)throw new ApiError(409,'Process-tree termination was not confirmed. Lock retained.');
  const repo=this.studio.root(j.project_id);if(hash(repo.root)!==r.root_hash||repo.fingerprint()!==r.checkpoint_hash)throw new ApiError(409,'Project files changed since this execution. Inspect them before recovery.');
  return transaction(this.db,()=>{const current=this.studio.get(chat);if(current.version!==version||current.request_id!==r.request_id)throw new ApiError(409,'Execution changed during reconciliation.');const lock=this.db.prepare('SELECT * FROM studio_locks WHERE chat_id=?').get(chat);if(!lock||lock.root!==repo.root&&lock.root!==fs.realpathSync.native(repo.root))throw new ApiError(409,'Lock ownership changed.');this.record(r.id,{status:'reconciled',reconciledAt:now()});this.studio.releaseWrite(chat,{executionId:r.id,reason:'worker_reconciled',checkpointHash:r.checkpoint_hash});return this.studio.change(chat,'paused',{alert:'Worker termination reconciled. Saved work is preserved; resume the pending step explicitly.'},'worker_reconciled',r.agent);});
 }
 reconcilePreLaunch(chat,{executionId,version}){
  const j=this.studio.get(chat),r=this.get(executionId);
  if(r.chat_id!==chat||r.request_id!==j.request_id||j.version!==version||!['paused','stopped'].includes(j.status)||this.studio.active.has(chat)||j.state.activeExecutionId!==r.id||j.state.writeAccess?.status!=='held')throw new ApiError(409,'Execution scope changed or work is still active.');
  if(r.evidence.remoteOutcomeUnknown||r.evidence.preLaunch!==true||r.evidence.workerLaunched!==false||r.evidence.launchAcknowledged!==false)throw new ApiError(409,'Positive pre-launch evidence is missing. Lock retained.');
  const repo=this.studio.root(j.project_id),lock=this.db.prepare('SELECT * FROM studio_locks WHERE chat_id=?').get(chat);
  if(!lock||lock.root!==repo.root&&lock.root!==fs.realpathSync.native(repo.root))throw new ApiError(409,'Lock ownership changed or is missing. Lock retained.');
  if(hash(repo.root)!==r.root_hash||repo.fingerprint()!==r.checkpoint_hash)throw new ApiError(409,'Project files changed since this execution. Inspect them before recovery.');
  return transaction(this.db,()=>{const current=this.studio.get(chat);if(current.version!==version||current.state.activeExecutionId!==r.id)throw new ApiError(409,'Execution changed during reconciliation.');this.record(r.id,{status:'reconciled',reconciledAt:now(),preLaunchReconciled:true});this.studio.releaseWrite(chat,{executionId:r.id,reason:'prelaunch_worker_not_started',checkpointHash:r.checkpoint_hash});return this.studio.change(chat,'paused',{alert:'Pre-launch worker failure reconciled. Saved work is preserved; resume the pending step explicitly.'},'worker_reconciled',r.agent);});
 }
}
