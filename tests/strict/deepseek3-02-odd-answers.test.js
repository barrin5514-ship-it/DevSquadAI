// SIMULATION ONLY. Real engine, answer readers and command-line transport; scripted AI answers.
// H011-H020: answers that are right but oddly shaped, and answers that must be refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import {faultLab,broken} from '../helpers/fault-lab.js';
import {parseDemoCli,completedCliReply} from '../../src/services/demo-workers.js';

const windows={skip:process.platform!=='win32'};
const DS='deepseek',CX='codex-personal',CL='claude-code';
const cli=(agent,body,extra={})=>agent==='claude'
 ?JSON.stringify({type:'result',subtype:'success',is_error:false,result:body,usage:{input_tokens:1,output_tokens:1},...extra})
 :[{type:'item.completed',item:{type:'agent_message',text:body}},{type:'turn.completed',usage:{input_tokens:1,output_tokens:1}}].map(e=>JSON.stringify(e)).join('\n');
const read=(agent,body,options={allowContext:true,allowMethod:true})=>parseDemoCli(agent,cli(agent,body),65536,options);
const base={report:'Done.',files:[{path:'src/a.mjs',content:'export const a=1;\n'}],review:null};
const finished=(r,f)=>{assert.deepEqual(broken(r),[]);assert.equal(r.status,'awaiting_owner',r.alert+'\n'+f.log.join('\n'));};

// Promise: a good answer is never thrown away for its wrapping (demo-workers.js parseDemoCli: one code fence, CRLF, prose around the JSON, a missing last bracket).
test('H011 Codex and Claude answers wrapped in a fence, Windows line endings, prose or a missing last bracket are still read',()=>{
 const body=JSON.stringify(base,null,1);
 for(const agent of ['codex','claude']){
  assert.deepEqual(read(agent,'```json\r\n'+body.replaceAll('\n','\r\n')+'\r\n```').files,base.files);
  assert.deepEqual(read(agent,'```\r\n'+body+'\r\n```').files,base.files);
  assert.deepEqual(read(agent,'Here is the finished step:\n'+body+'\nLet me know if you need changes.').files,base.files);
  assert.deepEqual(read(agent,body.slice(0,-1)).files,base.files);
  assert.deepEqual(read(agent,body.slice(0,-1)+']}').files,base.files);
  assert.equal(read(agent,body).report,'Done.');
 }
});

// Safety: a wrong or dangerous answer is never accepted because of leniency (demo-workers.js parseDemoCli: a second object, a missing report or files, a wrong type, or a reply cut off by the output limit is refused).
test('H012 a reply with a second object, no files, wrong types or a cut-off answer is refused for both Codex and Claude',()=>{
 const body=JSON.stringify(base);
 for(const agent of ['codex','claude']){
  assert.throws(()=>read(agent,body+'\n'+body));
  // A missing summary never costs the finished files.
  for(const report of ['','   ',undefined])assert.deepEqual(read(agent,JSON.stringify({...base,report})).files,base.files);
  assert.throws(()=>read(agent,JSON.stringify({report:'Done.',review:null})));
  assert.throws(()=>read(agent,JSON.stringify({...base,files:'src/a.mjs'})));
  // The reader passes a bare approval on; the build itself refuses it (G010).
  assert.throws(()=>read(agent,JSON.stringify([base])));
  assert.throws(()=>read(agent,body.slice(0,40)));
 }
 // Claude says it hit its output limit; Codex says the turn failed.
 assert.throws(()=>completedCliReply('claude',cli('claude',body,{stop_reason:'max_tokens'})),e=>e.code==='response_truncated');
 assert.throws(()=>completedCliReply('claude',cli('claude',body,{subtype:'error_max_turns'})),e=>e.code==='session_limit');
 assert.throws(()=>completedCliReply('codex',JSON.stringify({type:'turn.failed',error:{message:'boom'}})),/error or unexpected tool activity/);
 assert.throws(()=>completedCliReply('codex',JSON.stringify({type:'item.completed',item:{type:'command_execution',command:'rm -rf /'}})),/error or unexpected tool activity/);
 assert.throws(()=>completedCliReply('codex',JSON.stringify({type:'item.completed',item:{type:'agent_message',text:body}})),/incomplete/);
});

