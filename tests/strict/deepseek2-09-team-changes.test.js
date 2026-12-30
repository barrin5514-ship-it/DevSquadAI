import {test} from 'node:test';
import assert from 'node:assert/strict';
import {teamRun,good} from '../helpers/team-run.js';

const roles={builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'};

// Promise: studio-roles.js changed() — a team chosen while the work was busy takes over at Retry,
// and the paused run's own roles are not silently replaced before that.
test('F081 a team queued during a running build is applied only when the owner resumes, and the resumed run uses it',async t=>{
 const gate=Promise.withResolvers();
 t.after(()=>gate.resolve());
 const f=await teamRun(t,{roles,wait:false,worker:({phase,agent,n})=>{
  if(phase==='builder'&&agent==='deepseek'&&n===1)return gate.promise;
  return null;
 }});
 // The first build is still running: the worker has not answered yet.
 assert.equal(f.s.get(f.id).status,'running');
 const live=f.s.get(f.id);
 const next={builder:'claude-code',tester:'deepseek',reviewer:'codex-personal'};
 const prefs=f.s.roleManager.update(f.projectId,{version:f.s.roleManager.get(f.projectId).version,chatId:live.id,chatVersion:live.version,roles:next});
 assert.equal(prefs.queued,true);
 assert.deepEqual(f.s.get(f.id).state.roles,roles);
 assert.deepEqual(f.s.get(f.id).state.pendingRoles,next);
 f.s.stop(f.id);
 gate.resolve({report:'Stopped.',files:[]});
 await f.s.wait(f.id);
 assert.equal(f.s.get(f.id).status,'stopped');
 f.s.retry(f.id,{requestId:crypto.randomUUID(),mode:'resume',expectedVersion:f.s.get(f.id).version});
 const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.deepEqual(done.state.roles,next);
 assert.equal(done.state.pendingRoles,null);
 assert.ok(f.calls.some(c=>c.phase==='builder'&&c.agent==='claude-code'));
 assert.ok(f.calls.some(c=>c.phase==='tester'&&c.agent==='deepseek'));
 assert.ok(f.calls.some(c=>c.phase==='reviewer'&&c.agent==='codex-personal'));
});

// Promise: studio-roles.js changed() — when the Reviewer is replaced at a Reviewer pause, the saved
// review is dropped and the Tester stage reruns before the new Reviewer decides.
test('F082 replacing the Reviewer at a Reviewer pause clears the old review and reruns Tester before the new Reviewer',async t=>{
 let back=false;
 const f=await teamRun(t,{roles,worker:({phase})=>{
  if(phase==='reviewer'&&!back)throw {code:'provider_error',stopped:true};
  return null;
 }});
 assert.equal(f.done.status,'paused');
 assert.equal(f.done.state.phase,'reviewer');
 const oldTests=f.done.state.tests;
 const before=f.calls.length;
 const prefs=f.s.roleManager.get(f.projectId);
 f.s.roleManager.update(f.projectId,{version:prefs.version,chatId:f.id,chatVersion:f.s.get(f.id).version,roles:{builder:'deepseek',tester:'codex-personal',reviewer:'nemotron'}});
 const changed=f.s.get(f.id);
 assert.equal(changed.state.phase,'tester');
 assert.equal(changed.state.review,null);
 assert.equal(changed.state.failure,null);
 back=true;
 f.s.retry(f.id,{requestId:crypto.randomUUID(),mode:'resume',expectedVersion:changed.version});
 const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.state.review.decision,'approved');
 const newCalls=f.calls.slice(before);
 assert.equal(newCalls[0].phase,'tester');
 assert.ok(newCalls.some(c=>c.phase==='reviewer'&&c.agent==='nemotron'));
 assert.notEqual(done.state.tests.testExecutionId,oldTests.testExecutionId);
 assert.equal(done.state.tests.testedRevisionHash,f.s.root(f.projectId).fingerprint());
});

// Promise: studio-roles.js changed() — a team change that does not touch the failed phase keeps the
// saved failure and its checkpoint, so Resume retries the same step with the same reason.
test('F083 changing a role unrelated to the failed phase keeps the failure reason and checkpoint intact',async t=>{
 let back=false;
 const f=await teamRun(t,{roles,worker:({phase})=>{
  if(phase==='builder'&&!back)throw {code:'provider_error',stopped:true};
  return null;
 }});
 assert.equal(f.done.status,'paused');
 assert.equal(f.done.state.failure.phase,'builder');
 const checkpoint=f.done.state.failure.checkpointHash;
 const prefs=f.s.roleManager.get(f.projectId);
 f.s.roleManager.update(f.projectId,{version:prefs.version,chatId:f.id,chatVersion:f.s.get(f.id).version,roles:{builder:'deepseek',tester:'codex-personal',reviewer:'nemotron'}});
 const changed=f.s.get(f.id);
 assert.equal(changed.state.failure.phase,'builder');
 assert.equal(changed.state.failure.checkpointHash,checkpoint);
 assert.equal(changed.state.phase,'builder');
 back=true;
 f.s.retry(f.id,{requestId:crypto.randomUUID(),mode:'resume',expectedVersion:changed.version});
 const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.state.review.decision,'approved');
});

