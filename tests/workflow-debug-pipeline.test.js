import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {workflowFixture} from './helpers/workflow-debug-fixture.js';

test('one HTTP Send passes actual files and executed test evidence to independent roles and awaits the owner',async t=>{
 const f=await workflowFixture(t),j=await f.run();assert.equal(j.status,'awaiting_owner');
 assert.deepEqual(f.calls.map(c=>c.phase),['builder','tester','reviewer']);assert.equal(f.providerBodies.length,1);
 assert.equal(f.packets[1].files.find(x=>x.path==='app.mjs').content,f.implementation);
 assert.ok(f.packets[2].files.some(x=>x.path==='test/add.test.mjs'));assert.equal(f.packets[2].testResults.passed,true);assert.equal(f.packets[2].testResults.count,2);
 assert.equal(j.state.review.reviewerExecutedTests,false);assert.equal(j.state.acceptedAt,undefined);assert.equal(j.state.runApproval.mode,'team-send');
});

for(const fallback of [true,false])test('confirmed truncation obeys fallback='+fallback+' and settles its final reported usage',async t=>{
 const f=await workflowFixture(t,{mode:'length',fallback}),j=await f.run();assert.equal(j.status,fallback?'awaiting_owner':'paused');
 assert.equal(f.providerBodies.length,2);assert.equal(f.providerBodies[0].max_tokens,32768);
 const first=j.executions.find(e=>e.agent==='deepseek'),row=f.app.db.prepare('SELECT status,reserved_usd FROM studio_api_reservations WHERE execution_id=?').get(first.id);
 assert.equal(first.evidence.code,'response_truncated');assert.equal(row.status,'completed');assert.equal(row.reserved_usd,0.0098394);
 if(fallback){assert.deepEqual(f.calls.map(c=>c.agent),['deepseek','deepseek','codex-personal','nemotron','claude-code']);assert.ok(j.events.some(e=>e.kind==='provider_switched'&&e.content.reason==='response_truncated'));}
 else{assert.equal(f.calls.length,2);assert.equal(j.state.failure.fallbackDecision.reason,'task_policy_disabled');assert.equal(j.revisions.length,0);}
});

test('unknown interrupted response pauses with its reservation retained and a duplicate Send cannot charge again',async t=>{
 const f=await workflowFixture(t,{mode:'interrupted'}),j=await f.run();assert.equal(j.status,'paused');assert.equal(j.state.failure.fallbackDecision.reason,'outcome_unknown');
 assert.equal(f.calls.length,1);assert.equal(f.providerBodies.length,1);assert.equal(j.revisions.length,0);
 const row=f.app.db.prepare('SELECT status,reserved_usd FROM studio_api_reservations WHERE execution_id=?').get(j.executions[0].id);assert.equal(row.status,'unknown');assert.ok(row.reserved_usd>0.009);
 const replay=await f.post(f.route,f.body);assert.equal(replay.status,202);assert.equal(f.providerBodies.length,1);assert.equal(f.calls.length,1);
});

test('a Builder returning no files for an empty project cannot advance to Tester or owner review',async t=>{
 const f=await workflowFixture(t,{mode:'empty'}),j=await f.run();assert.equal(j.status,'paused');assert.equal(f.calls.length,1);assert.equal(j.revisions.length,0);assert.match(j.state.alert,/no.*files|empty/i);
});

test('an unchanged existing implementation can still advance to independent testing and review',async t=>{
 const f=await workflowFixture(t,{mode:'empty'}),repo=f.s.root(f.project.id);
 fs.writeFileSync(repo.resolve('app.mjs'),f.implementation);
 fs.writeFileSync(repo.resolve('builder.test.mjs'),"import {test} from 'node:test';import assert from 'node:assert/strict';import {add} from './app.mjs';test('Builder main workflow',()=>assert.equal(add(2,3),5));");
 const proposal=f.s.runScope.sendProposal(f.chat.id);Object.assign(f.body,{expectedVersion:proposal.version,proposalHash:proposal.hash});
 const done=await f.run();assert.equal(done.status,'awaiting_owner');assert.equal(done.state.tests.passed,true);assert.equal(done.state.tests.count,2);
 assert.equal(fs.readFileSync(repo.resolve('app.mjs'),'utf8'),f.implementation);assert.equal(f.calls.length,3);
});

for(const fallback of [true,false])test('a confirmed usage limit obeys fallback='+fallback+' with a rejected, zero-cost reservation',async t=>{
 const f=await workflowFixture(t,{mode:'rate',fallback}),j=await f.run();assert.equal(j.status,fallback?'awaiting_owner':'paused');assert.equal(f.providerBodies.length,1);
 const first=j.executions.find(e=>e.agent==='deepseek'),row=f.app.db.prepare('SELECT status,reserved_usd FROM studio_api_reservations WHERE execution_id=?').get(first.id);
 assert.equal(row.status,'rejected');assert.equal(row.reserved_usd,0);assert.equal(first.evidence.code,'rate_limit');
 if(!fallback)assert.equal(f.calls.length,1);
});

test('duplicate and competing Send while active cannot start an extra worker',async t=>{
 const f=await workflowFixture(t,{mode:'wait'}),first=await f.post(f.route,f.body);assert.equal(first.status,202);await f.started;
 assert.equal((await f.post(f.route,f.body)).status,202);
 assert.equal((await f.post(f.route,{...f.body,requestId:crypto.randomUUID()})).status,409);assert.equal(f.calls.length,1);
 f.release();await f.s.wait(f.chat.id);assert.equal(f.s.get(f.chat.id).status,'awaiting_owner');assert.equal(f.providerBodies.length,1);
});

