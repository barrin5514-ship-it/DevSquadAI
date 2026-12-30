// SIMULATION ONLY. Real StudioWorkers, NemotronWorker, ProviderAdapter, DeepSeek
// stream reader and Codex/Claude command-line reader; scripted AI replies.
// H001-H010: two AIs in trouble at once, in every seat, with different kinds of
// trouble, and whether the build finishes, or stops clearly and the way on works when an able independent team remains.
import test from 'node:test';
import assert from 'node:assert/strict';
import {faultLab,broken} from '../helpers/fault-lab.js';

const DS='deepseek',CX='codex-personal',CL='claude-code';
const teams=[[DS,CX,CL],[CX,CL,DS],[CL,DS,CX],[DS,CL,CX],[CX,DS,CL],[CL,CX,DS]];
const finished=async(r,f)=>{
 assert.deepEqual(broken(r),[]);
 if(r.status==='awaiting_owner')return;
 assert.equal(r.status,'paused',r.alert);
 assert.match(r.alert,/No available independent worker|no other independent worker|unknown/i,f.log.join('\n'));
 const end=await f.recover();
 assert.deepEqual(broken(end),[]);
 assert.equal(end.status,'awaiting_owner',end.alert+'\n'+f.log.join('\n'));
};

// A worker that is wrong in a different way each time, as real AIs are.
const differently=(phase,...names)=>{let n=0;return packet=>packet.phase===phase?names[Math.min(n++,names.length-1)]:null;};

// H001: Builder and Tester both lose their answers (dropped connection) in every seat order.
// Promise: "if one able independent team remains, the build finishes" (studio-failover.js tryNext/swap).
test('SIMULATED in every seat order: Builder and Tester both lose their answers and the build finishes, or stops clearly and the way on works',async t=>{
 for(const team of teams)await t.test(team.join(' / '),async t=>{
  const f=await faultLab({sick:{[team[0]]:'dropped',[team[1]]:'dropped'},roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60});
  t.after(()=>f.close());
  const r=await f.run();
  await finished(r,f);
  assert.ok(r.calls>0);
 });
});

// H002: Builder and Reviewer both lose their answers in every seat order.
// Promise: "if one able independent team remains, the build finishes" (studio-failover.js tryNext/swap).
test('SIMULATED in every seat order: Builder and Reviewer both lose their answers and the build finishes, or stops clearly and the way on works',async t=>{
 for(const team of teams)await t.test(team.join(' / '),async t=>{
  const f=await faultLab({sick:{[team[0]]:'dropped',[team[2]]:'dropped'},roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60});
  t.after(()=>f.close());
  const r=await f.run();
  await finished(r,f);
  assert.ok(r.calls>0);
 });
});

// H003: Tester and Reviewer both lose their answers in every seat order.
// Promise: "if one able independent team remains, the build finishes" (studio-failover.js tryNext/swap).
test('SIMULATED in every seat order: Tester and Reviewer both lose their answers and the build finishes, or stops clearly and the way on works',async t=>{
 for(const team of teams)await t.test(team.join(' / '),async t=>{
  const f=await faultLab({sick:{[team[1]]:'dropped',[team[2]]:'dropped'},roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60});
  t.after(()=>f.close());
  const r=await f.run();
  await finished(r,f);
  assert.ok(r.calls>0);
 });
});

// H004: Builder and Tester in trouble in two DIFFERENT ways (garbled reply vs. empty tests).
// Promise: "if one able independent team remains, the build finishes" (studio-failover.js tryNext/swap).
test('SIMULATED in every seat order: Builder garbled and Tester empty tests, the build finishes, or stops clearly and the way on works',async t=>{
 for(const team of teams)await t.test(team.join(' / '),async t=>{
  const f=await faultLab({sick:{[team[0]]:'garbled',[team[1]]:packet=>packet.phase==='tester'?'emptyTests':null},roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60});
  t.after(()=>f.close());
  const r=await f.run();
  await finished(r,f);
  assert.ok(r.calls>0);
 });
});

