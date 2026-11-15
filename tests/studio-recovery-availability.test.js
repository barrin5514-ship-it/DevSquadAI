import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {workflowFixture} from './helpers/workflow-debug-fixture.js';

const roles={builder:'deepseek',tester:'codex-school',reviewer:'claude-code'};
const request=(f,j,extra={})=>f.post('/studio/chats/'+j.id+'/retry',{requestId:crypto.randomUUID(),expectedVersion:j.version,mode:'resume',...extra});

test('role swap clears only the stale connection issue and Retry runs the new Tester',async t=>{
 const f=await workflowFixture(t,{fallback:false,recovery:{roles,unavailable:['codex-school']}});
 await f.run();
 f.s.change(f.chat.id,'paused',{fallbackUnavailable:['codex-school','codex-personal']},'fixture_cached_availability');
 const paused=f.s.detail(f.chat.id);
 assert.equal(paused.state.failure.code,'usage_limit');
 const old=paused.executions.find(e=>e.phase==='tester');
 const saved=f.s.roleManager.update(f.project.id,{version:1,chatId:f.chat.id,chatVersion:paused.version,roles:{...roles,tester:'codex-personal'}}).chat;
 assert.equal(saved.state.failure.code,undefined);
 assert.equal(saved.state.failure.connectionCleared,true);
 assert.deepEqual(saved.state.fallbackUnavailable,[]);
 assert.equal(saved.state.teamCheckpointHash,paused.state.teamCheckpointHash);
 assert.equal((await request(f,saved)).status,202);
 await f.s.wait(f.chat.id);
 const done=f.s.detail(f.chat.id);
 assert.equal(done.status,'awaiting_owner');
 assert.equal(done.executions.find(e=>e.id===old.id).status,'failed');
 assert.equal(done.executions.filter(e=>e.phase==='tester').at(-1).agent,'codex-personal');
 assert.equal(f.providerBodies.length,1);
});

test('the next Tester uses Nemotron even if the saved fallback list contains only School',async t=>{
 const f=await workflowFixture(t,{recovery:{roles,unavailable:['codex-school'],allowed:['codex-school']}});
 f.body.availabilityFallback=true;
 const done=await f.run();
 assert.equal(done.status,'awaiting_owner');
 assert.deepEqual(f.calls.filter(c=>c.phase==='tester').map(c=>c.agent),['codex-school','nemotron']);
 assert.ok(done.events.some(e=>e.kind==='provider_switched'&&e.content.from==='codex-school'&&e.content.to==='nemotron'));
});

test('the only available alternative cannot test its own implementation',async t=>{
 const f=await workflowFixture(t,{recovery:{roles:{...roles,builder:'nemotron'},paid:false,unavailable:['codex-school'],allowed:['codex-school']}});
 f.body.availabilityFallback=true;
 const j=await f.run();
 assert.equal(j.status,'paused');
 assert.deepEqual(f.calls.filter(c=>c.phase==='tester').map(c=>c.agent),['codex-school']);
 assert.match(j.state.failure.message,/independent/i);
});

test('checkpoint inspection names edited and added files and keeps Retry blocked',async t=>{
 const f=await workflowFixture(t,{fallback:false,recovery:{roles,unavailable:['codex-school']}});
 const j=await f.run(),repo=f.s.root(f.project.id);
 fs.writeFileSync(repo.resolve('app.mjs'),'export const changed = true;');
 fs.writeFileSync(repo.resolve('new.txt'),'new');
 const after=f.s.detail(j.id);
 assert.equal(after.resume.available,false);
 assert.match(after.resume.reason,/app\.mjs/);
 assert.match(after.resume.reason,/new\.txt/);
 assert.deepEqual(after.resume.changedFiles.map(x=>[x.path,x.change]),[['app.mjs','modified'],['new.txt','added']]);
 assert.ok(after.resume.changedFiles[0].revisionId);
 assert.equal((await request(f,j)).status,409);
 assert.equal(f.calls.filter(c=>c.phase==='tester').length,1);
});

