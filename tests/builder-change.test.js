// SIMULATION ONLY. Real engine and real takeover rules; scripted AI answers and test results.
import test from 'node:test';
import assert from 'node:assert/strict';
import {faultLab,broken} from './helpers/fault-lab.js';

const windows={skip:process.platform!=='win32'},DS='deepseek',CX='codex-personal',CL='claude-code',NV='nemotron';
const fails=n=>Array.from({length:n},()=>'fail');
async function build(t,{times,backup=true,fallback=true,team=[DS,CX,CL]}){
 const f=await faultLab({script:{tests:fails(times)},roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback,backup,task:'Make one page.',maxCalls:80,waitMs:30000});
 t.after(()=>f.close());const result=await f.run(),studio=f.studio(),state=studio.get(f.chatId()).state;
 return {f,result,state,builders:f.sent.filter(s=>s.phase==='builder').map(s=>s.agent),events:studio.detail(f.chatId()).events};
}
for(const team of [[DS,CX,CL],[CX,CL,DS],[CL,DS,CX]])test('SIMULATED '+team.join(' / ')+': when two repairs do not fix the same problem, another AI builds',windows,async t=>{
 const {result,state,builders,events}=await build(t,{times:3,team});
 assert.deepEqual(broken(result),[]);assert.equal(result.status,'awaiting_owner',result.alert);
 assert.equal(builders[0],team[0]);assert.notEqual(builders.at(-1),team[0],builders.join());
 assert.equal(new Set(builders).size,2,'the Builder changes once');
 assert.ok(!builders.includes(NV),'the free helper is not made the Builder');
 // Nobody checks their own work.
 assert.equal(new Set(Object.values(state.roles)).size,3);assert.ok(!state.authors.includes(state.roles.reviewer));assert.ok(!builders.includes(state.roles.tester));
 assert.ok(events.some(e=>e.kind==='provider_switched'&&/same problem/i.test(e.content.summary)),'the change is explained');
});
test('SIMULATED one failed repair is normal and does not change the Builder',windows,async t=>{
 const {result,builders}=await build(t,{times:1});assert.equal(result.status,'awaiting_owner',result.alert);assert.deepEqual([...new Set(builders)],[DS]);
});
test('SIMULATED a problem nobody can fix still stops, after one change of Builder',windows,async t=>{
 const {result,builders}=await build(t,{times:50});
 assert.deepEqual(broken(result),[]);assert.equal(result.status,'paused');assert.match(result.alert,/STUCK/);assert.equal(new Set(builders).size,2);assert.ok(builders.length<=9,builders.join());
});
test('SIMULATED with no fourth AI free, the same Builder goes on as before',windows,async t=>{
 const {result,builders}=await build(t,{times:3,backup:false});
 assert.deepEqual(broken(result),[]);assert.equal(result.status,'awaiting_owner',result.alert);assert.deepEqual([...new Set(builders)],[DS]);
});
test('SIMULATED with automatic handoffs off, the team the owner chose stays',windows,async t=>{
 const {result,builders}=await build(t,{times:3,fallback:false});
 assert.deepEqual(broken(result),[]);assert.deepEqual([...new Set(builders)],[DS]);
});

// A real library build: the app was right, and the Tester kept getting its own checks wrong.
const councilSays=packet=>({report:JSON.stringify(packet.phase==='council_diagnosis'?{causeKey:'wrong-check',fixKey:'correct-the-check',cause:'The check expects the wrong date.',fix:'Correct the check.',confidence:'high',checkIsWrong:true}:{causeKey:'wrong-check',fixKey:'correct-the-check',supports:packet.diagnoses.map(d=>d.executionId),plan:'Have the Tester correct the date in its own check.',why:'Everyone found the same cause.',checkIsWrong:true}),files:[],review:null});
const theirTest={report:'Simulated Tester',files:[{path:'verification/app.test.mjs',content:"import test from 'node:test';import assert from 'node:assert/strict';\ntest('failure check',()=>{assert.equal(process.version.length>100,false);});\n"}],methodEvidence:{testPlan:'Independent checks',failureCheck:'failure check',securityCheck:'security check'},review:null};
for(const team of [[DS,CX,CL],[CL,DS,CX],[CX,CL,DS]])test('SIMULATED '+team.join(' / ')+': when the Tester keeps getting its own check wrong, another AI tests',windows,async t=>{
 const act=packet=>packet.phase.startsWith('council_')?councilSays(packet):packet.phase==='tester'?theirTest:null;
 const f=await faultLab({sick:Object.fromEntries([DS,CX,CL].map(id=>[id,act])),script:{tests:fails(3)},roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',maxCalls:80,waitMs:30000});
 t.after(()=>f.close());const result=await f.run(),state=f.studio().get(f.chatId()).state,by=seat=>f.sent.filter(s=>s.phase===seat).map(s=>s.agent);
 assert.deepEqual(broken(result),[]);assert.equal(result.status,'awaiting_owner',result.alert+'\n'+f.log.join('\n'));
 assert.deepEqual([...new Set(by('builder'))],[team[0]],'the app was right, so its Builder stays');
 assert.equal(by('tester')[0],team[1]);assert.notEqual(by('tester').at(-1),team[1],by('tester').join());assert.ok(!by('tester').includes(NV));
 assert.equal(new Set(Object.values(state.roles)).size,3);assert.ok(!state.authors.includes(state.roles.reviewer));
});
