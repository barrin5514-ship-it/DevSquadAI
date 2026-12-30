import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';
import {StudioProjectContext} from '../src/services/studio-project-context.js';

const target='src/z-rule.mjs', rule='export const multiplier = 37;'+' // detail'.repeat(700);

function fixture(t,worker){
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-project-context-'));
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(folder,'db.sqlite'),WORKSPACE_DIR:path.join(folder,'projects'),BACKUP_DIR:path.join(folder,'backups')}),{
  fetchImpl:async()=>{throw Error('Provider network forbidden in this fixture');},
  messengerAutoPoll:false,studioOptions:{workers:worker,schedule:()=>{}}
 });
 t.after(async()=>{await runtime.team.studio.close();runtime.team.messenger.close();runtime.team.preview.close();runtime.team.fileActions.close();runtime.db.close();fs.rmSync(folder,{recursive:true,force:true});});
 const studio=runtime.team.studio,project=studio.project({name:'Disposable project context'});
 const repo=studio.root(project.id);
 for(let i=0;i<6;i++)fs.writeFileSync(repo.resolve('a-guide-'+i+'.txt'),'Documentation. '.repeat(320));
 fs.mkdirSync(repo.resolve('src'));
 for(let i=0;i<26;i++)fs.writeFileSync(repo.resolve('src/a-part-'+i+'.mjs'),'// filler code '.repeat(320));
 fs.writeFileSync(repo.resolve(target),rule);
 return {studio,project,repo,folder,runtime};
}