test('a pre-dispatch Tester pause preserves a completed Builder and recovers older mislabelled checkpoints',async t=>{
 const f=await workflowFixture(t,{fallback:false,recovery:{roles,skipTester:true}});
 const j=await f.run(),builder=j.executions.find(e=>e.phase==='builder');
 assert.equal(j.status,'paused');
 assert.equal(j.state.failure.phase,'tester');
 assert.equal(builder.status,'completed');
 assert.equal(j.state.failure.checkpointHash,j.state.teamCheckpointHash);
 assert.ok(!j.executions.some(e=>e.phase==='tester'));
 const historical={...j.state.failure,checkpointHash:builder.checkpoint_hash};
 delete historical.checkpointFiles;
 f.s.executions.record(builder.id,{status:'failed',code:'provider_unavailable'});
 f.s.change(j.id,'paused',{failure:historical},'fixture_historical_failure');
 assert.equal(f.s.detail(j.id).resume.available,true);
 const app=f.s.root(f.project.id).resolve('app.mjs'),original=fs.readFileSync(app);
 fs.appendFileSync(app,'\n// outside edit');
 assert.match(f.s.detail(j.id).resume.reason,/app\.mjs/);
 fs.writeFileSync(app,original);
 const retry=await request(f,f.s.detail(j.id));assert.equal(retry.status,202);
 await f.s.wait(j.id);
 const done=f.s.detail(j.id);
 assert.equal(done.status,'awaiting_owner');
 assert.equal(done.executions.filter(e=>e.phase==='builder').length,1);
 assert.equal(done.executions.find(e=>e.phase==='tester').agent,'codex-school');
});

test('a released unknown worker outcome never authorizes a retry',async t=>{
 const f=await workflowFixture(t,{fallback:false,recovery:{roles,skipTester:true}});
 const j=await f.run();
 f.s.change(j.id,'paused',{failure:{...j.state.failure,code:'timeout',unknownOutcome:true},writeAccess:{status:'released',unknownOutcome:true}},'fixture_ambiguous_termination');
 const paused=f.s.detail(j.id);
 assert.equal(paused.resume.available,false);
 assert.match(paused.resume.reason,/outcome is unknown/i);
 assert.equal((await request(f,paused)).status,409);
 assert.equal(f.calls.filter(c=>c.phase==='tester').length,0);
});

test('a started worker failure without termination evidence is unknown and cannot be retried',async t=>{
 const f=await workflowFixture(t,{fallback:false}),original=f.s.workers.call;let attempts=0;
 f.s.workers.call=async(agent,packet,folder,signal,execution)=>{if(packet.phase==='builder'){attempts++;execution.onEvent?.({status:'running',pid:4321,birth:'fixture',treeCaptured:false,launchAcknowledged:true});throw {code:'connection_error'};}return original(agent,packet,folder,signal,execution);};
 const paused=await f.run(),detail=f.s.detail(f.chat.id);
 assert.equal(paused.status,'paused');assert.equal(paused.state.failure.code,'connection_error');
 assert.equal(detail.executions[0].status,'unknown');assert.equal(detail.state.writeAccess.unknownOutcome,true);
 assert.equal(detail.resume.available,false);assert.match(detail.resume.reason,/outcome is unknown/i);
 assert.equal((await request(f,detail)).status,409);assert.equal(attempts,1);assert.equal(f.providerBodies.length,0);
});

test('a pre-dispatch failure without termination evidence remains recoverable',async t=>{
 const f=await workflowFixture(t,{fallback:false}),original=f.s.workers.call;let attempts=0;
 f.s.workers.call=async(agent,packet,...rest)=>{if(packet.phase==='builder'&&attempts++===0)throw {code:'worker_error'};return original(agent,packet,...rest);};
 const paused=await f.run(),detail=f.s.detail(f.chat.id);
 assert.equal(paused.status,'paused');assert.equal(detail.executions[0].status,'failed');
 assert.equal(detail.state.writeAccess.unknownOutcome,false);assert.equal(detail.resume.available,true);
 assert.equal((await request(f,detail)).status,202);await f.s.wait(f.chat.id);
 const done=f.s.detail(f.chat.id);assert.equal(done.status,'awaiting_owner');assert.equal(done.executions.filter(e=>e.phase==='builder').length,2);
});

