// SIMULATED workers only. A representative part of scripts/fault-scoreboard.js,
// which covers every fault in every place and takes several minutes.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {faultLab,broken,replyFaults} from './helpers/fault-lab.js';

const windows={skip:process.platform!=='win32'};
async function check(t,options,verify){
 const lab=await faultLab(options);
 try{const first=await lab.run();assert.deepEqual(broken(first),[]);assert.ok(!options.fault||first.fired,'the fault never fired');await verify(first,lab);}
 finally{await lab.close();}
}
const finishes=first=>assert.equal(first.status,'awaiting_owner',first.alert);

test('a well-behaved simulated team finishes a four-step build without repairs',windows,async t=>{
 await check(t,{},first=>{finishes(first);assert.equal(first.calls,6);assert.equal(first.done,4);});
});
for(const fault of Object.keys(replyFaults))test('one bad Builder reply in the middle of a build is recovered: '+fault,windows,async t=>{
 await check(t,{fault,at:'builder',step:3},finishes);
});
for(const at of ['tester','reviewer'])test('one garbled '+at+' reply is recovered',windows,async t=>{
 await check(t,{fault:'garbled',at},finishes);
});
test('harmless formatting does not start a repair round',windows,async t=>{
 for(const options of [{fault:'fenced',at:'builder',step:3},{fault:'nullFields',at:'reviewer'}])await check(t,options,first=>{finishes(first);assert.equal(first.repairs,0);assert.equal(first.calls,6);});
});
test('a Builder that is always wrong pauses as stuck, keeps its saved steps and continues after Retry',windows,async t=>{
 await check(t,{fault:'garbled',at:'builder',step:3,times:Infinity},async(first,lab)=>{
  assert.equal(first.status,'paused');assert.match(first.alert,/STUCK/);assert.equal(first.done,2);assert.ok(first.calls<25);
  const after=await lab.retry();assert.deepEqual(broken(after),[]);finishes(after);
 });
});
for(const [name,options] of [['a lost connection',{fault:'dropped',at:'builder',step:3}],['a power cut in a Builder step',{fault:'crash',at:'builder',step:3}]])test(name+' pauses with saved steps kept and can be continued',windows,async t=>{
 await check(t,options,async(first,lab)=>{
  assert.equal(first.status,'paused');assert.ok(first.done>=2);
  const after=await lab.recover();assert.deepEqual(broken(after),[]);finishes(after);assert.equal(after.done,4);
 });
});
// Known limit, kept on purpose: nobody saw the old Tester close, so its folder
// lock is never forced open. The saved steps must still be there.
test('a power cut while testing keeps the folder lock and every saved step',windows,async t=>{
 await check(t,{fault:'crash',at:'tester'},async(first,lab)=>{
  assert.equal(first.status,'paused');assert.equal(first.done,4);assert.equal(first.locked,true);
  const after=await lab.recover();assert.match(after.refused,/Lock retained/);assert.equal(after.locked,true);assert.deepEqual(after.missing,[]);
 });
});
