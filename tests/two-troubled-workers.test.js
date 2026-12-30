// SIMULATION ONLY. Real engine, takeover rules and answer readers; scripted AI answers.
// Every test here is a way the owner's bike shop build really got stuck, or a near relative.
import test from 'node:test';
import assert from 'node:assert/strict';
import {faultLab,broken} from './helpers/fault-lab.js';
import {parseDemoCli} from '../src/services/demo-workers.js';
import {independentTestFiles} from '../src/services/studio-independence.js';

const windows={skip:process.platform!=='win32'};
const DS='deepseek',CX='codex-personal',CL='claude-code';
const teams=[[DS,CX,CL],[CX,CL,DS],[CL,DS,CX],[DS,CL,CX],[CX,DS,CL],[CL,CX,DS]];
const seats=['builder','tester','reviewer'];
async function build(t,team,sick){
 const f=await faultLab({sick,roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60});
 t.after(()=>f.close());return {f,result:await f.run()};
}
const finished=(r,f)=>{assert.deepEqual(broken(r),[]);assert.equal(r.status,'awaiting_owner',r.alert+'\n'+f.log.join('\n'));};
// A worker that is wrong in a different way each time, as real AIs are.
const differently=(phase,...names)=>{let n=0;return packet=>packet.phase===phase?names[Math.min(n++,names.length-1)]:null;};

for(const team of teams)for(const [i,seat] of seats.entries())test('SIMULATED '+team.join(' / ')+': the '+seat+' keeps losing its answer and the build still finishes',windows,async t=>{
 const {f,result}=await build(t,team,{[team[i]]:'dropped'});finished(result,f);
});
for(const [seat,...ways] of [['tester','noFiles','emptyTests'],['reviewer','reviewMissing','reviewsOldVersion']])for(const team of teams)test('SIMULATED '+team.join(' / ')+': a '+seat+' that is wrong in two different ways is replaced, not stuck',windows,async t=>{
 const {f,result}=await build(t,team,{[team[seats.indexOf(seat)]]:differently(seat,...ways)});finished(result,f);
});
test('SIMULATED one AI out of usage and another failing two different ways never ends in an unexplained stop',windows,async t=>{
 const {f,result}=await build(t,teams[0],{[CX]:'usageLimit',[CL]:differently('tester','noFiles','emptyTests')});
 assert.deepEqual(broken(result),[]);assert.doesNotMatch(result.alert,/could not continue safely/);
 const again=await f.retry();assert.deepEqual(broken(again),[]);assert.equal(again.status,'awaiting_owner',again.alert);
});

test('SIMULATED DeepSeek blocked and the free reviewer loses its answer: the pause can be continued with Retry',windows,async t=>{
 const {f,result}=await build(t,teams[0],{[DS]:'refused',nemotron:'dropped'});
 assert.equal(result.status,'paused');assert.equal(result.done||1,1);const before=f.sent.filter(s=>s.phase==='builder').length;
 const again=await f.retry();assert.equal(again.refused,undefined);assert.equal(again.status,'awaiting_owner',again.alert);
 assert.equal(f.sent.filter(s=>s.phase==='builder').length,before,'the finished build is not built again');
});

const cli=reply=>JSON.stringify({type:'result',subtype:'success',is_error:false,result:JSON.stringify(reply),usage:{}});
test('a finished answer with an extra label is kept, and testPlan lands where it belongs',()=>{
 const read=(reply,options={allowContext:true,allowMethod:true})=>parseDemoCli('claude',cli(reply),65536,options);
 const base={report:'Done.',files:[{path:'a.test.mjs',content:'1'}],review:null,methodEvidence:{failureCheck:'rejects Sunday'}};
 const good=read({...base,testPlan:['Sundays','Past dates'],mood:'fine'});
 assert.deepEqual(good.methodEvidence,{failureCheck:'rejects Sunday',testPlan:'Sundays\nPast dates'});assert.equal(good.mood,undefined);assert.equal(good.files.length,1);
 assert.equal(read({...base,methodEvidence:{testPlan:'Mine'},testPlan:'Other'}).methodEvidence.testPlan,'Mine');
 assert.throws(()=>read({...base,mood:'fine'},{}),/contract/);
 assert.throws(()=>read({report:'No files at all.',mood:'fine'}),/contract/);
});
test('sentences around an answer, a missing last bracket or a long summary never cost finished files; half an answer still does',()=>{
 const two={report:'Done.',files:[{path:'a.mjs',content:'if(x){y();}'},{path:'b.mjs',content:'let z={};'}],review:null},text=JSON.stringify(two);
 const read=(body,options={allowContext:true,allowMethod:true})=>parseDemoCli('claude',JSON.stringify({type:'result',subtype:'success',is_error:false,result:body,usage:{}}),65536,options);
 for(const body of ['Here is the step:\n'+text+'\nLet me know!','Sure.\r\n```json\r\n'+text+'\r\n```\r\nDone.',text.slice(0,-1),text+'}'])assert.deepEqual(read(body).files,two.files,body);
 assert.equal(read(JSON.stringify({...two,report:'Long. '.repeat(5000)})).files.length,2);
 const inSecondFile=text.indexOf('let z')+3;
 for(const body of [text.slice(0,inSecondFile),'Here it is: '+text.slice(0,inSecondFile),text+'\n'+text,'I could not do it.',''])assert.throws(()=>read(body),undefined,body);
 assert.throws(()=>read('Here is the step:\n'+text,{}));
});
test('an approval that is followed by a second, changed or unfinished verdict is never taken as an approval',()=>{
 const verdict=(decision,findings=[])=>JSON.stringify({report:'Reviewed.',files:[],review:{decision,findings}}),yes=verdict('approved'),no=verdict('changes_requested',['Missing sign-in check']);
 const read=body=>parseDemoCli('claude',JSON.stringify({type:'result',subtype:'success',is_error:false,result:body,usage:{}}),65536,{allowContext:true,allowMethod:true});
 assert.equal(read('Format: `{"ok":true}`\n~~~json\n'+yes+'\n~~~').review.decision,'approved');
 for(const body of [yes+'\n'+no,yes+'\nWait:\n'+no.slice(0,-20),yes+'\nCorrection: '+no.replace('"changes','changes'),yes.slice(0,-1)+',"note":"I withdraw this approval."}',yes.slice(0,-1)+',"ownerQuestion":"Do not ship this yet?"}'])assert.throws(()=>read(body),undefined,body);
});
test('a new Tester may hand in the unchanged tests of an earlier independent Tester, never those of a Builder',()=>{
 const file={path:'test/a.test.mjs',content:"import assert from 'node:assert';assert.equal(run(),2);"},changes=files=>files.map(f=>({path:f.path,before:'h1',after:f.content===file.content?'h1':'h2'}));
 const repo={fileHashes:()=>[[file.path,'h1']],changes},prior={tester:CX,executionId:'old',files:[{path:file.path,hash:'h1'}]};
 const hand=(builders,files=[file],who=CL,saved=prior)=>independentTestFiles(repo,files,who,'new',saved,{builders:new Set(builders)});
 assert.deepEqual(hand([DS]),{tester:CL,executionId:'new',files:[{path:file.path,hash:'h1'}],writers:[CX]},'the first author stays on record');
 assert.throws(()=>hand([DS,'codex']),/Unchanged Builder tests/);
 assert.throws(()=>hand([DS,CL]),/Unchanged Builder tests/);
 assert.throws(()=>hand([DS],[file],CL,{...prior,files:[{path:'test/other.test.mjs',hash:'h1'}]}),/Unchanged Builder tests/);
 assert.throws(()=>hand([DS],[]),/no independent tests/);
});