test('a dispatched Tester reply with an invalid envelope is a known failed step, not unknown',async t=>{
 const f=await workflowFixture(t,{fallback:false}),original=f.s.workers.call;
 f.s.workers.call=async(agent,packet,...rest)=>{if(packet.phase==='tester'){rest[2].onEvent?.({status:'running',pid:4321,birth:'fixture-birth',launchAcknowledged:true});return {files:[]};}return original(agent,packet,...rest);};
 const paused=await f.run(),detail=f.s.detail(f.chat.id),tester=detail.executions.find(e=>e.phase==='tester');
 assert.equal(paused.status,'paused');assert.equal(tester.status,'failed');assert.equal(tester.evidence.outcome,'terminated');
 assert.equal(tester.evidence.launchAcknowledged,true);assert.equal(tester.evidence.pid,4321);
 assert.equal(detail.state.writeAccess.unknownOutcome,false);assert.equal(detail.resume.available,true);
 assert.equal(detail.executions.filter(e=>e.phase==='tester').length,1);
});

test('a dispatched Reviewer decision that fails binding is failed, not unknown',async t=>{
 const f=await workflowFixture(t,{fallback:false}),original=f.s.workers.call;
 f.s.workers.call=async(agent,packet,...rest)=>{if(packet.phase==='reviewer'){rest[2].onEvent?.({status:'running',pid:4321,birth:'fixture-birth',launchAcknowledged:true});return {report:'SIMULATED review reply',files:[],review:{...packet.reviewBinding,artifactHash:'0'.repeat(64),decision:'approved',summary:'Mismatched binding.',findings:[]}};}return original(agent,packet,...rest);};
 const paused=await f.run(),detail=f.s.detail(f.chat.id),reviewer=detail.executions.find(e=>e.phase==='reviewer');
 assert.equal(paused.status,'paused');assert.equal(reviewer.status,'failed');assert.equal(reviewer.evidence.outcome,'terminated');
 assert.equal(reviewer.evidence.launchAcknowledged,true);assert.equal(detail.state.writeAccess.unknownOutcome,false);
 assert.equal(detail.resume.available,true);assert.equal(detail.executions.filter(e=>e.phase==='reviewer').length,1);
});

test('a fingerprint mismatch after a completed Builder is failed, not unknown, and preserves the user edit',async t=>{
 const f=await workflowFixture(t,{fallback:false}),original=f.s.workers.call;
 f.s.workers.call=async function(agent,packet,...rest){
  const result=await original.call(this,agent,packet,...rest);
  if(packet.phase==='builder')fs.writeFileSync(f.s.root(f.project.id).resolve('intruder.txt'),'user edit outside the run');
  return result;
 };
 const job=await f.run(),builder=job.executions.find(e=>e.phase==='builder'),root=f.s.root(f.project.id);
 assert.equal(job.status,'paused');assert.equal(builder.status,'failed');assert.equal(builder.evidence.outcome,'terminated');
 assert.equal(job.state.writeAccess.unknownOutcome,false);
 assert.equal(fs.readFileSync(root.resolve('intruder.txt'),'utf8'),'user edit outside the run');
 assert.equal(fs.existsSync(root.resolve('app.mjs')),false);
 assert.equal(job.resume.available,false);assert.match(job.resume.reason,/intruder\.txt/);
});

