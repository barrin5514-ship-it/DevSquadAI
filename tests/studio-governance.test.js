// SIMULATED workers only: what Dev Squad does when an AI breaks a rule.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {faultLab,broken} from './helpers/fault-lab.js';

const windows={skip:process.platform!=='win32'};
async function check(options,verify){
 const lab=await faultLab(options);
 try{const first=await lab.run();assert.deepEqual(broken(first),[]);assert.ok(!options.fault||first.fired,'the fault never fired');await verify(first,lab,lab.studio().detail(lab.chatId()));}
 finally{await lab.close();}
}
const finished=first=>assert.equal(first.status,'awaiting_owner',first.alert);

test('all three AIs receive the same blueprint and the rulebook',windows,async()=>{
 await check({},(first,lab)=>{
  finished(first);assert.equal(first.calls,6);
  const later=lab.sent.filter(s=>s.phase!=='builder'||s.step>1);
  for(const sent of later)assert.ok(sent.blueprint?.files.some(f=>f.file==='src/module-4.mjs'&&f.provides.includes('module4')),sent.phase);
  for(const sent of lab.sent)assert.ok(sent.rules?.everyone.length&&sent.rules.yours.length,sent.phase);
 });
});
for(const fault of ['wrongName','brokenPromise'])test('a step that does not fit the blueprint goes straight back to the Builder: '+fault,windows,async()=>{
 await check({fault,at:'builder',step:2},(first,lab,detail)=>{
  finished(first);assert.equal(first.calls,7,'one extra Builder call and no council');
  const order=lab.sent.map(s=>s.phase+(s.step||''));
  assert.deepEqual(order,['builder','builder2','builder','builder3','builder4','tester','reviewer']);
  assert.ok(lab.sent[2].problems.some(p=>/module/.test(p)));
  assert.deepEqual(lab.sent[3].problems||[],[],'solved problems are not sent again');
  assert.ok(detail.events.some(e=>e.kind==='blueprint_mismatch'));
 });
});
test('a mismatch that is never fixed pauses as stuck and keeps the saved steps',windows,async()=>{
 await check({fault:'wrongName',at:'builder',step:2,times:Infinity},async(first,lab)=>{
  assert.equal(first.status,'paused');assert.match(first.alert,/STUCK/);assert.ok(first.done>=2);
  const after=await lab.retry();assert.deepEqual(broken(after),[]);finished(after);
 });
});
test('the Tester is not started until the Builder names what must be protected',windows,async()=>{
 await check({fault:'noBoundary',at:'builder',step:1},(first,lab,detail)=>{
  finished(first);
  const phases=lab.sent.map(s=>s.phase);assert.equal(phases.filter(p=>p==='tester').length,1);assert.equal(phases.filter(p=>p==='reviewer').length,1);
  assert.ok(detail.events.some(e=>e.kind==='handoff_checklist'&&!e.content.ready));
  assert.ok(detail.events.some(e=>e.kind==='handoff_checklist'&&e.content.ready&&e.content.to==='tester'));
 });
});
test('a Tester that skips a required check is asked again before the Reviewer is used',windows,async()=>{
 await check({fault:'noEvidence',at:'tester'},(first,lab)=>{
  finished(first);assert.deepEqual(lab.sent.slice(-3).map(s=>s.phase),['tester','tester','reviewer']);
 });
});
test('a Reviewer that rejects without a reason is asked twice at most for the exact problem',windows,async()=>{
 await check({fault:'rejectWithoutReason',at:'reviewer'},(first,lab)=>{
  finished(first);assert.deepEqual(lab.sent.slice(-2).map(s=>s.phase),['reviewer','reviewer']);
 });
 await check({fault:'rejectWithoutReason',at:'reviewer',times:Infinity},(first,lab)=>{
  assert.equal(first.status,'paused');assert.match(first.alert,/specific finding/);assert.equal(lab.sent.filter(s=>s.phase==='reviewer').length,3);
 });
});