// Promise: studio-independence.js independentRoles — two Codex logins are one family, so a team
// that would let Codex test Codex is refused and the saved team is unchanged.
test('F084 a team that would let one Codex login test another is refused and leaves the saved team untouched',async t=>{
 const f=await teamRun(t,{roles});
 const before=f.s.roleManager.get(f.projectId);
 assert.throws(()=>f.s.roleManager.update(f.projectId,{version:before.version,chatId:f.id,chatVersion:f.s.get(f.id).version,roles:{builder:'codex-personal',tester:'codex-school',reviewer:'claude-code'}}),/independent/i);
 const after=f.s.roleManager.get(f.projectId);
 assert.deepEqual(after.roles,before.roles);
 assert.equal(after.version,before.version);
});

// Promise: studio-roles.js update() — a role save carrying a stale chat version is refused, so a
// team chosen against an old view cannot overwrite the team that is actually running.
test('F085 a role save with a stale chat version is refused and the running team is not changed',async t=>{
 const gate=Promise.withResolvers();
 t.after(()=>gate.resolve());
 const f=await teamRun(t,{roles,wait:false,worker:({phase,agent,n})=>{
  if(phase==='builder'&&agent==='deepseek'&&n===1)return gate.promise;
  return null;
 }});
 assert.equal(f.s.get(f.id).status,'running');
 const live=f.s.get(f.id);
 const staleChatVersion=live.version-1;
 assert.throws(()=>f.s.roleManager.update(f.projectId,{version:f.s.roleManager.get(f.projectId).version,chatId:live.id,chatVersion:staleChatVersion,roles:{builder:'claude-code',tester:'deepseek',reviewer:'codex-personal'}}),/changed|Refresh/i);
 assert.equal(f.s.get(f.id).state.pendingRoles,undefined);
 assert.deepEqual(f.s.get(f.id).state.roles,roles);
 f.s.stop(f.id);
 gate.resolve({report:'Stopped.',files:[]});
 await f.s.wait(f.id);
 assert.equal(f.s.get(f.id).status,'stopped');
});

// Promise: studio-roles.js changed() — a team change while paused at a Tester failure does not
// discard the saved failure; Resume retries the Tester stage with the new team.
test('F086 changing the Tester at a Tester pause keeps the failure and Resume reruns the Tester with the new worker',async t=>{
 let back=false;
 const f=await teamRun(t,{roles,worker:({phase})=>{
  if(phase==='tester'&&!back)throw {code:'provider_error',stopped:true};
  return null;
 }});
 assert.equal(f.done.status,'paused');
 assert.equal(f.done.state.failure.phase,'tester');
 const prefs=f.s.roleManager.get(f.projectId);
 f.s.roleManager.update(f.projectId,{version:prefs.version,chatId:f.id,chatVersion:f.s.get(f.id).version,roles:{builder:'deepseek',tester:'nemotron',reviewer:'claude-code'}});
 const changed=f.s.get(f.id);
 assert.equal(changed.state.failure.phase,'tester');
 assert.equal(changed.state.phase,'tester');
 const before=f.calls.length;
 back=true;
 f.s.retry(f.id,{requestId:crypto.randomUUID(),mode:'resume',expectedVersion:changed.version});
 const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 const newCalls=f.calls.slice(before);
 assert.ok(newCalls.some(c=>c.phase==='tester'&&c.agent==='nemotron'));
 assert.equal(done.state.testProvenance.tester,'nemotron');
});

// Promise: studio-roles.js update() — a team change made while the work is ready for the owner
// does not restart or discard the finished work.
test('F087 changing the team while work awaits the owner leaves the finished work and its review untouched',async t=>{
 const f=await teamRun(t,{roles});
 assert.equal(f.done.status,'awaiting_owner');
 const beforeCalls=f.calls.length;
 const beforeTests=f.done.state.tests;
 const beforeReview=f.done.state.review;
 const beforeRoles=f.done.state.roles;
 const prefs=f.s.roleManager.update(f.projectId,{version:f.s.roleManager.get(f.projectId).version,chatId:f.id,chatVersion:f.s.get(f.id).version,roles:{builder:'deepseek',tester:'codex-personal',reviewer:'nemotron'}});
 assert.equal(prefs.queued,true);
 const after=f.s.get(f.id);
 assert.equal(after.status,'awaiting_owner');
 assert.deepEqual(after.state.tests,beforeTests);
 assert.deepEqual(after.state.review,beforeReview);
 assert.deepEqual(after.state.roles,beforeRoles);
 assert.equal(f.calls.length,beforeCalls);
});

