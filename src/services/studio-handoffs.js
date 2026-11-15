import fs from 'node:fs';
import {ApiError} from '../middleware/errors.js';
import {transaction} from '../middleware/ai-validation.js';
import {hashText} from './project-files.js';
import {hasIndependentTests} from './studio-independence.js';

const now=()=>new Date().toISOString();
const nextRole={builder:'tester',tester:'reviewer'};
const checkpointPattern=/^[a-f0-9]{64}$/;
const unfinished=new Set(['starting','waiting','running','stopping']);

export class StudioHandoffs {
 constructor(studio){this.studio=studio;this.db=studio.db;}
 get(id){const row=this.db.prepare('SELECT * FROM studio_handoffs WHERE id=?').get(id);if(!row)throw new ApiError(404,'Studio handoff not found');return {...row,detail:JSON.parse(row.detail)};}
 list(chat){return this.db.prepare('SELECT id FROM studio_handoffs WHERE chat_id=? ORDER BY rowid').all(chat).map(r=>this.get(r.id));}
 latest(chat){const row=this.db.prepare('SELECT id FROM studio_handoffs WHERE chat_id=? ORDER BY rowid DESC LIMIT 1').get(chat);return row?this.get(row.id):null;}

 advance({chat,phase,nextPhase,checkpointHash,testEvidenceHash,agent,executionId,settledExecutionId}){
  const s=this.studio;
  return transaction(this.db,()=>{
   const j=s.get(chat),repo=s.root(j.project_id),lock=s.lock(chat);
   if(nextRole[phase]!==nextPhase||j.status!=='running'||j.state.phase!==phase||lock?.root!==fs.realpathSync.native(repo.root)||
      !checkpointPattern.test(checkpointHash||'')||repo.fingerprint()!==checkpointHash||
      hashText(JSON.stringify(j.state.tests))!==testEvidenceHash)throw new ApiError(409,'The saved checkpoint changed before the local handoff.');
   const id='hof_'+hashText(JSON.stringify({chatId:chat,requestId:j.request_id,phase,checkpointHash,testEvidenceHash})).slice(0,48);
   const detail={handoffId:id,phase,nextPhase,checkpointHash,testEvidenceHash,executionId,settledExecutionId,mode:'local'};
   const time=now();
   const inserted=this.db.prepare("INSERT INTO studio_handoffs(id,chat_id,project_id,request_id,phase,next_phase,checkpoint_hash,test_evidence_hash,status,mode,detail,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,'local','local',?,?,?) ON CONFLICT(id) DO NOTHING").run(id,chat,j.project_id,j.request_id,phase,nextPhase,checkpointHash,testEvidenceHash,JSON.stringify(detail),time,time);
   if(inserted.changes!==1)throw new ApiError(409,'This checkpoint was already handed off.');
   s.releaseWrite(chat,{executionId:settledExecutionId,reason:phase==='builder'?'builder_checkpoint_saved':'test_evidence_saved',keepClaim:true,checkpointHash});
   s.event(chat,'handoff_created',detail,agent);
   s.event(chat,'handoff_local',detail,agent);
   s.change(chat,'running',{handoffId:id,phase:nextPhase,nextPhase,teamCheckpointHash:checkpointHash,currentAgent:null},'handoff_continue',agent);
  });
 }

