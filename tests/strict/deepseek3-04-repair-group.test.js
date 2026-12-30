// SIMULATION ONLY. Real StudioWorkers, repair council, takeover rules and answer
// readers run here; only the AI replies, the network and the test runner are scripted.
// H031-H040: the repair group when members are lost, busy, wrong or disagree, and
// how often it may meet.
import test from 'node:test';
import assert from 'node:assert/strict';
import {faultLab,broken} from '../helpers/fault-lab.js';
import {councilEvidence,councilTerms} from '../../src/services/studio-repair-council.js';

const DS='deepseek',CX='codex-personal',CL='claude-code';
const roles={builder:DS,tester:CX,reviewer:CL};
const finished=(r,f)=>{assert.deepEqual(broken(r),[]);assert.equal(r.status,'awaiting_owner',r.alert+'\n'+f.log.join('\n'));};
const results=f=>f.studio().detail(f.chatId()).events.filter(e=>e.kind==='repair_council_result').map(e=>e.content);
// The test runner fails every time, so the repair group keeps being asked.
const alwaysFail=Array(40).fill('fail');

// Promise: studio-repair-council.js (discuss, quorum branch) — a group that cannot
// reach quorum still lets the normal correction path run, and the build finishes.
test('SIMULATED a repair group that never reaches quorum still leads to repairs, and tests that never pass end in a clear stop',async t=>{
 const f=await faultLab({roles,fallback:true,backup:true,task:'Make one page.',script:{tests:alwaysFail,council:Array(60).fill('disagree')},waitMs:20000,maxCalls:120});
 t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);assert.equal(r.status,'paused');assert.match(r.alert,/STUCK/);
 assert.ok(r.councilRounds>=1,'the group met');
 const out=results(f).map(x=>x.outcome);
 assert.ok(out.includes('findings_only'),'the findings were still used: '+out.join(','));
});

// Promise: studio-repair-council.js (unagreedLimit) — repairs without agreement are
// capped, and the owner is told plainly with a working Retry.
test('SIMULATED repairs without agreement stop at the limit with a true reason and Retry works',async t=>{
 const f=await faultLab({roles,fallback:true,backup:true,task:'Make one page.',script:{tests:alwaysFail,council:Array(60).fill('disagree')},waitMs:20000,maxCalls:200});
 t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused');
 assert.match(r.alert,/STUCK/);
 assert.ok(r.councilRounds>=1&&r.councilRounds<=8);
 const again=await f.retry();
 finished(again,f);
});

// Promise: studio-repair-council.js (discuss, repeated_cause) — the same agreed cause
// after several repairs pauses for the owner instead of going in circles.
test('SIMULATED the same agreed cause after several repairs pauses for the owner and Retry finishes',async t=>{
 const f=await faultLab({roles,fallback:true,backup:true,task:'Make one page.',script:{tests:alwaysFail,council:[]},waitMs:20000,maxCalls:200});
 t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused');
 assert.match(r.alert,/STUCK/);
 assert.ok(r.councilRounds>=2&&r.councilRounds<=8,'met a bounded number of times: '+r.councilRounds);
 const again=await f.retry();
 finished(again,f);
});

// Promise: studio-repair-council.js (discuss, advice_only) — a member whose program
// may still be running stops the repair, and the owner's next button works.
test('SIMULATED a group member that always goes silent never makes the build run on without end, and Retry finishes',async t=>{
 const f=await faultLab({roles,fallback:true,backup:true,task:'Make one page.',script:{tests:alwaysFail},sick:{[CX]:packet=>packet.phase==='council_diagnosis'?'stalled':null},waitMs:20000,maxCalls:120});
 t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused');
 assert.ok(r.calls<=60);
 const again=await f.retry();
 finished(again,f);
});