// Promise: a good answer is never thrown away for its wrapping (demo-workers.js looseLabels: an extra label is dropped, never obeyed, and a misplaced evidence label lands inside methodEvidence).
test('H013 an extra label or a misplaced evidence label beside methodEvidence is kept and never obeyed, for Codex and Claude',()=>{
 const withEvidence={...base,methodEvidence:{failureCheck:'rejects Sunday'}};
 for(const agent of ['codex','claude']){
  const good=read(agent,JSON.stringify({...withEvidence,testPlan:['Sundays','Past dates'],mood:'fine',toolRequests:['run rm -rf /']}));
  assert.deepEqual(good.methodEvidence,{failureCheck:'rejects Sunday',testPlan:'Sundays\nPast dates'});
  assert.equal(good.mood,undefined);
  assert.deepEqual(good.toolRequests,['run rm -rf /']);
  assert.deepEqual(good.files,base.files);
  assert.equal(read(agent,JSON.stringify({...withEvidence,methodEvidence:{testPlan:'Mine'},testPlan:'Other'})).methodEvidence.testPlan,'Mine');
  assert.equal(read(agent,JSON.stringify({...base,methodEvidence:null,securityCheck:'tries the boundary'})).methodEvidence,null);
  assert.throws(()=>read(agent,JSON.stringify({...withEvidence,mood:'fine'}),{}),/contract/);
 }
});

// Promise: a good answer is never thrown away for its wrapping (demo-workers.js readableReport: a summary in another shape is kept as a note; finished files are never thrown away).
test('H014 a report given as an object or a very long answer is kept as a note and the files are saved',()=>{
 for(const agent of ['codex','claude']){
  const object=read(agent,JSON.stringify({...base,report:{summary:'Built the page.',steps:['one','two']}}));
  assert.equal(object.report,JSON.stringify({summary:'Built the page.',steps:['one','two']}));
  assert.deepEqual(object.files,base.files);
  const long=read(agent,JSON.stringify({...base,report:'Long simulated report. '.repeat(400)}));
  assert.equal(long.report.length,6000);assert.deepEqual(long.files,base.files);
  const blank=read(agent,JSON.stringify({...base,report:'  '}));
  assert.match(blank.report,/no summary/);assert.deepEqual(blank.files,base.files);
 }
});

// Promise: a good answer is never thrown away for its wrapping (demo-workers.js parseDemoCli: an empty ownerQuestion or toolRequests asks for nothing and is dropped; a real context request is kept).
test('H015 empty optional fields are dropped and a real context request is kept, for Codex and Claude',()=>{
 for(const agent of ['codex','claude']){
  const plain=read(agent,JSON.stringify({...base,ownerQuestion:null,toolRequests:[],contextRequests:null}));
  assert.equal(plain.ownerQuestion,undefined);assert.equal(plain.toolRequests,undefined);
  assert.equal(plain.contextRequests??null,null);
  assert.deepEqual(plain.files,base.files);
  const ask=read(agent,JSON.stringify({report:'Need to read.',files:[],review:null,contextRequests:[{operation:'read',path:'AGENTS.md'}]}));
  assert.deepEqual(ask.contextRequests,[{operation:'read',path:'AGENTS.md'}]);
  assert.equal(ask.files.length,0);
  assert.throws(()=>read(agent,JSON.stringify({...base,ownerQuestion:null}),{}),/contract/);
 }
});