test('normal Send lets all three roles search and read the same project beyond the old snapshot',async t=>{
 const rounds=[],seen=new Map();
 const workers={async call(agent,packet){
  const n=(seen.get(packet.phase)||0)+1;seen.set(packet.phase,n);rounds.push([agent,packet.phase,n]);
  assert.ok(!packet.files.some(f=>f.path===target));
  if(n===1){
   assert.equal(packet.projectContext.paths.includes(target),true);
   return {report:'Looking for the multiplier definition.',files:[],review:null,contextRequests:[{operation:'search',query:'multiplier'}]};
  }
  if(n===2){
   assert.ok(packet.contextResults.flat().some(item=>item.matches?.some(match=>match.path===target)));
   return {report:'Read the definition.',files:[],review:null,contextRequests:[{operation:'read',path:target}]};
  }
  assert.ok(packet.contextResults.flat().some(item=>item.content===rule));
  if(packet.phase==='builder')return {report:'Builder used the saved multiplier.',methodEvidence:{mainCheck:'saved multiplier',dataBoundary:'Disposable fixture files only.'},files:[{path:'app.mjs',content:'import {multiplier} from "./src/z-rule.mjs"; export const value=multiplier*2;'},{path:'builder.test.mjs',content:'// simulated smoke source'}]};
  assert.ok(packet.projectContext.paths.includes('app.mjs'));
  if(packet.phase==='tester')return {report:'Independent test uses the same source.',methodEvidence:{testPlan:'Check the requested multiplier independently.',failureCheck:'saved multiplier'},files:[{path:'app.test.mjs',content:'import {test} from "node:test"; import assert from "node:assert/strict"; import {value} from "./app.mjs"; test("saved multiplier",()=>assert.equal(value,74));'}]};
  assert.equal(packet.testResults.passed,true);
  assert.ok(packet.projectContext.paths.includes('app.test.mjs'));
  return {report:'Reviewed actual files and test evidence.',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Evidence reviewed.',findings:[]}};
 },async tests(){return {executed:true,passed:true,exitCode:0,count:1,failed:0,summary:'Simulated runner evidence',names:[{name:'saved multiplier',passed:true}]};}};
 const {studio,project,repo}=fixture(t,workers);
 const old=repo.snapshot(24000);
 assert.equal(old.truncated,true);
 assert.ok(!old.files.some(file=>file.path===target));
 const chat=studio.create(project.id,'Use the multiplier defined in project source.');
 const proposal=studio.runScope.sendProposal(chat.id);
 assert.deepEqual(proposal.issues,[]);
 const job=studio.start(project.id,{chatId:chat.id,requestId:'large-context',proposalHash:proposal.hash,expectedVersion:proposal.version},{requireTeamProposal:true});
 await studio.drive(job.id,studio.active.get(job.id));
 const done=studio.detail(job.id);
 assert.equal(done.status,'awaiting_owner',JSON.stringify(done.state.failure));
 assert.deepEqual([...seen],[['builder',3],['tester',3],['reviewer',3]]);
 assert.equal(rounds.length,9);
 assert.equal(done.events.filter(e=>e.kind==='project_context_read').length,6);
 assert.equal(done.executions.filter(e=>e.status==='context_requested').length,6);
 assert.equal(studio.accept(job.id).status,'accepted');
});

test('scoped reads refuse late Windows junctions, hard links, private paths and credential text',t=>{
 const {studio,repo,folder}=fixture(t,{});
 const sibling=path.join(folder,'decoy');
 fs.mkdirSync(sibling);
 const decoy=path.join(sibling,'outside.txt');
 fs.writeFileSync(decoy,'outside fixture text');
 fs.mkdirSync(repo.resolve('directory'));
 fs.writeFileSync(repo.resolve('directory/outside.txt'),'expected inside text');
 fs.writeFileSync(repo.resolve('linked.txt'),'expected inside text');
 fs.writeFileSync(repo.resolve('example.txt'),'api_key = "PLACEHOLDER_TEST_ONLY_123456"');
 const broker=new StudioProjectContext(studio,repo,repo.fileHashes());
 fs.unlinkSync(repo.resolve('directory/outside.txt'));
 fs.rmdirSync(repo.resolve('directory'));
 fs.symlinkSync(sibling,path.join(repo.root,'directory'),process.platform==='win32'?'junction':'dir');
 fs.unlinkSync(repo.resolve('linked.txt'));
 fs.linkSync(decoy,path.join(repo.root,'linked.txt'));
 const output=broker.respond([{operation:'read',path:'directory/outside.txt'},{operation:'read',path:'linked.txt'},{operation:'read',path:'example.txt'}]);
 assert.ok(output.every(item=>typeof item.error==='string'&&!item.content));
 assert.deepEqual(broker.respond([{operation:'search',query:'outside fixture text'}])[0].matches,[]);
 assert.ok(broker.respond([{operation:'read',path:'../decoy/outside.txt'}])[0].error);
 assert.equal(broker.respond([{operation:'read',path:target}])[0].content,rule);
});

test('a read request after the last allowed turn pauses the current role without another provider call or patch',async t=>{
 let calls=0;
 const {studio,project}=fixture(t,{async call(){calls++;return {report:'Still need this file.',files:[],review:null,contextRequests:[{operation:'read',path:'absent.mjs'}]};}});
 const chat=studio.create(project.id,'Read a missing project file.');
 const proposal=studio.runScope.sendProposal(chat.id);
 const job=studio.start(project.id,{chatId:chat.id,requestId:'context-limit',proposalHash:proposal.hash,expectedVersion:proposal.version});
 await studio.drive(job.id,studio.active.get(job.id));
 const done=studio.detail(job.id);
 assert.equal(calls,4);
 assert.equal(done.status,'paused');
 assert.equal(done.state.failure.code,'project_context_limit');
 assert.equal(done.revisions.length,0);
 assert.equal(done.events.filter(e=>e.kind==='project_context_read').every(e=>e.content.blocked===1),true);
});

test('a Builder cannot replace the npm script that the owner authorized for the run',async t=>{
 let tests=0;
 const {studio,project,repo}=fixture(t,{
  async call(_agent,packet){
   assert.equal(packet.phase,'builder');
   return {report:'Changed the test script.',files:[{path:'package.json',content:JSON.stringify({scripts:{test:'echo fake pass'}})}]};
  },
  async tests(){tests++;throw Error('The changed script must never run');}
 });
 fs.writeFileSync(repo.resolve('package.json'),JSON.stringify({scripts:{test:'node --test'}}));
 const summary=studio.projectsManager.summary(project);
 studio.projectsManager.edit(project.id,{name:project.name,description:'',version:summary.settingsVersion,testCommand:'npm test'});
 const chat=studio.create(project.id,'Run the saved test suite.');
 const proposal=studio.runScope.sendProposal(chat.id);
 const job=studio.start(project.id,{chatId:chat.id,requestId:'approved-suite',proposalHash:proposal.hash,expectedVersion:proposal.version});
 await studio.drive(job.id,studio.active.get(job.id));
 const done=studio.detail(job.id);
 assert.equal(done.status,'paused');
 assert.match(done.state.failure.message,/test script changed/);
 assert.equal(tests,0);
 assert.equal(done.executions.filter(execution=>execution.phase==='tester').length,0);
});

test('every saved build step gets its own file reads',async t=>{
 const steps=['One','Two','Three','Four'];let reads=0;
 const {studio,project}=fixture(t,{async call(agent,packet){
  if(packet.phase==='builder'){
   if((packet.contextResults||[]).length<2){reads++;return {report:'Reading.',files:[],review:null,contextRequests:[{operation:'read',path:target}]};}
   const n=studio.get(packet.chatId).state.plan?.current??0;
   return {report:'Step '+n,files:[{path:'src/step-'+n+'.mjs',content:'export const n='+n+';'},{path:'builder.test.mjs',content:'// smoke '+n}],methodEvidence:{requirements:['Four modules'],acceptanceCriteria:['All modules work'],steps,mainCheck:'main',dataBoundary:'Disposable files only.'}};
  }
  if(packet.phase==='tester')return {report:'Tests.',methodEvidence:{testPlan:'Independent checks.',failureCheck:'main'},files:[{path:'app.test.mjs',content:'// independent'}]};
  return {report:'Reviewed.',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Reviewed.',findings:[]}};
 },async tests(){return {executed:true,passed:true,exitCode:0,count:1,failed:0,summary:'Simulated runner evidence',names:[{name:'main',passed:true}]};}});
 const chat=studio.create(project.id,'Build a full-stack shop app with four modules.'),proposal=studio.runScope.sendProposal(chat.id);
 const job=studio.start(project.id,{chatId:chat.id,requestId:'step-reads',proposalHash:proposal.hash,expectedVersion:proposal.version},{requireTeamProposal:true});
 await studio.drive(job.id,studio.active.get(job.id));
 const done=studio.detail(job.id);
 assert.equal(done.status,'awaiting_owner',JSON.stringify(done.state.failure));
 assert.equal(done.state.plan.items.length,4);assert.equal(reads,8);
 assert.equal(done.executions.filter(e=>e.phase==='builder'&&e.status==='failed').length,0);
});

const method={requirements:['Four modules'],acceptanceCriteria:['All modules work'],steps:['Data','Server','Pages','Checks'],mainCheck:'main',dataBoundary:'Disposable files only.'};
const passing={executed:true,passed:true,exitCode:0,count:1,failed:0,summary:'Simulated runner evidence',names:[{name:'main',passed:true}]};
const reviewed=packet=>({report:'Reviewed.',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Reviewed.',findings:[]}});
const tested=()=>({report:'Tests.',methodEvidence:{testPlan:'Independent checks.',failureCheck:'main'},files:[{path:'app.test.mjs',content:'// independent'}]});
async function build(f,requestId){
 const chat=f.studio.create(f.project.id,'Build a full-stack shop app with four modules.'),proposal=f.studio.runScope.sendProposal(chat.id);
 const job=f.studio.start(f.project.id,{chatId:chat.id,requestId,proposalHash:proposal.hash,expectedVersion:proposal.version},{requireTeamProposal:true});
 await f.studio.drive(job.id,f.studio.active.get(job.id));
 return f.studio.detail(job.id);
}

test('each Builder step sees the complete files saved by the earlier steps',async t=>{
 // Sizes match the live bike shop build, where step 3 saw only 3 of 10 files.
 const saved={'public/app.js':1962,'public/index.html':3906,'public/styles.css':3906,'src/auth.js':1641,'src/db.js':2491,'src/server.js':9155},seen=[];
 const f=fixture(t,{async call(agent,packet){
  if(packet.phase==='tester')return tested();
  if(packet.phase==='reviewer')return reviewed(packet);
  const n=f.studio.get(packet.chatId).state.plan?.current??0;seen.push(packet.files.map(file=>file.path));
  const files=n===0?Object.entries(saved).map(([path,size])=>({path,content:'// '+path+' '+'x'.repeat(size)})):[{path:'src/step-'+n+'.mjs',content:'export const n='+n+';'}];
  return {report:'Step '+n,files:[...files,{path:'builder.test.mjs',content:'// smoke '+n}],methodEvidence:method};
 },async tests(){return structuredClone(passing);}});
 for(const name of f.repo.list().filter(name=>/a-guide|a-part/.test(name)))fs.unlinkSync(f.repo.resolve(name));
 const done=await build(f,'sees-earlier-files');
 assert.equal(done.status,'awaiting_owner',JSON.stringify(done.state.failure));
 assert.equal(seen.length,4);
 for(const paths of seen.slice(1))for(const name of Object.keys(saved))assert.ok(paths.includes(name),name+' was hidden from a later step');
});

test('files too large for the excerpt are still described by their exports and routes',t=>{
 const {studio,repo}=fixture(t,{});
 fs.writeFileSync(repo.resolve('src/z-big.mjs'),"export function saveOrder(){}\nexport { openStore };\nif(path==='/api/orders')x();\n"+'// pad\n'.repeat(9000));
 const first=new StudioProjectContext(studio,repo,repo.fileHashes()).initial(2);
 assert.ok(!first.files.some(file=>file.path==='src/z-big.mjs'));
 const entry=first.projectContext.outline.find(item=>item.path==='src/z-big.mjs');
 assert.deepEqual(entry.exports,['saveOrder','openStore']);assert.deepEqual(entry.routes,['/api/orders']);
});

test('a Tester may include its plan while asking to read files',async t=>{
 let asked=false;
 const f=fixture(t,{async call(agent,packet){
  if(packet.phase==='builder')return {report:'Built.',files:[{path:'app.mjs',content:'export const n='+(f.studio.get(packet.chatId).state.plan?.current??0)},{path:'builder.test.mjs',content:'// smoke'}],methodEvidence:method};
  if(packet.phase==='reviewer')return reviewed(packet);
  if(!asked){asked=true;return {report:'BLOCKED pending files.',files:[],review:null,methodEvidence:{testPlan:['Check the page.']},contextRequests:[{operation:'read',path:target}]};}
  assert.ok(packet.contextResults.flat().some(item=>item.content===rule));
  return tested();
 },async tests(){return structuredClone(passing);}});
 const done=await build(f,'plan-with-read');
 assert.equal(done.status,'awaiting_owner',JSON.stringify(done.state.failure));
});

test('a finished multi-step build that cannot start goes back to the Builder before the Tester',async t=>{
 const phases=[],problems=[];let checks=0;
 const f=fixture(t,{async call(agent,packet){
  phases.push(packet.phase);
  if(packet.phase==='tester')return tested();
  if(packet.phase==='reviewer')return reviewed(packet);
  problems.push(packet.problems||[]);
  // Only the first step names the main check, as in the live build.
  return {report:'Built.',files:[{path:'app.mjs',content:'export const n='+phases.length},{path:'builder.test.mjs',content:'// smoke'}],methodEvidence:phases.length===1?method:null};
 },async tests(_root,_signal,_event,options){
  if(options.builderSmoke&&++checks===1)return {executed:true,passed:false,exitCode:1,count:1,failed:0,summary:'The app did not start.',failures:['The app did not start: missing export createRepairRequest'],names:[{name:'main',passed:true}]};
  return structuredClone(passing);
 }});
 const done=await build(f,'start-check');
 assert.deepEqual(phases,['builder','builder','builder','builder','builder','tester','reviewer']);
 assert.ok(problems.at(-1).some(text=>text.includes('createRepairRequest')));
 assert.equal(checks,2);assert.equal(done.status,'awaiting_owner',JSON.stringify(done.state.failure));
 assert.equal(done.state.builderVerification.passed,true);
});

test('the first Builder reply is asked for one step only, and later steps are not asked to plan again',async t=>{
 const asked=[];
 const f=fixture(t,{async call(agent,packet){
  if(packet.phase==='tester')return tested();
  if(packet.phase==='reviewer')return reviewed(packet);
  asked.push(packet.methodInstructions);
  return {report:'Built.',files:[{path:'app.mjs',content:'export const n='+asked.length},{path:'builder.test.mjs',content:'// smoke'}],methodEvidence:asked.length===1?method:null};
 },async tests(){return structuredClone(passing);}});
 const done=await build(f,'one-step-first');
 assert.equal(done.status,'awaiting_owner',JSON.stringify(done.state.failure));
 assert.equal(asked.length,4);
 assert.match(asked[0],/only the first step/i);assert.doesNotMatch(asked[0],/implement it now/i);
 for(const text of asked.slice(1)){assert.doesNotMatch(text,/first step/i);assert.match(text,/plan is already saved/i);}
});

test('the outline also describes files that use module.exports',t=>{
 const {studio,repo}=fixture(t,{});
 fs.writeFileSync(repo.resolve('src/z-old.js'),"function isSignedIn(){}\nmodule.exports = {\n  isSignedIn,\n  signIn: isSignedIn,\n};\nexports.extra = 1;\n"+'// pad\n'.repeat(9000));
 const entry=new StudioProjectContext(studio,repo,repo.fileHashes()).initial(2).projectContext.outline.find(item=>item.path==='src/z-old.js');
 assert.deepEqual(entry.exports,['isSignedIn','signIn','extra']);
});
// The real library build: Codex took over a job and could read a 9 KB file only 5 KB at a time, in two turns.
test('three ordinary files are read whole in one turn, and long ones get the room that short ones leave',t=>{
 const {studio,project}=fixture(t,{async call(){return null;}}),repo=studio.root(project.id),line='// one ordinary line of a test file\n';
 for(const [name,size] of [['a.mjs',9000],['b.mjs',9000],['c.mjs',9000],['s.mjs',400],['l.mjs',24000]])fs.writeFileSync(path.join(repo.root,name),line.repeat(Math.ceil(size/line.length)));
 const context=new StudioProjectContext(studio,repo,repo.fileHashes()),read=(...names)=>context.respond(names.map(name=>({operation:'read',path:name})));
 for(const got of read('a.mjs','b.mjs','c.mjs')){assert.equal(got.error,undefined);assert.equal(got.nextOffset,null,got.path+' is whole');}
 const mixed=read('s.mjs','l.mjs');assert.equal(mixed[0].nextOffset,null);assert.ok(mixed[1].content.length>20000,String(mixed[1].content.length));
 assert.ok(Buffer.byteLength(JSON.stringify(mixed))<=30100);
});
// The real library build: 98 KB of code. Reading more pushed out files the worker had already been shown, so it asked for ever.
test('files a worker was already shown stay in the packet after every allowed read',async t=>{
 const seen=[],{studio,project}=fixture(t,{async call(agent,packet){
  if(packet.phase!=='builder')return null;
  seen.push(packet.files.map(file=>file.path));
  return {report:'Reading.',files:[],review:null,contextRequests:['t1.mjs','t2.mjs','t3.mjs'].map(path=>({operation:'read',path}))};
 }}),root=studio.root(project.id).root,line='// one ordinary line of code in this file\n';
 for(let i=0;i<10;i++)fs.writeFileSync(path.join(root,'src-'+i+'.mjs'),line.repeat(220));
 for(let i=1;i<4;i++)fs.writeFileSync(path.join(root,'t'+i+'.mjs'),line.repeat(260));
 const chat=studio.create(project.id,'Change the project.'),proposal=studio.runScope.sendProposal(chat.id),job=studio.start(project.id,{chatId:chat.id,requestId:'keeps-files',proposalHash:proposal.hash,expectedVersion:proposal.version});
 await studio.drive(job.id,studio.active.get(job.id));
 assert.ok(seen.length>=4,String(seen.length));assert.ok(seen[0].length>=10,'a project of about 100 KB arrives nearly whole: '+seen[0].length);
 for(const turn of seen)assert.deepEqual(turn,seen[0]);
});