// H005: Builder and Reviewer in trouble in two DIFFERENT ways (noFiles vs. reviewMissing).
// Promise: "if one able independent team remains, the build finishes" (studio-failover.js tryNext/swap).
test('SIMULATED in every seat order: Builder noFiles and Reviewer reviewMissing, the build finishes, or stops clearly and the way on works',async t=>{
 for(const team of teams)await t.test(team.join(' / '),async t=>{
  const f=await faultLab({sick:{[team[0]]:'noFiles',[team[2]]:packet=>packet.phase==='reviewer'?'reviewMissing':null},roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60});
  t.after(()=>f.close());
  const r=await f.run();
  await finished(r,f);
  assert.ok(r.calls>0);
 });
});

// H006: Tester and Reviewer in trouble in two DIFFERENT ways (noFiles vs. reviewsOldVersion).
// Promise: "if one able independent team remains, the build finishes" (studio-failover.js tryNext/swap).
test('SIMULATED in every seat order: Tester noFiles and Reviewer reviewsOldVersion, the build finishes, or stops clearly and the way on works',async t=>{
 for(const team of teams)await t.test(team.join(' / '),async t=>{
  const f=await faultLab({sick:{[team[1]]:'noFiles',[team[2]]:packet=>packet.phase==='reviewer'?'reviewsOldVersion':null},roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60});
  t.after(()=>f.close());
  const r=await f.run();
  await finished(r,f);
  assert.ok(r.calls>0);
 });
});

// H007: Builder and Tester in trouble with DIFFERENT connection faults (cutOff vs. stalled).
// Promise: "if one able independent team remains, the build finishes" (studio-failover.js tryNext/swap).
test('SIMULATED in every seat order: Builder cutOff and Tester stalled, the build finishes, or stops clearly and the way on works',async t=>{
 for(const team of teams)await t.test(team.join(' / '),async t=>{
  const f=await faultLab({sick:{[team[0]]:'cutOff',[team[1]]:'stalled'},roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60});
  t.after(()=>f.close());
  const r=await f.run();
  await finished(r,f);
  assert.ok(r.calls>0);
 });
});

// H008: Builder and Reviewer in trouble with DIFFERENT connection faults (serverError vs. rateLimited).
// Promise: "if one able independent team remains, the build finishes" (studio-failover.js tryNext/swap).
test('SIMULATED in every seat order: Builder serverError and Reviewer rateLimited, the build finishes, or stops clearly and the way on works',async t=>{
 for(const team of teams)await t.test(team.join(' / '),async t=>{
  const f=await faultLab({sick:{[team[0]]:'serverError',[team[2]]:'rateLimited'},roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60});
  t.after(()=>f.close());
  const r=await f.run();
  await finished(r,f);
  assert.ok(r.calls>0);
 });
});

// H009: Tester and Reviewer in trouble with DIFFERENT connection faults (usageLimit vs. refused).
// Promise: "if one able independent team remains, the build finishes" (studio-failover.js tryNext/swap).
test('SIMULATED in every seat order: Tester usageLimit and Reviewer refused, the build finishes, or stops clearly and the way on works',async t=>{
 for(const team of teams)await t.test(team.join(' / '),async t=>{
  const f=await faultLab({sick:{[team[1]]:'usageLimit',[team[2]]:'refused'},roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60});
  t.after(()=>f.close());
  const r=await f.run();
  await finished(r,f);
  assert.ok(r.calls>0);
 });
});

// H010: Builder and Tester in trouble that changes over time (garbled then noFiles; noFiles then emptyTests).
// Promise: "if one able independent team remains, the build finishes" (studio-failover.js tryNext/swap).
test('SIMULATED in every seat order: Builder and Tester trouble changes over time, the build finishes, or stops clearly and the way on works',async t=>{
 for(const team of teams)await t.test(team.join(' / '),async t=>{
  const f=await faultLab({sick:{[team[0]]:differently('builder','garbled','noFiles'),[team[1]]:differently('tester','noFiles','emptyTests')},roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60});
  t.after(()=>f.close());
  const r=await f.run();
  await finished(r,f);
  assert.ok(r.calls>0);
 });
});