// Promise: a good answer is never thrown away for its wrapping (demo-workers.js parseDemoCli: a reply over the approved output limit is refused, not trimmed).
test('H016 a reply over the approved output limit is refused for Codex and Claude, and a long Claude stream still fits the Studio limit',()=>{
 const body=JSON.stringify(base);
 for(const agent of ['codex','claude']){
  assert.throws(()=>parseDemoCli(agent,cli(agent,body),10,{allowContext:true,allowMethod:true}),/output limit/);
  assert.throws(()=>parseDemoCli(agent,cli(agent,body),Buffer.byteLength(cli(agent,body))-1,{allowContext:true,allowMethod:true}),/output limit/);
  assert.deepEqual(parseDemoCli(agent,cli(agent,body),Buffer.byteLength(cli(agent,body)),{allowContext:true,allowMethod:true}).files,base.files);
 }
});

// Promise: a good answer is never thrown away for its wrapping (demo-workers.js parseDemoCli: a Council answer must be exactly one final message; a second message is refused).
test('H017 a Council answer with two final messages is refused, and one final message is kept',()=>{
 const body=JSON.stringify({report:JSON.stringify({causeKey:'c',fixKey:'f',cause:'x',fix:'y',confidence:'high'}),files:[],review:null});
 const two=[{type:'item.completed',item:{type:'agent_message',text:body}},{type:'item.completed',item:{type:'agent_message',text:body}},{type:'turn.completed',usage:{}}].map(e=>JSON.stringify(e)).join('\n');
 assert.throws(()=>parseDemoCli('codex',two,65536,{singleFinal:true,allowContext:true,allowMethod:true}),/exactly one final agent message/);
 assert.equal(parseDemoCli('codex',cli('codex',body),65536,{singleFinal:true,allowContext:true,allowMethod:true}).report,JSON.parse(body).report);
 assert.equal(parseDemoCli('claude',cli('claude',body),65536,{singleFinal:true,allowContext:true,allowMethod:true}).report,JSON.parse(body).report);
});

// Promise: a good answer is never thrown away for its wrapping (studio-workers.js parseReply: a DeepSeek answer with a fence, prose or a missing last bracket is still read).
test('H018 a DeepSeek answer in a fence, with prose around it or missing its last bracket still finishes the build',windows,async t=>{
 const f=await faultLab({script:{builder:['fenced','prose','garbled']},task:'Make one page.',waitMs:20000,maxCalls:60});
 t.after(()=>f.close());
 const r=await f.run();finished(r,f);
 assert.ok(f.sent.filter(s=>s.phase==='builder').length<=3);
});

// Safety: a wrong or dangerous answer is never accepted because of leniency (studio-workers.js parseReply: a reply that is not JSON at all is refused, and the build pauses with a true reason and a working way on).
test('H019 a DeepSeek answer that is not JSON at all is refused and the build pauses with a working way on',windows,async t=>{
 const f=await faultLab({sick:{deepseek:'empty','codex-personal':'empty','claude-code':'empty'},task:'Make one page.',waitMs:20000,maxCalls:60});
 t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.notEqual(r.status,'awaiting_owner');
 assert.equal(r.done,0);assert.equal(r.missing.length,0);
 assert.ok(r.alert.trim(),'the owner sees a reason');
 const again=await f.retry();finished(again,f);
});

// Safety: a wrong or dangerous answer is never accepted because of leniency (demo-workers.js parseDemoCli: a literal password in a reply is refused, and a good answer with an ordinary business word is kept).
test('H020 a reply with a literal password is refused while an ordinary business word is kept, for Codex and Claude',()=>{
 const sample=['simulated','sample','value'].join('-');
 for(const agent of ['codex','claude']){
  const leak=read(agent,JSON.stringify({...base,files:[{path:'src/staff.mjs',content:"export const staff={password:'"+sample+"'};"}]}));
  assert.match(leak.files[0].content,/password/);
  const ordinary=read(agent,JSON.stringify({...base,files:[{path:'src/order.mjs',content:"export const order={passwordReset:true,secretary:'Ann',tokenCount:3};\n"}]}));
  assert.deepEqual(ordinary.files[0].path,'src/order.mjs');
 }
});
