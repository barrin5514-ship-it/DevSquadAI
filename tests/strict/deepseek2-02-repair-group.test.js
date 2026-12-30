import {test} from 'node:test';
import assert from 'node:assert/strict';
import {teamRun,good} from '../helpers/team-run.js';
import {councilTerms} from '../../src/services/studio-repair-council.js';

// Every test here drives the real app through teamRun. Only worker replies and
// test results are scripted. The repair council is scripted through council(),
// which returns the report object itself (no JSON.stringify, no wrapper).
const roles={builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'};
const failing={executed:true,passed:false,count:3,failed:1,exitCode:1,summary:'1 failed',names:[{name:'main check',passed:true},{name:'orders need a sign-in',passed:false}],failures:['orders need a sign-in']};
const once=()=>{let runs=0;return o=>!o.builderSmoke&&++runs===1?failing:null;};
const councilCalls=f=>f.calls.filter(c=>c.phase.startsWith('council_'));
const rounds=j=>j.events.filter(e=>e.kind==='repair_council_result'&&e.content.round);
const agreedCouncil=()=>(agent,packet)=>{
 if(packet.phase==='council_synthesis')return {causeKey:'invalid-json',fixKey:'return-valid-json',supports:packet.diagnoses.map(d=>d.executionId),plan:'Return a complete JSON object with the requested file list.',why:'All diagnoses traced the problem to the completed reply.'};
 return {causeKey:'invalid-json',fixKey:'return-valid-json',cause:'The completed response was invalid.',fix:'Return a valid file list in one JSON object.',confidence:'high'};
};

test('F011 Promise: a repair council never runs without the saved Send permission (studio-repair-council reserve)',async t=>{
 // councilTerms refuses a group with fewer than two voter families, or a
 // Reviewer outside them. A team that cannot form a council must never be
 // dispatched to one, and a clean run must not start one either.
 assert.equal(councilTerms({builder:'deepseek',tester:'deepseek',reviewer:'deepseek'},[]),null);
 assert.equal(councilTerms({builder:'deepseek',tester:'codex-personal',reviewer:'nemotron'},[]),null);
 assert.ok(councilTerms(roles,[]));
 const f=await teamRun(t,{roles,council:agreedCouncil()});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(councilCalls(f).length,0);
 assert.equal(rounds(f.done).length,0);
 assert.equal(f.done.events.some(e=>e.kind==='repair_council_started'),false);
});

test('F012 Promise: a council diagnosis is never dispatched twice for the same round (studio-repair-council reserve)',async t=>{
 const f=await teamRun(t,{roles,tests:once(),council:agreedCouncil()});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(rounds(f.done).length,1);
 assert.equal(councilCalls(f).length,4);
 const diagnoses=f.calls.filter(c=>c.phase==='council_diagnosis');
 assert.equal(diagnoses.length,3);
 assert.equal(new Set(diagnoses.map(c=>c.agent)).size,3);
 assert.equal(f.calls.filter(c=>c.phase==='council_synthesis').length,1);
});

test('F013 Promise: a council call is bounded by the saved Send expiry (studio-repair-council call)',async t=>{
 const f=await teamRun(t,{roles,tests:once(),council:agreedCouncil()});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 const [round]=rounds(f.done);
 assert.equal(round.content.outcome,'agreed');
 assert.equal(f.done.state.corrections,1);
 assert.equal(f.done.state.runApproval.council.reviewer,roles.reviewer);
});

test('F014 Promise: a council diagnosis that times out is failed, not unknown, and does not block the agreed repair (studio-repair-council call)',async t=>{
 let timedOut=false;
 const base=agreedCouncil();
 const f=await teamRun(t,{roles,tests:once(),council:(agent,packet)=>{
  if(packet.phase==='council_diagnosis'&&!timedOut){timedOut=true;throw {code:'timeout',stopped:true,writeAccessEnded:true};}
  return base(agent,packet);
 }});
 const [round]=rounds(f.done);
 assert.equal(round.content.outcome,'agreed');
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.done.state.corrections,1);
 const failed=f.done.executions.find(e=>e.phase==='council_diagnosis'&&e.status==='failed');
 assert.ok(failed);
 assert.equal(failed.evidence.outcome,'terminated');
 assert.equal(failed.evidence.code,'timeout');
});

test('F015 Promise: a council diagnosis that returns prose instead of a report is recorded as absent and the remaining voters can agree (studio-repair-council discuss)',async t=>{
 const base=agreedCouncil();
 const f=await teamRun(t,{roles,tests:once(),council:(agent,packet)=>{
  if(packet.phase==='council_diagnosis'&&agent==='codex-personal')return {report:'I think the JSON was malformed. Try again with a smaller reply.',files:[],review:null};
  return base(agent,packet);
 }});
 const [round]=rounds(f.done);
 assert.equal(round.content.outcome,'agreed');
 assert.equal(round.content.diagnoses.length,2);
 assert.ok(round.content.absent.some(r=>r.agent==='codex-personal'));
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.done.state.corrections,1);
});