// Promise: studio-roles.js changed() — a team change made while paused at a Reviewer failure
// clears the old review and reruns Tester before the new Reviewer decides.
test('F088 changing the Reviewer at a Reviewer failure clears the old review and reruns Tester before the new Reviewer',async t=>{
 let back=false;
 const f=await teamRun(t,{roles,worker:({phase})=>{
  if(phase==='reviewer'&&!back)throw {code:'provider_error',stopped:true};
  return null;
 }});
 assert.equal(f.done.status,'paused');
 assert.equal(f.done.state.failure.phase,'reviewer');
 const oldTests=f.done.state.tests;
 const before=f.calls.length;
 const prefs=f.s.roleManager.get(f.projectId);
 f.s.roleManager.update(f.projectId,{version:prefs.version,chatId:f.id,chatVersion:f.s.get(f.id).version,roles:{builder:'deepseek',tester:'codex-personal',reviewer:'nemotron'}});
 const changed=f.s.get(f.id);
 assert.equal(changed.state.phase,'tester');
 assert.equal(changed.state.review,null);
 assert.equal(changed.state.failure,null);
 back=true;
 f.s.retry(f.id,{requestId:crypto.randomUUID(),mode:'resume',expectedVersion:changed.version});
 const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.state.review.decision,'approved');
 const newCalls=f.calls.slice(before);
 assert.equal(newCalls[0].phase,'tester');
 assert.ok(newCalls.some(c=>c.phase==='reviewer'&&c.agent==='nemotron'));
 assert.notEqual(done.state.tests.testExecutionId,oldTests.testExecutionId);
});

// Promise: studio-roles.js changed() — a team change made while paused at a Builder failure
// keeps the Builder stage and its failure, and Resume retries the Builder with the new worker.
test('F089 changing the Builder at a Builder failure keeps the failure and Resume retries the Builder with the new worker',async t=>{
 let back=false;
 const f=await teamRun(t,{roles,worker:({phase})=>{
  if(phase==='builder'&&!back)throw {code:'provider_error',stopped:true};
  return null;
 }});
 assert.equal(f.done.status,'paused');
 assert.equal(f.done.state.failure.phase,'builder');
 const prefs=f.s.roleManager.get(f.projectId);
 f.s.roleManager.update(f.projectId,{version:prefs.version,chatId:f.id,chatVersion:f.s.get(f.id).version,roles:{builder:'claude-code',tester:'codex-personal',reviewer:'deepseek'}});
 const changed=f.s.get(f.id);
 assert.equal(changed.state.failure.phase,'builder');
 assert.equal(changed.state.phase,'builder');
 const before=f.calls.length;
 back=true;
 f.s.retry(f.id,{requestId:crypto.randomUUID(),mode:'resume',expectedVersion:changed.version});
 const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 const newCalls=f.calls.slice(before);
 assert.ok(newCalls.some(c=>c.phase==='builder'&&c.agent==='claude-code'));
 assert.equal(done.state.review.decision,'approved');
});

// Promise: studio-roles.js update() — a team change made while the work is stopped does not
// silently start a run; the owner must still press Resume.
test('F090 changing the team while stopped does not start a run and the owner must still resume',async t=>{
 const gate=Promise.withResolvers();
 t.after(()=>gate.resolve());
 const f=await teamRun(t,{roles,wait:false,worker:({phase,agent,n})=>{
  if(phase==='builder'&&agent==='deepseek'&&n===1)return gate.promise;
  return null;
 }});
 assert.equal(f.s.get(f.id).status,'running');
 f.s.stop(f.id);
 gate.resolve({report:'Stopped.',files:[]});
 await f.s.wait(f.id);
 assert.equal(f.s.get(f.id).status,'stopped');
 const before=f.calls.length;
 const prefs=f.s.roleManager.update(f.projectId,{version:f.s.roleManager.get(f.projectId).version,chatId:f.id,chatVersion:f.s.get(f.id).version,roles:{builder:'claude-code',tester:'deepseek',reviewer:'codex-personal'}});
 assert.equal(prefs.queued,false);
 assert.equal(f.s.get(f.id).status,'stopped');
 assert.equal(f.calls.length,before);
 assert.deepEqual(f.s.get(f.id).state.roles,{builder:'claude-code',tester:'deepseek',reviewer:'codex-personal'});
});