test('an owner Stop observed between stages is recorded cancelled, not unknown',async t=>{
 const f=await workflowFixture(t,{fallback:false}),realCurrent=f.s.current.bind(f.s),realCall=f.s.workers.call.bind(f.s.workers);let builderReturned=false;
 f.s.workers.call=async(agent,packet,...rest)=>{const result=await realCall(agent,packet,...rest);if(packet.phase==='builder')builderReturned=true;return result;};
 f.s.current=(id,controller)=>{const j=realCurrent(id,controller);if(builderReturned&&!controller.signal.aborted)controller.abort();return j;};
 const job=await f.run(),builder=job.executions.find(e=>e.phase==='builder');
 assert.equal(job.status,'stopped');assert.equal(builder.status,'cancelled');
 assert.equal(job.state.writeAccess.unknownOutcome,false);
 assert.equal(fs.existsSync(f.s.root(f.project.id).resolve('app.mjs')),false);
 assert.equal(job.resume.available,true);
});

test('a changed project root after a completed Builder is failed, not unknown, and writes nothing',async t=>{
 const f=await workflowFixture(t,{fallback:false}),original=f.s.workers.call;
 f.s.workers.call=async function(agent,packet,...rest){
  if(packet.phase==='builder'){const result=await original.call(this,agent,packet,...rest);f.s.change(packet.chatId,'running',{pinnedRoot:'C:\\not-the-project-root'},'fixture_root_change');return result;}
  return original.call(this,agent,packet,...rest);
 };
 const job=await f.run(),builder=job.executions.find(e=>e.phase==='builder');
 assert.equal(job.status,'paused');assert.equal(builder.status,'failed');assert.equal(builder.evidence.outcome,'terminated');
 assert.equal(job.state.writeAccess.unknownOutcome,false);
 assert.equal(fs.existsSync(f.s.root(f.project.id).resolve('app.mjs')),false);
});

test('a completed Tester with no independent tests is a known failed step with no retained lock',async t=>{
 const f=await workflowFixture(t,{fallback:false}),original=f.s.workers.call;
 f.s.workers.call=async(agent,packet,...rest)=>{if(packet.phase==='tester'){rest[2].onEvent?.({status:'running',pid:4321,birth:'fixture-birth',treeCaptured:false,launchAcknowledged:true});return {report:'SIMULATED Tester',files:[]};}return original(agent,packet,...rest);};
 const paused=await f.run(),detail=f.s.detail(f.chat.id),tester=detail.executions.find(e=>e.phase==='tester');
 assert.equal(paused.status,'paused');assert.equal(tester.status,'failed');assert.equal(tester.evidence.outcome,'terminated');
 assert.equal(detail.state.writeAccess.unknownOutcome,false);assert.equal(detail.resume.available,true);
 assert.equal(detail.executions.filter(e=>e.phase==='tester').length,1);
 assert.equal(detail.executions.some(e=>e.phase==='reviewer'),false);
 assert.equal(f.app.db.prepare('SELECT count(*) n FROM studio_locks WHERE chat_id=?').get(f.chat.id).n,0);
});

test('an unknown Tester outcome after dispatch stays unknown and refuses retry',async t=>{
 const f=await workflowFixture(t,{fallback:false}),original=f.s.workers.call;
 f.s.workers.call=async(agent,packet,...rest)=>{if(packet.phase==='tester'){rest[2].onEvent?.({status:'running',pid:4321,birth:'fixture-birth',treeCaptured:false,launchAcknowledged:true});throw {code:'connection_error',stopped:false,unknownOutcome:true};}return original(agent,packet,...rest);};
 const paused=await f.run(),detail=f.s.detail(f.chat.id),tester=detail.executions.find(e=>e.phase==='tester');
 assert.equal(tester.status,'unknown');assert.equal(detail.state.writeAccess.unknownOutcome,true);
 assert.equal(detail.executions.filter(e=>e.phase==='tester').length,1);
 assert.equal(f.app.db.prepare('SELECT count(*) n FROM studio_locks WHERE chat_id=?').get(f.chat.id).n,0);
 const retry=await f.post('/studio/chats/'+f.chat.id+'/retry',{requestId:crypto.randomUUID(),expectedVersion:detail.version,mode:'resume'});
 assert.equal(retry.status,409);
 assert.equal(f.s.executions.list(f.chat.id).filter(e=>e.phase==='tester').length,1);
});
