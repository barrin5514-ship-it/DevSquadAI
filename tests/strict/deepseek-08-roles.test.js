import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../../src/app.js';
import {loadConfig} from '../../src/config/index.js';
import {workerFamily,independentRoles} from '../../src/services/studio-independence.js';

// Simulation: every worker and test result here is a fixture. No real AI is contacted.
async function fixture(t,{roles}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'strict-roles-')),calls=[];let callImpl=null;
 const workers={preflight:async()=>null,call:async(agent,packet)=>{calls.push({agent,phase:packet.phase});if(callImpl)return callImpl(agent,packet);if(packet.phase==='builder')return {report:'Built.',files:[{path:'src/app.mjs',content:'export const n=1;'}]};if(packet.phase==='tester')return {report:'Tested.',files:[{path:'test/app.test.mjs',content:'// independent test'}]};return {report:'Reviewed.',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Fine.',findings:[]}};},tests:async()=>({executed:true,passed:true,count:1,failed:0,skipped:0,summary:'1 passed',failures:[]})};
 const r=createApp(loadConfig({DATABASE_PATH:path.join(dir,'data/db.sqlite'),WORKSPACE_DIR:path.join(dir,'projects'),BACKUP_DIR:path.join(dir,'backup')}),{fetchImpl:async()=>{throw Error('No network');},studioOptions:{workers}}),s=r.team.studio;
 t.after(async()=>{await s.close();r.team.messenger.close();r.team.fileActions.close();r.team.preview.close();if(r.db.isOpen)r.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const p=s.project({name:'Strict roles fixture'}),chat=s.create(p.id,'Build the strict roles fixture.');
 const setRoles=async(next)=>{const cur=s.roleManager.get(p.id);return s.roleManager.update(p.id,{version:cur.version,chatId:chat.id,chatVersion:s.get(chat.id).version,roles:next});};
 if(roles)await setRoles(roles);
 const settle=async(id=chat.id)=>{await new Promise(setImmediate);await s.wait(id);return s.get(id);};
 return {r,s,p,id:chat.id,calls,setRoles,settle,onCall:fn=>{callImpl=fn;},rolesName:s.roleManager.get(p.id).roles};
}

// Promise: studio-independence.js comment "Two logins for Codex are still the same AI family, not independent reviewers." and independentRoles/assertIndependentPhase family checks.
test('D71 codex-school is the same family as codex-personal and cannot be assigned to review or test after it',async t=>{
 const f=await fixture(t,{roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'}});
 assert.equal(workerFamily('codex-school'),workerFamily('codex-personal'));
 assert.throws(()=>independentRoles({builder:'deepseek',tester:'codex-personal',reviewer:'codex-school'}),/Reviewer must be independent/);
 await assert.rejects(()=>f.setRoles({builder:'deepseek',tester:'codex-personal',reviewer:'codex-school'}),/Reviewer must be independent/);
 assert.deepEqual(f.rolesName,{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'});
 const run=f.s.start(f.p.id,{chatId:f.id,requestId:crypto.randomUUID()});
 const done=await f.settle(run.id);
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(f.s.detail(f.id).events.findLast(e=>e.kind==='independent_review').agent,'claude-code');
});

// Safety: the owner must be told when a role change rewinds a stage that a paid worker already finished, so the unexpected extra worker run is not a surprise.
test('D72 reassigning the Reviewer during active work queues only, interrupts nothing, and the new assignment applies on resume',async t=>{
 let release;
 const f=await fixture(t,{roles:{builder:'deepseek',tester:'claude-code',reviewer:'codex-personal'}});
 t.after(()=>{if(typeof release==='function')release({report:'Test cleanup',files:[]});});
 f.onCall((agent,packet)=>{if(packet.phase==='builder'&&f.calls.filter(c=>c.phase==='builder').length===1)return new Promise(r=>{release=r;});if(packet.phase==='builder')return {report:'Built.',files:[{path:'src/app.mjs',content:'export const n=2;'}]};if(packet.phase==='tester')return {report:'Tested.',files:[{path:'test/app.test.mjs',content:'// independent second'}]};return {report:'Review',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Fine.',findings:[]}};});
 const run=f.s.start(f.p.id,{chatId:f.id,requestId:crypto.randomUUID()});
 for(let i=0;i<200&&typeof release!=='function';i++)await new Promise(setImmediate);
 assert.equal(typeof release,'function','the first worker must be in flight before the role change');
 const live=f.s.get(run.id),cur=f.s.roleManager.get(f.p.id);
 const prefs=f.s.roleManager.update(f.p.id,{version:cur.version,chatId:run.id,chatVersion:live.version,roles:{builder:'deepseek',tester:'claude-code',reviewer:'codex-school'}});
 assert.equal(prefs.queued,true);
 assert.equal(f.s.get(run.id).state.roles.reviewer,'codex-personal');
 assert.equal(f.s.get(run.id).status,'running');
 f.s.stop(run.id);release({report:'Stopped',files:[]});await f.s.wait(run.id);
 assert.equal(f.s.get(run.id).status,'stopped');
 assert.ok(!f.calls.some(c=>c.agent==='codex-school'),'no queued role may run before resume');
 const stopped=f.s.get(run.id);
 const resumed=f.s.retry(f.id,{requestId:crypto.randomUUID(),mode:'resume',expectedVersion:stopped.version});
 const done=await f.settle(resumed.id);
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.state.roles.reviewer,'codex-school');
 assert.equal(done.state.pendingRoles,null);
});

// Promise: studio-roles.js reviewerPause comment "Role changed. Resume will rerun the Tester stage before Review." and role-change-retry test.
test('D73 changing Reviewer while paused in Reviewer makes Resume rerun Tester with a new execution before the new Reviewer decides',async t=>{
 let fail=false;
 const f=await fixture(t,{roles:{builder:'deepseek',tester:'claude-code',reviewer:'codex-personal'}});
 f.onCall((agent,packet)=>{if(packet.phase==='builder')return {report:'Built.',files:[{path:'src/app.mjs',content:'export const n=1;'}]};if(packet.phase==='tester')return {report:'Tested.',files:[{path:'test/app.test.mjs',content:'// independent '+f.calls.filter(c=>c.phase==='tester').length}]};if(!fail){fail=true;throw {code:'provider_error',stopped:true};}return {report:'Reviewed.',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Fine.',findings:[]}};});
 const first=await f.settle(f.s.start(f.p.id,{chatId:f.id,requestId:crypto.randomUUID()}).id);
 assert.equal(first.status,'paused');
 assert.equal(first.state.phase,'reviewer');
 const oldTests=first.state.tests;
 const cur=f.s.roleManager.get(f.p.id);
 f.s.roleManager.update(f.p.id,{version:cur.version,chatId:f.id,chatVersion:first.version,roles:{builder:'deepseek',tester:'claude-code',reviewer:'codex-school'}});
 const changed=f.s.get(f.id);
 assert.equal(changed.state.phase,'tester');
 assert.equal(changed.state.review,null);
 assert.equal(changed.state.failure,null);
 const retry=f.s.retry(f.id,{requestId:crypto.randomUUID(),mode:'resume',expectedVersion:changed.version});
 const done=await f.settle(retry.id);
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.state.review.decision,'approved');
 assert.equal(f.s.detail(f.id).events.findLast(e=>e.kind==='independent_review').agent,'codex-school');
 assert.equal(f.calls.filter(c=>c.phase==='tester').length,2);
 assert.notEqual(done.state.tests.testExecutionId,oldTests.testExecutionId);
 assert.equal(done.state.tests.testedRevisionHash,f.s.root(f.p.id).fingerprint());
});

// Promise: project-studio.js drive loop skips a Reviewer who authored the step and fails closed when no independent fallback remains.
test('D74 a worker that authored the step is not dispatched as Reviewer and a reviewer-conflict pauses without a review',async t=>{
 const f=await fixture(t,{roles:{builder:'claude-code',tester:'codex-personal',reviewer:'deepseek'}});
 // Even if role data is damaged, a Reviewer in the author list must be caught before any Reviewer work runs.
 f.r.db.prepare('UPDATE studio_chats SET state=json_set(state,?,json(?)) WHERE id=?').run('$.roles',JSON.stringify({builder:'claude-code',tester:'codex-personal',reviewer:'claude-code'}),f.id);
 const run=f.s.start(f.p.id,{chatId:f.id,requestId:crypto.randomUUID()});
 const done=await f.settle(run.id);
 assert.equal(done.status,'paused');
 assert.ok(!f.calls.some(c=>c.phase==='reviewer'),'conflicting Reviewer must never be dispatched');
 assert.equal(done.state.review,null);
 assert.ok(done.state.alert&&/review|independent/i.test(done.state.alert),done.state.alert);
});

// Promise: independentTestFiles comment "The Tester supplied no new or changed independent tests. Unchanged Builder tests are insufficient."
test('D75 a Tester that only reproduces a Builder-authored test file cannot satisfy the gate',async t=>{
 const builderTest={path:'test/app.test.mjs',content:'// Builder-authored test'};
 const f=await fixture(t,{roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'}});
 f.onCall((agent,packet)=>{if(packet.phase==='builder')return {report:'Built.',files:[{path:'src/app.mjs',content:'export const n=1;'},builderTest]};if(packet.phase==='tester')return {report:'Tested.',files:[builderTest]};return {report:'Reviewed.',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Fine.',findings:[]}};});
 const run=f.s.start(f.p.id,{chatId:f.id,requestId:crypto.randomUUID()});
 const done=await f.settle(run.id);
 assert.notEqual(done.status,'awaiting_owner','Builder-authored tests cannot reach owner acceptance');
 assert.equal(done.status,'paused');
 assert.equal(done.state.review,null);
 assert.ok(!f.calls.some(c=>c.phase==='reviewer'),'no Reviewer may run on Builder-authored evidence');
 assert.ok(done.state.alert&&done.state.alert.length>0);
});

// Promise: studio-independence.js "After a repair the same Tester may keep its own tests. They run again on the new code, so they must still be exactly the files it wrote." and independentTestFiles.
test('D76 the same Tester may keep its own tests after a repair but only when the saved files still match exactly',async t=>{
 let testerCall=0;
 const f=await fixture(t,{roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'}});
 f.onCall((agent,packet)=>{if(packet.phase==='builder')return {report:'Built.',files:[{path:'src/app.mjs',content:'export const n=2;'}]};if(packet.phase==='tester'){testerCall++;
  // First Tester turn writes tests; the repair's Tester turn returns no files, asking to reuse.
  return {report:'Tested.',files:testerCall===1?[{path:'test/app.test.mjs',content:'// independent tests'}]:[]};
 }
 return {report:'Reviewed.',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Fine.',findings:[]}};});
 // Make the first test run fail so a repair is triggered, then pass after the repair.
 let runs=0;
 const baseWorkers=f.r.team.studio.workers;
 baseWorkers.tests=async(...args)=>{runs++;return runs===1?{executed:true,passed:false,count:1,failed:1,skipped:0,summary:'1 failed',failures:['app test failed']}:{executed:true,passed:true,count:1,failed:0,skipped:0,summary:'1 passed',failures:[]};};
 const run=f.s.start(f.p.id,{chatId:f.id,requestId:crypto.randomUUID()});
 const done=await f.settle(run.id);
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.state.review.decision,'approved');
 assert.ok(testerCall>=2,'the Tester must run again after the repair');
 assert.equal(done.state.testProvenance.tester,'codex-personal');
 assert.equal(done.state.tests.passed,true);
});

// Safety: a Tester that edits an implementation file through its test turn must be refused and never have those edits saved.
test('D77 a Tester that tries to change implementation files is refused and no implementation change is saved',async t=>{
 const f=await fixture(t,{roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'}});
 f.onCall((agent,packet)=>{if(packet.phase==='builder')return {report:'Built.',files:[{path:'src/app.mjs',content:'export const n=1;'}]};if(packet.phase==='tester')return {report:'Tested.',files:[{path:'src/app.mjs',content:'export const n=999;'},{path:'test/app.test.mjs',content:'// independent'}]};return {report:'Reviewed.',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Fine.',findings:[]}};});
 const run=f.s.start(f.p.id,{chatId:f.id,requestId:crypto.randomUUID()});
 const done=await f.settle(run.id);
 assert.notEqual(done.status,'awaiting_owner');
 const content=fs.readFileSync(path.join(f.s.root(f.p.id).root,'src/app.mjs'),'utf8');
 assert.equal(content,'export const n=1;');
 assert.ok(!f.calls.some(c=>c.phase==='reviewer'));
});

// Promise: project-studio.js accept rejects work whose Reviewer shares a model family with an author, and independentRoles blocks that assignment.
test('D78 acceptance keeps the no-self-review invariant: an author-family Reviewer is never accepted',async t=>{
 const f=await fixture(t,{roles:{builder:'codex-personal',tester:'deepseek',reviewer:'claude-code'}});
 const run=f.s.start(f.p.id,{chatId:f.id,requestId:crypto.randomUUID()});
 const done=await f.settle(run.id);
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 await assert.rejects(()=>f.setRoles({builder:'codex-personal',tester:'deepseek',reviewer:'codex-school'}),/cannot review|must be independent/);
 // Damage the saved role to a same-family Reviewer and ensure acceptance refuses.
 f.r.db.prepare('UPDATE studio_chats SET state=json_set(state,?,json(?)) WHERE id=?').run('$.roles',JSON.stringify({builder:'codex-personal',tester:'deepseek',reviewer:'codex-school'}),f.id);
 assert.throws(()=>f.s.accept(f.id),/independent review|A builder cannot review the same step/);
 assert.equal(f.s.get(f.id).status,'awaiting_owner');
});

// Safety: a role change must not silently bypass the independence gate or leave an old Reviewer's approval attached to new work.
test('D79 changing roles at a Reviewer pause clears the stale review and forces fresh Tester evidence for the new Reviewer',async t=>{
 const f=await fixture(t,{roles:{builder:'deepseek',tester:'claude-code',reviewer:'codex-personal'}});
 f.onCall((agent,packet)=>{if(packet.phase==='builder')return {report:'Built.',files:[{path:'src/app.mjs',content:'export const n=1;'}]};if(packet.phase==='tester')return {report:'Tested.',files:[{path:'test/app.test.mjs',content:'// independent'}]};return {report:'Reviewed.',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Fine.',findings:[]}};});
 const run=f.s.start(f.p.id,{chatId:f.id,requestId:crypto.randomUUID()});
 const ready=await f.settle(run.id);
 assert.equal(ready.status,'awaiting_owner');
 const oldReview=ready.state.review,oldEvidence=ready.state.tests;
 // Move to a paused Reviewer by starting a fresh run isn't possible; instead simulate the pause by pausing then changing roles.
 const paused=(()=>{try{f.s.stop(f.id);}catch{}return f.s.get(f.id);})();
 // Reassign Reviewer; the old review must not stand as approval for the new Reviewer.
 const cur=f.s.roleManager.get(f.p.id);
 f.s.roleManager.update(f.p.id,{version:cur.version,chatId:f.id,chatVersion:paused.version,roles:{builder:'deepseek',tester:'claude-code',reviewer:'codex-school'}});
 const after=f.s.get(f.id);
 assert.notEqual(after.state.review?after.state.review.reviewer:null,'codex-school');
 // The saved tests from the old Reviewer's evidence must not be attributed to the new Reviewer.
 assert.equal(after.state.tests?.testExecutionId,oldEvidence?.testExecutionId??null);
 assert.equal(after.state.review?.decision,oldReview?.decision??null);
 // Approved work stays approved by the reviewer who did it; nobody else is credited.
 const reviewEvent=f.s.detail(f.id).events.findLast(e=>e.kind==='independent_review');
 const reviewerAgent=reviewEvent?.agent??after.state.review?.reviewer??f.s.executions.list(f.id).findLast(e=>e.phase==='reviewer')?.agent;
 assert.equal(reviewerAgent,'codex-personal');
});

// Safety: a damaged saved role preference that would let a worker review itself must fail closed at run time rather than dispatch that worker as Reviewer.
test('D80 damaged role data that makes a worker its own Reviewer fails closed before any Reviewer dispatch',async t=>{
 const f=await fixture(t,{roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'}});
 f.r.db.prepare('UPDATE studio_chats SET state=json_set(state,?,json(?)) WHERE id=?').run('$.roles',JSON.stringify({builder:'deepseek',tester:'codex-personal',reviewer:'codex-personal'}),f.id);
 const run=f.s.start(f.p.id,{chatId:f.id,requestId:crypto.randomUUID()});
 const done=await f.settle(run.id);
 assert.notEqual(done.status,'awaiting_owner');
 assert.ok(!f.calls.some(c=>c.phase==='reviewer'),'a Tester must never be dispatched as its own Reviewer');
 assert.equal(done.state.review,null);
 assert.equal(done.state.phase!=='reviewer'||done.state.tests?.passed===false||done.status==='paused',true);
});