 recoverInterrupted(){
  const s=this.studio;
  const rows=this.db.prepare("SELECT id FROM studio_chats WHERE status IN ('running','stopping','paused')").all();
  for(const {id} of rows){
   const j=s.get(id),handoff=this.latest(id);
   const scoped=handoff?.request_id===j.request_id&&handoff.project_id===j.project_id&&nextRole[handoff.phase]===handoff.next_phase&&[handoff.phase,handoff.next_phase].includes(j.state.phase);
   const legacy=scoped&&handoff.mode==='zapier';
   const legacyConfirmed=legacy&&handoff.status==='accepted'&&!!handoff.accepted_at&&handoff.detail.source==='zapier'&&handoff.detail.action==='continue';
   if(j.status==='paused'&&(!legacy||j.state.failure))continue;
   const executions=s.executions.list(id).filter(e=>e.request_id===j.request_id&&!e.phase.startsWith('council_'));
   const last=executions.at(-1),write=j.state.writeAccess;
   const split=j.state.outputContinuation;
   if(j.status==='running'&&j.state.runApproval?.adaptiveBatches&&split?.requestId===j.request_id&&split.phase===j.state.phase&&split.executionId===last?.id&&last.status==='failed'&&last.evidence.code==='response_truncated'&&
      !j.state.activeExecutionId&&write?.status==='released'&&write.executionId===last.id&&write.verifiedCheckpoint===true&&write.checkpointHash===split.checkpointHash){
    try{
     const repo=s.root(j.project_id);
     if(repo.root!==j.state.pinnedRoot||hashText(repo.root)!==last.root_hash||repo.fingerprint()!==split.checkpointHash)throw new ApiError(409,'The saved continuation checkpoint changed.');
     s.runScope.check(j,j.request_id);
     s.service.verify(j.project_id,repo.root);
     s.projectsManager?.assertWrite(j.project_id);
     s.claimWorkspace(id,repo.root,{continuation:true});
     s.event(id,'output_continuation_recovered',{executionId:last.id,checkpointHash:split.checkpointHash},last.agent);
     s.scheduleRun(id);
    }catch{
     s.change(id,'paused',{currentAgent:null,alert:'The saved output continuation could not be authorized after restart.'},'output_continuation_blocked');
    }
    continue;
   }
   if(j.status==='running'&&!j.state.ownerQuestion&&j.state.ownerAnswer?.executionId===last?.id&&last?.status==='owner_question'&&
      j.state.phase===last.phase&&!j.state.activeExecutionId&&write?.status==='held'&&!write.executionId&&write.requestId===j.request_id){
    try{
     const repo=s.root(j.project_id);
     if(repo.root!==j.state.pinnedRoot||hashText(repo.root)!==last.root_hash||repo.fingerprint()!==last.checkpoint_hash)throw new ApiError(409,'The answered question checkpoint changed.');
     s.runScope.check(j,j.request_id);
     s.service.verify(j.project_id,repo.root);
     s.projectsManager?.assertWrite(j.project_id);
     s.claimWorkspace(id,repo.root,{continuation:true});
     s.scheduleRun(id);
     continue;
    }catch{
     s.releaseWrite(id,{executionId:last.id,reason:'answer_resume_blocked'});
     s.change(id,'paused',{alert:'Your answer is saved. Review the workspace and run approval before retrying the saved stage.'},'answer_resume_blocked');
     continue;
    }
   }
   const source=scoped&&executions.find(e=>e.id===handoff.detail.executionId);
   const anchor=scoped&&executions.find(e=>e.id===(handoff.detail.settledExecutionId||handoff.detail.executionId));
   const verifiedSource=source?.status==='completed'&&(handoff.phase==='builder'?source.phase==='builder':source.phase==='tests'&&source.agent==='application-tests'&&source.checkpoint_hash===handoff.checkpoint_hash);
   const verifiedRelease=write?.status==='released'&&write.requestId===j.request_id&&write.executionId===anchor?.id&&write.verifiedCheckpoint===true&&write.checkpointHash===handoff?.checkpoint_hash;
   const atomicLocal=scoped&&handoff.mode==='local'&&handoff.status==='local'&&handoff.id===j.state.handoffId&&j.state.phase===handoff.next_phase&&j.state.teamCheckpointHash===handoff.checkpoint_hash&&handoff.detail.settledExecutionId===anchor?.id;
   if(j.status!=='stopping'&&verifiedSource&&anchor&&anchor===last&&!j.state.activeExecutionId&&(verifiedRelease||atomicLocal)){
    if(legacy&&!legacyConfirmed){
     this.pause(j,handoff,'The outcome of the legacy Zapier handoff could not be confirmed. Retry the saved next role locally when the checkpoint is available.');
     continue;
    }
    try{
     if(j.status!=='running'||!legacyConfirmed&&(handoff.mode!=='local'||!['local','pending'].includes(handoff.status)))throw new ApiError(409,'The saved handoff requires a local Retry.');
     const repo=s.root(j.project_id),next=handoff.next_phase,checkpoint=handoff.checkpoint_hash;
     if(j.state.pinnedRoot!==repo.root||source.root_hash!==hashText(repo.root)||anchor.root_hash!==source.root_hash||repo.fingerprint()!==checkpoint||hashText(JSON.stringify(j.state.tests))!==handoff.test_evidence_hash||
        next==='reviewer'&&!hasIndependentTests(s,j,repo,{verifyDependencies:true}))throw new ApiError(409,'The saved files or passing test evidence changed. Review the checkpoint before retrying.');
     if(j.state.runApproval?.mode!=='team-send')throw new ApiError(409,'The original Send approval cannot be verified. Retry the saved next role locally.');
     s.runScope.check({...j,state:{...j.state,phase:next,teamCheckpointHash:checkpoint}},j.request_id);
     s.service.verify(j.project_id,repo.root);
     s.projectsManager?.assertWrite(j.project_id);
     transaction(this.db,()=>{
      s.claimWorkspace(id,repo.root,{continuation:true});
      if(handoff.status==='pending')this.db.prepare("UPDATE studio_handoffs SET status='local',updated_at=? WHERE id=?").run(now(),handoff.id);
      s.change(id,'running',{handoffId:handoff.id,phase:next,nextPhase:next,teamCheckpointHash:checkpoint,currentAgent:null,alert:null},'handoff_resumed');
     });
     s.scheduleRun(id);
    }catch(error){
     if(atomicLocal&&write?.status==='held'&&write.requestId===j.request_id&&!write.executionId)s.releaseWrite(id,{executionId:anchor.id,keepClaim:true,reason:'startup_before_next_dispatch',checkpointHash:handoff.checkpoint_hash});
     this.pause(j,handoff,error instanceof ApiError?error.message:'The checkpoint could not be verified. Inspect the saved files and retry locally when safe.');
    }
    continue;
   }
   if(j.status==='paused')continue;
   for(const e of executions.filter(e=>unfinished.has(e.status)))s.executions.record(e.id,{status:'interrupted',interruptedAt:now(),outcome:'unknown'});
   if(scoped&&source&&last&&last!==anchor&&j.state.phase===handoff.next_phase){
    const next=handoff.next_phase;
    const checkpoint=last.phase===next||next==='tester'&&last.phase==='tests'?last.checkpoint_hash:handoff.checkpoint_hash;
    this.pause(j,handoff,'The previous '+next+' dispatch outcome is unknown. Verify that its writer stopped before retrying the saved step locally.',checkpoint);
   }else if(legacy&&j.status!=='stopping'){
    this.pause(j,handoff,'The legacy Zapier handoff outcome is unknown. Inspect the saved work and verify any previous writer before retrying locally.');
   }else{
    s.change(id,'paused',{alert:'The app restarted during work. The previous worker outcome is unknown; no verified checkpoint was accepted.'},'interrupted');
   }
  }
  s.recoverStaleWrites();
 }

 pause(job,handoff,reason,checkpointHash=handoff.checkpoint_hash){
  const phase=handoff.next_phase;
  const failure={agent:job.state.roles[phase],phase,code:'handoff_recovery',checkpointHash,testEvidenceHash:handoff.test_evidence_hash,message:reason};
  this.studio.change(job.id,'paused',{phase,failure,handoffId:handoff.id,alert:reason,currentAgent:null},'handoff_paused');
 }
}
