import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

function baseEnv(root,{zapier=true,callbackToken='fixture-callback-token'}={}){
 return {DATABASE_PATH:path.join(root,'data/main.sqlite'),WORKSPACE_DIR:path.join(root,'projects'),BACKUP_DIR:path.join(root,'backup'),STUDIO_ZAPIER_HANDOFFS:zapier?'true':'false',STUDIO_ZAPIER_CALLBACK_TOKEN:callbackToken,STUDIO_HANDOFF_TIMEOUT_MS:'5000'};
}

async function fixture(t,{zapier=true,call,tests,configureWebhook=true,callbackToken='fixture-callback-token'}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-handoff-test-')),calls=[],webhookCalls=[];let server,base,runtime;
 const workers={call:async(agent,packet)=>{calls.push({agent,phase:packet.phase});if(call)return call(agent,packet);if(packet.phase==='builder')return {report:'Fixture implementation',files:[{path:'src/add.mjs',content:'export const add=(a,b)=>a+b;'},{path:'builder.test.mjs',content:'// simulated smoke source'}],methodEvidence:{mainCheck:'fixture verification',dataBoundary:'Disposable fixture files only.'}};if(packet.phase==='tester')return {report:'Fixture independent tests',methodEvidence:{testPlan:'Check fixture behavior independently.',failureCheck:'fixture verification'},files:[{path:'test/add.test.mjs',content:'// Fixture test source'}]};return {report:'Fixture review',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Reviewed supplied evidence',findings:[]}};},tests:tests||(async()=>({executed:true,passed:true,exitCode:0,count:3,failed:0,summary:'Fixture runner evidence',names:[{name:'fixture verification',passed:true}]}))};
 const webhookFetch=async (_url,options)=>{
  webhookCalls.push(JSON.parse(options.body));
  return new Response('',{status:200});
 };
 const config=loadConfig(baseEnv(root,{zapier,callbackToken}));
 const make=()=>createApp(config,{fetchImpl:async()=>{throw Error('No provider network in fixture');},webhookFetch,studioOptions:{workers}});
 const open=async()=>{runtime=make();server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port;};
 const close=async()=>{await runtime.team.studio.close();runtime.team.messenger.close();runtime.team.fileActions.close();server.closeAllConnections();if(server.listening)await new Promise(resolve=>server.close(resolve));runtime.db.close();};
 await open();
 if(configureWebhook)await runtime.team.webhook.configure({url:'https://hooks.zapier.com/hooks/catch/fixture/fixture',enabled:true});
 const project=runtime.team.studio.project({name:'DISPOSABLE handoff fixture'});
 t.after(async()=>{await close();fs.rmSync(root,{recursive:true,force:true});});
 const post=async(route,body)=>{
  const token=(await(await fetch(base+'/api/console/session')).json()).data.token;
  return fetch(base+'/api/console'+route,{method:'POST',headers:{'content-type':'application/json','x-dashboard-token':token},body:JSON.stringify(body)});
 };
 const run=async()=>{
  const studio=runtime.team.studio,chat=studio.create(project.id,'Build a fixture utility'),proposal=studio.runScope.sendProposal(chat.id);
  const response=await post('/studio/projects/'+project.id+'/run',{chatId:chat.id,requestId:crypto.randomUUID(),expectedVersion:proposal.version,proposalHash:proposal.hash});
  assert.equal(response.status,202);
  await studio.wait(chat.id);
  return studio.get(chat.id);
 };
 return {root,get runtime(){return runtime;},get studio(){return runtime.team.studio;},get base(){return base;},project,calls,webhookCalls,post,run,async restart(){await close();await open();}};
}

test('one Send uses durable local checkpoints with Zapier fully configured',async t=>{
 const f=await fixture(t),j=await f.run(),d=f.studio.detail(j.id);
 assert.equal(j.status,'awaiting_owner');
 assert.deepEqual(f.calls.map(x=>[x.agent,x.phase]),[['deepseek','builder'],['codex-personal','tester'],['claude-code','reviewer']]);
 assert.equal(f.webhookCalls.length,0);
 assert.deepEqual(d.handoffs.map(h=>[h.phase,h.next_phase,h.mode,h.status]),[['builder','tester','local','local'],['tester','reviewer','local','local']]);
 const builder=d.executions.find(e=>e.phase==='builder'),tests=d.executions.filter(e=>e.phase==='tests');
 assert.equal(tests.length,2);
 assert.equal(d.handoffs[0].detail.executionId,builder.id);
 assert.equal(d.handoffs[1].detail.executionId,tests[1].id);
 assert.equal(j.state.writeAccess.status,'released');
 assert.equal(f.studio.lock(j.id),null);
 assert.equal(d.events.filter(e=>e.kind==='handoff_local').length,2);
 assert.equal(d.events.filter(e=>e.kind==='independent_review').length,1);
 assert.equal(d.state.review.decision,'approved');
});

test('local handoffs require neither a saved hook nor a callback token',async t=>{
 const f=await fixture(t,{configureWebhook:false,callbackToken:''}),j=await f.run();
 assert.equal(j.status,'awaiting_owner');
 assert.deepEqual(f.calls.map(x=>x.phase),['builder','tester','reviewer']);
 assert.equal(f.webhookCalls.length,0);
});

// Rewind to the actual database state at the Tester checkpoint. The downstream
// simulated Reviewer has no filesystem writes, so this reproduces a crash cut.
async function savedHandoff(f){
 const s=f.studio,original=s.runHandoff;
 let boundary;
 function capture(id,phase){
  if(phase==='tester')boundary={job:s.get(id),handoff:s.handoffs.latest(id),lock:s.lock(id),event:s.db.prepare('SELECT max(id) id FROM studio_events WHERE chat_id=?').get(id).id};
 }
 s.runHandoff=function(...args){
  const result=original.apply(this,args);
  if(result?.then)return result.then(value=>{capture(...args);return value;});
  capture(...args);return result;
 };
 const j=await f.run();
 assert.equal(j.status,'awaiting_owner');
 assert.ok(boundary?.handoff);
 s.db.prepare("DELETE FROM studio_executions WHERE chat_id=? AND phase='reviewer'").run(j.id);
 s.db.prepare('DELETE FROM studio_events WHERE chat_id=? AND id>?').run(j.id,boundary.event);
 s.db.prepare('UPDATE studio_chats SET status=?,state=?,version=?,updated_at=? WHERE id=?').run(boundary.job.status,JSON.stringify(boundary.job.state),boundary.job.version,boundary.job.updated_at,j.id);
 s.db.prepare('INSERT INTO studio_locks VALUES (?,?,?)').run(boundary.lock.root,j.id,boundary.lock.created_at);
 f.calls.splice(2);
 return boundary;
}

test('restart resumes only the untouched next role under the original Send scope',async t=>{
 const f=await fixture(t,{zapier:false}),{job,handoff}=await savedHandoff(f);
 await f.restart();
 await f.studio.wait(job.id);
 const done=f.studio.detail(job.id);
 assert.equal(done.status,'awaiting_owner');
 assert.equal(done.request_id,job.request_id);
 assert.deepEqual(f.calls.map(c=>c.phase),['builder','tester','reviewer']);
 assert.equal(done.executions.filter(e=>e.phase==='reviewer').length,1);
 assert.equal(done.events.filter(e=>e.kind==='handoff_resumed'&&e.content.handoffId===handoff.id).length,1);
 await f.restart();
 await f.studio.wait(job.id);
 assert.equal(f.calls.filter(c=>c.phase==='reviewer').length,1);
 assert.equal(f.webhookCalls.length,0);
});

test('an expired Send scope offers local retry after restart without auto-dispatching',async t=>{
 const f=await fixture(t,{zapier:false}),{job}=await savedHandoff(f);
 f.studio.change(job.id,'running',{runApproval:{...job.state.runApproval,expiresAt:'2000-01-01T00:00:00Z'}},'fixture_expired');
 await f.restart();
 const paused=f.studio.detail(job.id);
 assert.equal(paused.status,'paused');
 assert.equal(paused.resume.available,true);
 assert.equal(paused.resume.phase,'reviewer');
 assert.match(paused.state.alert,/approval|expired/i);
 assert.deepEqual(f.calls.map(c=>c.phase),['builder','tester']);
});

test('restart blocks Retry when the files no longer match the saved handoff',async t=>{
 const f=await fixture(t,{zapier:false}),{job}=await savedHandoff(f),repo=f.studio.root(job.project_id);
 fs.writeFileSync(repo.resolve('outside-edit.txt'),'changed after the checkpoint');
 await f.restart();
 const paused=f.studio.detail(job.id);
 assert.equal(paused.status,'paused');
 assert.equal(paused.resume.available,false);
 assert.match(paused.resume.reason,/outside-edit.txt|project changed/i);
 assert.deepEqual(f.calls.map(c=>c.phase),['builder','tester']);
 assert.equal((await f.post('/studio/chats/'+job.id+'/retry',{requestId:crypto.randomUUID(),expectedVersion:paused.version,mode:'resume'})).status,409);
});

test('restart pauses a legacy delivery and rejects stale callbacks before local Retry',async t=>{
 const f=await fixture(t,{zapier:false}),{job,handoff}=await savedHandoff(f);
 f.studio.db.prepare("UPDATE studio_handoffs SET mode='zapier',status='sent' WHERE id=?").run(handoff.id);
 f.studio.change(job.id,'running',{phase:'tester',handoffId:null},'fixture_legacy');
 await f.restart();
 const paused=f.studio.detail(job.id);
 assert.equal(paused.status,'paused');
 assert.equal(paused.resume.available,true);
 assert.equal(paused.resume.phase,'reviewer');
 assert.match(paused.state.alert,/legacy|Zapier/i);
 assert.equal(paused.handoff.mode,'zapier');
 assert.equal(paused.handoff.status,'sent');
 const callback=await fetch(f.base+'/api/console/studio/zapier/callback',{method:'POST',headers:{'content-type':'application/json','x-studio-callback-token':'fixture-callback-token'},body:JSON.stringify({handoffId:handoff.id,chatId:job.id,requestId:job.request_id,phase:'tester',nextPhase:'reviewer',checkpointHash:handoff.checkpoint_hash,testEvidenceHash:handoff.test_evidence_hash,action:'continue'})});
 assert.equal(callback.status,410);
 assert.deepEqual(f.calls.map(c=>c.phase),['builder','tester']);
 assert.equal((await f.post('/studio/chats/'+job.id+'/retry',{requestId:crypto.randomUUID(),expectedVersion:paused.version,mode:'resume'})).status,202);
 await f.studio.wait(job.id);
 assert.equal(f.studio.get(job.id).status,'awaiting_owner');
 assert.deepEqual(f.calls.map(c=>c.phase),['builder','tester','reviewer']);
 assert.equal(f.webhookCalls.length,0);
});

test('restart preserves a claimed next worker with unverified termination without dispatching again',async t=>{
 const f=await fixture(t,{zapier:false}),{job,handoff}=await savedHandoff(f),s=f.studio,repo=s.root(job.project_id);
 s.acquireWrite(job.id,repo.root);
 const id=s.executions.create(job,job.state.roles.reviewer,'reviewer',repo.root,handoff.checkpoint_hash);
 s.change(job.id,'running',{phase:'reviewer',activeExecutionId:id,writeAccess:{...s.get(job.id).state.writeAccess,executionId:id}},'fixture_dispatch');
 await f.restart();
 const paused=f.studio.detail(job.id);
 assert.equal(paused.status,'paused');
 assert.match(paused.state.alert,/unknown/i);
 assert.equal(paused.resume.available,false);
 assert.equal(paused.recovery.executionId,id);
 assert.equal(paused.executions.find(e=>e.id===id).status,'interrupted');
 assert.deepEqual(f.calls.map(c=>c.phase),['builder','tester']);
});

test('an active writer holds a workspace claim until the run finishes',async t=>{
 let releaseBuilder;
 const f=await fixture(t,{call:async(agent,packet)=>{if(packet.phase==='builder')return new Promise(resolve=>{releaseBuilder=resolve;});if(packet.phase==='tester')return {report:'Fixture independent tests',files:[{path:'test/add.test.mjs',content:'// Fixture test source'}]};return {report:'Fixture review',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Reviewed',findings:[]}};}});
 const j=f.studio.start(f.project.id,{task:'Hold the writer lock',requestId:crypto.randomUUID()});await new Promise(setImmediate);
 try{
  assert.equal(f.studio.lock(j.id).chat_id,j.id);
  assert.equal(f.studio.get(j.id).state.writeAccess.status,'held');
  assert.throws(()=>f.studio.start(f.project.id,{task:'Competing build',requestId:crypto.randomUUID()}),/folder is in use/);
 }finally{releaseBuilder({report:'Fixture implementation',files:[{path:'src/add.mjs',content:'export const add=(a,b)=>a+b;'}]});}
 await f.studio.wait(j.id);
 assert.equal(f.studio.get(j.id).status,'awaiting_owner');
 assert.equal(f.runtime.db.prepare('SELECT count(*) n FROM studio_locks WHERE chat_id=?').get(j.id).n,0);
});

test('unknown Builder outcome releases write access with no checkpoint, preserves history, and rejects late writes',async t=>{
 let release;
 const f=await fixture(t,{call:async(agent,packet)=>{if(packet.phase==='builder')throw {code:'connection_error',stopped:true,unknownOutcome:true};if(packet.phase==='tester')throw Error('must not reach tester');return {report:'must not reach reviewer',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'unexpected',findings:[]}};}});
 const j=await f.run(),d=f.studio.detail(j.id),builder=d.executions.find(e=>e.agent==='deepseek');
 assert.equal(j.status,'paused');
 assert.equal(f.runtime.db.prepare('SELECT count(*) n FROM studio_locks WHERE chat_id=?').get(j.id).n,0);
 assert.equal(j.state.writeAccess.status,'released');
 assert.equal(j.state.writeAccess.unknownOutcome,true);
 assert.equal(j.state.writeAccess.checkpointHash,null);
 assert.equal(j.state.failure.code,'connection_error');
 assert.equal(builder.status,'unknown');
 assert.equal(d.handoffs.length,0);
 assert.match(j.state.alert,/outcome is unknown/i);
 assert.match(j.state.alert,/no verified checkpoint/i);
 assert.equal(f.calls.filter(x=>x.phase==='builder').length,1);
 assert.equal(f.calls.filter(x=>x.phase==='tester').length,0);
 assert.throws(()=>f.studio.apply(j.id,'deepseek',[{path:'src/late.mjs',content:'late write'}],f.studio.root(f.project.id).fingerprint(),builder.id),/stale worker write/);
 assert.equal(fs.existsSync(path.join(f.studio.root(f.project.id).root,'src/late.mjs')),false);
 assert.doesNotThrow(()=>f.studio.start(f.project.id,{task:'A new owner task after safe release',requestId:crypto.randomUUID()}));
});

test('a startup recovery releases only a verifiably ended API writer and preserves its unknown reservation',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-recovery-handoff-')),config=loadConfig(baseEnv(root,{zapier:false})),first=createApp(config,{fetchImpl:async()=>{throw Error('No network');}}),s=first.team.studio,p=s.project({name:'STUCK fixture'}),j=s.create(p.id,'Stuck unknown fixture'),repo=s.root(p.id),requestId=crypto.randomUUID(),executionId=s.executions.create({...j,request_id:requestId},'deepseek','builder',repo.root,repo.fingerprint());
 s.db.prepare('UPDATE studio_chats SET request_id=? WHERE id=?').run(requestId,j.id);s.executions.record(executionId,{status:'unknown',outcome:'unknown',remoteOutcomeUnknown:true,provider:'deepseek',endedAt:new Date().toISOString()});s.db.prepare('INSERT INTO studio_locks VALUES (?,?,?)').run(repo.root,j.id,new Date().toISOString());s.db.prepare("INSERT INTO studio_api_reservations(execution_id,chat_id,reserved_usd,status,created_at) VALUES (?,?,?,'unknown',?)").run(executionId,j.id,0.007748,new Date().toISOString());s.change(j.id,'paused',{phase:'builder',failure:{agent:'deepseek',phase:'builder',code:'connection_error',unknownOutcome:true},alert:'Worker outcome is unknown; the folder remains locked.'},'error');
 assert.equal(s.db.prepare('SELECT count(*) n FROM studio_locks WHERE chat_id=?').get(j.id).n,1);
 await s.close();first.team.messenger.close();first.db.close();
 const second=createApp(config,{fetchImpl:async()=>{throw Error('No network');}}),r=second.team.studio,recovered=r.get(j.id),reservation=second.db.prepare('SELECT status,reserved_usd FROM studio_api_reservations WHERE execution_id=?').get(executionId);
 assert.equal(recovered.status,'paused');
 assert.equal(recovered.state.writeAccess.status,'released');
 assert.equal(recovered.state.writeAccess.unknownOutcome,true);
 assert.equal(recovered.state.failure.code,'connection_error');
 assert.equal(second.db.prepare('SELECT count(*) n FROM studio_locks WHERE chat_id=?').get(j.id).n,0);
 assert.equal(reservation.status,'unknown');
 assert.equal(reservation.reserved_usd,0.007748);
 assert.ok(r.detail(j.id).events.some(e=>e.kind==='workspace_write_released'&&e.content.writeAccess.unknownOutcome===true));
 await r.close();second.team.messenger.close();second.db.close();fs.rmSync(root,{recursive:true,force:true});
});

test('restart dispatches a durable cutoff continuation once under the original Send',async t=>{
 const f=await fixture(t,{zapier:false}),s=f.studio;
 const chat=s.create(f.project.id,'Build a fixture utility');
 const proposal=s.runScope.sendProposal(chat.id);
 s.scheduleRun=()=>{};
 const requestId=crypto.randomUUID();
 const accepted=await f.post('/studio/projects/'+f.project.id+'/run',{chatId:chat.id,requestId,expectedVersion:proposal.version,proposalHash:proposal.hash});
 assert.equal(accepted.status,202);
 const job=s.get(chat.id),repo=s.root(f.project.id),checkpointHash=repo.fingerprint(),agent=job.state.roles.builder;
 const executionId=s.runScope.reserve(job,agent,'builder',repo.root,checkpointHash);
 s.executions.record(executionId,{status:'failed',code:'response_truncated',outcome:'terminated',remoteOutcomeUnknown:false});
 s.releaseWrite(chat.id,{executionId,keepClaim:true,reason:'confirmed_output_truncation',checkpointHash});
 s.change(chat.id,'running',{outputContinuation:{requestId,phase:'builder',checkpointHash,executionId,instruction:'Return a smaller complete patch.'}},'output_continuation',agent);
 await f.restart();
 await f.studio.wait(chat.id);
 const done=f.studio.detail(chat.id);
 assert.equal(done.request_id,requestId);
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.deepEqual(f.calls.map(x=>x.phase),['builder','tester','reviewer']);
 assert.equal(done.events.filter(e=>e.kind==='output_continuation_recovered').length,1);
 await f.restart();
 assert.deepEqual(f.calls.map(x=>x.phase),['builder','tester','reviewer']);
});