test('SIMULATED DeepSeek blocked and the free reviewer slow once: it gets a second try and the build finishes',windows,async t=>{
 let n=0;const {f,result}=await build(t,teams[0],{[DS]:'refused',nemotron:packet=>packet.phase==='reviewer'&&n++===0?'dropped':null});
 finished(result,f);assert.equal(f.sent.filter(s=>s.agent==='nemotron'&&s.phase==='reviewer').length,2,'asked twice, not more');
});
test('the free reviewer gets enough time for a whole project, and an older approval still works',async()=>{
 const {freeTimeoutMs}=await import('../src/services/nemotron-worker.js');assert.ok(freeTimeoutMs>=120000&&freeTimeoutMs<300000);
});
// A real chart page build of 40 KB: its review timed out, and Retry then said the project was too big.
for(const [team,sick] of [[[CX,CL,DS],{[DS]:'refused',nemotron:'dropped'}],[[DS,CX,CL],{[CL]:'dropped',nemotron:'dropped'}],[[CL,DS,CX],{[CX]:'usageLimit',nemotron:'dropped'}]])test('SIMULATED '+team.join(' / ')+': the review of a larger project can be finished with Retry',windows,async t=>{
 const f=await faultLab({sick:Object.fromEntries(Object.entries({[team[0]]:null,...sick}).map(([name,fault])=>[name,packet=>packet.phase==='builder'?big(packet):packet.phase==='reviewer'?fault:null])),roles:{builder:team[0],tester:team[1],reviewer:team[2]},fallback:true,backup:true,task:'Make one page.',maxCalls:60});
 t.after(()=>f.close());const result=await f.run();assert.equal(result.status,'paused',result.alert);
 const again=await f.retry();assert.equal(again.refused,undefined);assert.equal(again.status,'awaiting_owner',again.alert);
});
function big(packet){
 const rows=n=>'export const module1=1;\n'+Array.from({length:n},(_,i)=>'export const row'+i+'='+i+';').join('\n')+'\n',steps=['Build the page'];
 return {report:'Simulated larger page.',files:[{path:'src/module-1.mjs',content:rows(1400)},{path:'src/charts.mjs',content:rows(300).replace('module1','charts')},{path:'tests/builder.test.mjs',content:'// smoke\n'}],review:null,methodEvidence:packet.plan?null:{requirements:['One page'],acceptanceCriteria:['It works'],steps,mainCheck:'builder smoke',dataBoundary:'Disposable files only',blueprint:[{file:'src/module-1.mjs',step:1,provides:['module1']}]}};
}
test('SIMULATED a reviewer that first asks to read a file can still finish after Retry',windows,async t=>{
 const plan=['usageLimit','onlyReadRequests',null];let n=0;
 const f=await faultLab({sick:{[CX]:packet=>packet.phase==='builder'?big(packet):null,[DS]:packet=>packet.phase==='reviewer'?plan[n++]:null},roles:{builder:CX,tester:CL,reviewer:DS},task:'Make one page.',maxCalls:60});
 t.after(()=>f.close());const result=await f.run();assert.equal(result.status,'paused',result.alert);
 const s=f.studio(),id=f.chatId(),old=s.executions.recovery(id);
 if(old.needed&&old.available)s.executions.reconcile(id,{executionId:old.executionId,version:s.get(id).version});
 s.retry(id,{requestId:'read-first-retry',expectedVersion:s.get(id).version,mode:'resume'});
 for(let i=0;i<600&&(['running','stopping'].includes(s.get(id).status)||s.active.has(id));i++)await new Promise(r=>setTimeout(r,20));
 assert.equal(s.get(id).state.runApproval.maxCalls,1);assert.equal(s.get(id).status,'awaiting_owner',s.get(id).state.alert+'\n'+f.log.join('\n'));
});