test('paused Tester resumes from the actual saved files with no second paid Builder send',async t=>{
 const f=await workflowFixture(t,{mode:'tester-once'}),paused=await f.run();assert.equal(paused.status,'paused');assert.equal(paused.resume.phase,'tester');
 const response=await f.post('/studio/chats/'+f.chat.id+'/retry',{requestId:crypto.randomUUID(),expectedVersion:paused.version,mode:'resume'});assert.equal(response.status,202);await f.s.wait(f.chat.id);
 const done=f.s.detail(f.chat.id);assert.equal(done.status,'awaiting_owner');assert.notEqual(done.request_id,paused.request_id);assert.equal(done.project_id,paused.project_id);
 assert.equal(f.calls.filter(c=>c.phase==='builder').length,1);assert.equal(f.providerBodies.length,1);assert.equal(f.calls.filter(c=>c.phase==='tester').length,2);
 assert.equal(f.packets.at(-1).testResults.passed,true);
});

test('the displayed failure favors the real structured error over the ordinary stdin startup notice',async t=>{
 const f=await workflowFixture(t,{mode:'tester-credit',fallback:false}),j=await f.run();assert.equal(j.status,'paused');assert.equal(f.calls.length,2);
 assert.match(j.state.alert,/out of credits/);assert.doesNotMatch(j.state.alert,/Reading additional input from stdin/);
 assert.equal(j.state.failure.diagnostics.stderr,'Reading additional input from stdin...\n');
});

test('one Send accepts normal high-overhead Builder streaming, then independent testing and review',async t=>{
 const f=await workflowFixture(t,{mode:'framed-builder'}),done=await f.run();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.deepEqual(f.calls.map(call=>call.phase),['builder','tester','reviewer']);
 assert.equal(f.providerBodies.length,1);
 assert.equal(f.providerBodies[0].max_tokens,32768);
 const builder=done.executions.find(execution=>execution.phase==='builder');
 assert.equal(builder.status,'completed');
 assert.equal(builder.evidence.deepseekResponse.completionObserved,true);
 assert.equal(builder.evidence.deepseekResponse.finishReason,'stop');
 assert.equal(builder.evidence.deepseekResponse.usageReported,true);
 assert.ok(builder.evidence.deepseekResponse.rawStreamBytes>2000000);
 assert.ok(builder.evidence.deepseekResponse.visibleAnswerBytes<512000);
 assert.equal(f.app.db.prepare('SELECT status FROM studio_api_reservations WHERE execution_id=?').get(builder.id).status,'completed');
 assert.match(fs.readFileSync(f.s.root(f.project.id).resolve('index.html'),'utf8'),/^<!doctype html>/);
 assert.equal(done.state.tests.passed,true);
});

test('a true wire limit pauses unknown usage without replacement, retry or a successful checkpoint',async t=>{
 const f=await workflowFixture(t,{mode:'wire-limit'}),before=f.s.root(f.project.id).fingerprint(),done=await f.run();
 assert.equal(done.status,'paused');
 assert.equal(done.state.failure.code,'body_limit');
 assert.equal(f.calls.length,1);
 assert.equal(f.providerBodies.length,1);
 assert.equal(done.executions[0].evidence.remoteOutcomeUnknown,true);
 assert.equal(f.app.db.prepare('SELECT status FROM studio_api_reservations WHERE execution_id=?').get(done.executions[0].id).status,'unknown');
 assert.equal(f.s.root(f.project.id).fingerprint(),before);
 assert.equal(done.revisions.length,0);
});

test('a confirmed cutoff continues from the same checkpoint even with fallback disabled',async t=>{
 const f=await workflowFixture(t,{mode:'length-once',fallback:false}),j=await f.run();
 assert.equal(j.status,'awaiting_owner');
 assert.equal(j.request_id,f.body.requestId);
 assert.deepEqual(f.calls.map(c=>c.phase),['builder','builder','tester','reviewer']);
 const continuation=j.events.find(e=>e.kind==='output_continuation').content.outputContinuation;
 assert.equal(j.executions[0].checkpoint_hash,continuation.checkpointHash);
 assert.equal(j.executions[1].checkpoint_hash,continuation.checkpointHash);
 const packet=JSON.parse(f.providerBodies[1].messages[1].content);
 assert.equal(packet.goal,JSON.parse(f.providerBodies[0].messages[1].content).goal);
 assert.match(packet.outputContinuation,/smaller complete patch/);
 assert.equal(j.revisions.filter(r=>r.relative_path==='app.mjs').length,1);
});

test('a cutoff after a saved Builder batch keeps that batch and finishes the plan',async t=>{
 const f=await workflowFixture(t,{mode:'length-after-save',fallback:false});
 f.s.change(f.chat.id,'ready',{goal:'Build a full-stack reporting application with CSV exports and saved reports.'},'fixture_goal');
 const proposal=f.s.runScope.sendProposal(f.chat.id);
 Object.assign(f.body,{expectedVersion:proposal.version,proposalHash:proposal.hash});
 const j=await f.run();
 assert.equal(j.status,'awaiting_owner',j.state.alert);
 assert.equal(j.request_id,f.body.requestId);
 assert.deepEqual(f.calls.map(c=>c.phase),['builder','builder','builder','tester','reviewer']);
 const split=j.events.find(e=>e.kind==='output_continuation').content.outputContinuation;
 assert.notEqual(split.checkpointHash,j.executions[0].checkpoint_hash);
 assert.equal(split.checkpointHash,j.executions[2].checkpoint_hash);
 assert.equal(j.state.plan.items.length,2);
 assert.ok(j.state.plan.items.every(item=>item.status==='complete'));
 assert.equal(j.state.tests.passed,true);
});