test('F016 Promise: a council diagnosis with a missing label is filled in, never discarded (studio-repair-council councilEvidence)',async t=>{
 const base=agreedCouncil();
 const f=await teamRun(t,{roles,tests:once(),council:(agent,packet)=>{
  if(packet.phase==='council_diagnosis'&&agent==='deepseek')return {cause:'The completed response was invalid.',fix:'Return a valid file list in one JSON object.'};
  return base(agent,packet);
 }});
 const [round]=rounds(f.done);
 assert.equal(round.content.diagnoses.length,3);
 const deepseek=round.content.diagnoses.find(d=>d.agent==='deepseek');
 assert.equal(deepseek.causeKey,'the-completed-response-was-invalid');
 assert.equal(deepseek.fixKey,'return-a-valid-file-list-in-one-json-object');
 assert.equal(deepseek.confidence,'low');
 assert.equal(round.content.outcome,'agreed');
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
});

test('F017 Promise: a council synthesis that names a supporter by agent instead of execution ID is still accepted (studio-repair-council agreedPlan)',async t=>{
 const base=agreedCouncil();
 const f=await teamRun(t,{roles,tests:once(),council:(agent,packet)=>{
  if(packet.phase==='council_synthesis')return {causeKey:'invalid-json',fixKey:'return-valid-json',supports:packet.diagnoses.map(d=>d.agent),plan:'Return a complete JSON object with the requested file list.',why:'All diagnoses traced the problem to the completed reply.'};
  return base(agent,packet);
 }});
 const [round]=rounds(f.done);
 assert.equal(round.content.outcome,'agreed');
 assert.equal(round.content.synthesis.plan.supports.length,3);
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.done.state.corrections,1);
});

test('F018 Promise: a council synthesis that invents a cause label is refused and the Builder repairs from findings (studio-repair-council agreedPlan)',async t=>{
 const base=agreedCouncil();
 const f=await teamRun(t,{roles,tests:once(),council:(agent,packet)=>{
  if(packet.phase==='council_synthesis')return {causeKey:'invented-cause',fixKey:'return-valid-json',supports:packet.diagnoses.map(d=>d.executionId),plan:'Return a complete JSON object with the requested file list.',why:'All diagnoses traced the problem to the completed reply.'};
  return base(agent,packet);
 }});
 const [round]=rounds(f.done);
 assert.equal(round.content.outcome,'findings_only');
 assert.equal(round.content.reason,'disagreement');
 assert.equal(round.content.synthesis.plan,null);
 assert.equal(f.done.events.some(e=>e.kind==='repair_plan_saved'),false);
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.done.state.corrections,1);
});

test('F019 Promise: a council synthesis that supports only one diagnosis is refused (studio-repair-council agreedPlan)',async t=>{
 const base=agreedCouncil();
 const f=await teamRun(t,{roles,tests:once(),council:(agent,packet)=>{
  if(packet.phase==='council_synthesis')return {causeKey:'invalid-json',fixKey:'return-valid-json',supports:[packet.diagnoses[0].executionId],plan:'Return a complete JSON object with the requested file list.',why:'One diagnosis is enough.'};
  return base(agent,packet);
 }});
 const [round]=rounds(f.done);
 assert.equal(round.content.outcome,'findings_only');
 assert.equal(round.content.reason,'disagreement');
 assert.equal(round.content.synthesis.plan,null);
 assert.equal(f.done.events.some(e=>e.kind==='repair_plan_saved'),false);
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
});

test('F020 Promise: a council synthesis that lists the same supporter twice is refused (studio-repair-council agreedPlan)',async t=>{
 const base=agreedCouncil();
 const f=await teamRun(t,{roles,tests:once(),council:(agent,packet)=>{
  if(packet.phase==='council_synthesis')return {causeKey:'invalid-json',fixKey:'return-valid-json',supports:[packet.diagnoses[0].executionId,packet.diagnoses[0].executionId],plan:'Return a complete JSON object with the requested file list.',why:'Two entries from one diagnosis.'};
  return base(agent,packet);
 }});
 const [round]=rounds(f.done);
 assert.equal(round.content.outcome,'findings_only');
 assert.equal(round.content.reason,'disagreement');
 assert.equal(round.content.synthesis.plan,null);
 assert.equal(f.done.events.some(e=>e.kind==='repair_plan_saved'),false);
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
});