// Promise: studio-repair-council.js (discuss, absent) — a member out of usage is not
// asked again in the same run; the other two agree and the build finishes.
test('SIMULATED a group member out of usage is not asked again and the other two agree',async t=>{
 const f=await faultLab({roles,fallback:true,backup:true,task:'Make one page.',script:{tests:['fail']},sick:{[CX]:packet=>packet.phase==='council_diagnosis'?'usageLimit':null},waitMs:20000,maxCalls:60});
 t.after(()=>f.close());
 const r=await f.run();
 finished(r,f);
 assert.equal(f.sent.filter(s=>s.agent===CX&&s.phase==='council_diagnosis').length,1,'asked once, then remembered as unavailable');
 assert.ok(results(f).some(x=>x.outcome==='agreed'),'the remaining two agreed');
 assert.ok(results(f).some(x=>x.absent?.some(a=>a.agent===CX)),'the absent member is on record');
});

// Promise: studio-repair-council.js (councilEvidence, labelFrom) — a diagnosis with
// the right cause and fix but missing labels or confidence is still used.
test('SIMULATED a diagnosis missing its labels or confidence is still used, and the build finishes',async t=>{
 const f=await faultLab({roles,fallback:true,backup:true,task:'Make one page.',script:{tests:['fail'],council:['noFixLabel','noCauseLabel','noConfidence']},waitMs:20000,maxCalls:60});
 t.after(()=>f.close());
 const r=await f.run();
 finished(r,f);
 assert.ok(results(f).some(x=>x.outcome==='agreed'),'the group agreed despite the missing labels');
 const filled=councilEvidence({cause:'The step went wrong.',fix:'Do it again.'});
 assert.equal(filled.causeKey,'the-step-went-wrong');
 assert.equal(filled.fixKey,'do-it-again');
 assert.equal(filled.confidence,'low');
});


// Promise: studio-repair-council.js (discuss, toTester) — the worker whose own step
// failed never judges that step; the Reviewer decides instead.
test('SIMULATED the Reviewer decides when the group disagrees, never the failing worker',async t=>{
 const f=await faultLab({roles,fallback:true,backup:true,task:'Make one page.',script:{tests:['fail'],council:Array(20).fill('disagree')},waitMs:20000,maxCalls:120});
 t.after(()=>f.close());
 const r=await f.run();
 finished(r,f);
 const decided=results(f).filter(x=>x.outcome==='findings_only'&&x.decidedBy);
 assert.ok(decided.length>0,'someone decided');
 for(const x of decided)assert.notEqual(x.decidedBy,roles.builder,'the Builder never judges its own step');
 assert.ok(decided.some(x=>x.decidedBy===CL),'the Reviewer decided');
});

// Promise: studio-repair-council.js (discuss, quorum) — a group with fewer than two
// independent workers does not meet and the build still finishes.
test('SIMULATED a group with fewer than two independent workers does not meet',async t=>{
 const f=await faultLab({roles,fallback:true,backup:true,task:'Make one page.',script:{tests:['fail']},sick:{[CX]:'usageLimit',[CL]:'usageLimit'},waitMs:20000,maxCalls:60});
 t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused');
 assert.match(r.alert,/usage or rate limit/);
 assert.equal(r.councilRounds,0,'no meeting without two independent workers');
 assert.ok(councilTerms(roles,[DS,CX,CL]),'three families are a group');
});

// Promise: studio-repair-council.js (discuss, advice_only) — a group member whose
// answer was lost on the way does not stop a repair the others agree on.
test('SIMULATED a group member whose answer was lost on the way does not stop the repair',async t=>{
 const f=await faultLab({roles,fallback:true,backup:true,task:'Make one page.',script:{tests:['fail']},sick:{[DS]:packet=>packet.phase==='council_diagnosis'?'dropped':null},waitMs:20000,maxCalls:60});
 t.after(()=>f.close());
 const r=await f.run();
 finished(r,f);
 assert.ok(results(f).some(x=>x.outcome==='agreed'),'the other two agreed');
 assert.equal(f.sent.filter(s=>s.agent===DS&&s.phase==='council_diagnosis').length,1,'the lost call is not sent again');
});
