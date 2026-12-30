import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import os from 'node:os';
import {rulesFor} from '../src/services/studio-rulebook.js';
import {teamRun,good} from './helpers/team-run.js';
import {StudioWorkers,parseReply} from '../src/services/studio-workers.js';
import {DemoCliTransport} from '../src/services/demo-cli-transport.js';
import {parseDemoCli} from '../src/services/demo-workers.js';
import {safeCouncilText} from '../src/services/studio-failure-evidence.js';

// Every worker reply here is a simulation of a reply a real worker gave on 28 December 2026.
const roles={builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'};
const prose={report:'Already verified by the builder phase. No additional tests needed.',files:[]};

test('a free stand-in Tester that writes no tests is asked once more, then an able worker takes over',async t=>{
 const f=await teamRun(t,{roles:{...roles,tester:'nemotron'},worker:({agent,phase})=>phase==='tester'&&agent==='nemotron'?prose:null});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.count('builder'),1,'the finished Builder is not called again');
 assert.equal(f.count('council'),0,'no repair group is paid for this');
 assert.equal(f.count('tester','nemotron'),2);assert.equal(f.count('tester','codex-personal'),1);
 assert.equal(f.done.state.roles.tester,'codex-personal');assert.equal(f.done.state.roles.reviewer,'claude-code');
 assert.match(f.calls.filter(c=>c.agent==='nemotron')[1].problems.join(' '),/no independent tests/i);
});
test('with nobody else free the build pauses with the true reason, and Retry works once a Tester is back',async t=>{
 let back=false;
 const f=await teamRun(t,{roles,available:['deepseek','claude-code'],worker:({agent,phase})=>{if(phase==='tester'&&!back)return prose;}});
 assert.equal(f.done.status,'paused');assert.equal(f.count('builder'),1);assert.equal(f.count('council'),0);
 assert.match(f.done.state.alert,/Codex \(Personal\).*(?:no|without) .*tests/i);assert.match(f.done.state.alert,/Team|Retry/);
 assert.equal(f.done.resume.available,true);assert.equal(f.done.resume.phase,'tester');
 back=true;const done=await f.retry();
 assert.equal(done.status,'awaiting_owner',done.state.alert);assert.equal(f.count('builder'),1,'saved work is not built again');
});
test('harmless labels on a file do not throw the whole answer away',async t=>{
 const f=await teamRun(t,{roles,worker:({phase,n})=>{if(phase==='builder'){const r=good.builder(n);r.files=r.files.map(x=>({...x,provides:[],purpose:'The page',step:1}));return r;}}});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(f.count('builder'),1);
 assert.equal(fs.readFileSync(path.join(f.root(),'page.txt'),'utf8'),'ready 1');
});
test('a file that cannot be used is named, with the reason, to the worker that sent it',async t=>{
 const f=await teamRun(t,{roles,worker:({phase,n})=>{if(phase==='builder'&&n===1)return {...good.builder(n),files:[{path:'src/page.js',content:'ok'},{path:'src/more.js',text:'wrong field'}]};}});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(f.count('council'),0);assert.equal(f.count('builder'),2);
 const told=f.calls.filter(c=>c.phase==='builder')[1].problems.join(' ');
 assert.match(told,/src\/more\.js/);assert.match(told,/content/);
});
test('a plan without files is sent straight back to the Builder',async t=>{
 const f=await teamRun(t,{roles,worker:({phase,n})=>phase==='builder'&&n===1?{...good.builder(n),report:'Plan only. Files follow.',files:[]}:null});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(f.count('council'),0);assert.equal(f.count('builder'),2);
});
const failing={executed:true,passed:false,count:3,failed:1,exitCode:1,summary:'1 failed',names:[{name:'main check',passed:true},{name:'failure check',passed:true},{name:'Play again keeps the best score',passed:false}],failures:['Play again keeps the best score']};
const before="import assert from 'node:assert/strict';\nassert.equal(score, 105);\n",after=before.replace('105','115');
const quiz=agrees=>({roles,
 worker:({phase,n})=>{if(phase!=='builder')return null;const r=good.builder(n);r.files=n===1?[{path:'page.txt',content:'ready'},{path:'smoke.test.mjs',content:before}]:[{path:'smoke.test.mjs',content:after}];r.report=n===1?'Built.':'Ten right answers make 115, so the check is wrong and the app is right.';return r;},
 tests:(o,root)=>fs.readFileSync(path.join(root,'smoke.test.mjs'),'utf8')===before?failing:null,
 council:(agent,p)=>p.phase==='council_synthesis'?{causeKey:'wrong-sum',fixKey:'correct-the-check',supports:p.diagnoses.map(d=>d.executionId),plan:'Correct the expected score to 115.',why:'The rules give 115.',checkIsWrong:agrees}:{causeKey:'wrong-sum',fixKey:'correct-the-check',cause:'The check adds up wrongly.',fix:'Expect 115.',confidence:'high',checkIsWrong:agrees}});
test('a wrong check may be corrected when the repair group agrees the check is wrong, and the later workers are told',async t=>{
 const f=await teamRun(t,quiz(true));
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(fs.readFileSync(path.join(f.root(),'smoke.test.mjs'),'utf8'),after);
 for(const phase of ['tester','reviewer'])assert.equal(f.calls.findLast(c=>c.phase===phase).packet.changedChecks?.[0].file,'smoke.test.mjs');
});
test('without that agreement a weakened check is still never saved',async t=>{
 const f=await teamRun(t,quiz(false));
 assert.equal(f.done.status,'paused');assert.equal(fs.readFileSync(path.join(f.root(),'smoke.test.mjs'),'utf8'),before);
 assert.match(f.done.state.alert,/check is wrong/);assert.equal(f.done.state.tests.passed,false);assert.throws(()=>f.s.accept(f.id));
});
test('file names survive in repair instructions; private folders and .env do not',()=>{
 const team={config:{ai:{providers:[]}},coordinator:{configuredSecrets:()=>[]}},text=safeCouncilText(team,'Fix src/quiz.js and package.json, route /api/bookings. Ignore C:\\Users\\Someone\\notes.txt, /home/someone/x.js, ../other/y.js and .env.');
 assert.match(text,/src\/quiz\.js/);assert.match(text,/package\.json/);assert.match(text,/\/api\/bookings/);
 assert.doesNotMatch(text,/Someone|someone|other\/y|\.env/);
});
test('Claude can send a large build: progress messages do not use up the answer limit',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claude-large-')),exe=path.join(dir,'claude.exe');fs.writeFileSync(exe,'MOCK ONLY');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const content='x'.repeat(60000),answer=JSON.stringify({report:'Built.',files:[{path:'app.js',content}],review:null,methodEvidence:null,contextRequests:null});
 const transport=new DemoCliTransport({executables:{claude:exe},authCheck:()=>true,inspect:()=>({verified:true,processes:[{pid:4321,birth:'fixture'}]}),killTree:()=>true,spawnImpl:()=>{const c=new EventEmitter();c.pid=4321;c.stdout=new EventEmitter();c.stderr=new EventEmitter();c.stdin=new EventEmitter();c.stdin.end=()=>setImmediate(()=>{
  for(let i=0;i<answer.length;i+=8)c.stdout.emit('data',Buffer.from(JSON.stringify({type:'stream_event',event:{type:'content_block_delta',index:0,delta:{type:'text_delta',text:answer.slice(i,i+8)}},session_id:'fixture-session-0000',uuid:'fixture-uuid-0000'})+'\n'));
  c.stdout.emit('data',Buffer.from(JSON.stringify({type:'result',subtype:'success',is_error:false,result:answer,usage:{input_tokens:5,output_tokens:9}})+'\n'));c.emit('close',0);});return c;}});
 const workers=new StudioWorkers({safe(){},config:{studioTimeouts:{}},coordinator:{configuredSecrets:()=>[]}},{transport});
 const reply=await workers.call('claude-code',{phase:'builder',goal:'fixture',projectContext:{files:[]},developmentMethod:{id:'bmad'}},dir,new AbortController().signal,{executionId:'x',chatId:'x',nativeLimits:{expiresAt:new Date(Date.now()+60000).toISOString(),timeoutMs:60000},onEvent(){}});
 assert.equal(reply.files[0].content,content);
});
test('Codex and Claude can ask the owner a question; it arrives as a question, not as a broken reply',()=>{
 const text=JSON.stringify({report:'One thing is unclear.',files:[],review:null,methodEvidence:null,contextRequests:null,toolRequests:null,ownerQuestion:{text:'Which currency?',why:'Prices need one.',choices:[],type:'blocker'}});
 const raw=JSON.stringify({type:'result',subtype:'success',is_error:false,result:text,usage:{input_tokens:1,output_tokens:1}});
 assert.equal(parseDemoCli('claude',raw,65536,{allowContext:true,allowMethod:true}).ownerQuestion.text,'Which currency?');
 assert.throws(()=>parseDemoCli('claude',raw,65536),/contract/);
});
test('tests may start the project\'s own program, and its failures name the project file',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tool-run-')),seen=[];t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(root,'x.test.mjs'),'// fixture');
 const workers=new StudioWorkers({safe(){},config:{studioTimeouts:{}},coordinator:{configuredSecrets:()=>[]}},{});let copy;
 workers.inspectProcess=()=>({verified:true,processes:[]});
 workers.spawnProcess=(exe,args,options)=>{const c=new EventEmitter();c.pid=4321;c.stdout=new EventEmitter();c.stderr=new EventEmitter();copy=options.cwd;const isTest=args.includes('--test');if(isTest)seen.push(options.env.NODE_OPTIONS);
  setImmediate(()=>{c.emit('spawn');if(isTest)c.stdout.emit('data','not ok 1 - tool runs\n  error: \'Cannot open '+copy+'\\src\\tool.mjs now\'\n# tests 1\n# pass 0\n# fail 1\n# skipped 0\n');c.emit('close',isTest?1:0);});return c;};
 const records=[];await workers.tests(root,new AbortController().signal,r=>records.push(r),{testFiles:['x.test.mjs']});
 assert.match(seen[0],/--preserve-symlinks --preserve-symlinks-main/);
 const out=records.find(r=>r.kind==='execution_finished').content.stdout;assert.match(out,/Cannot open \.\\src\\tool\.mjs now/);assert.ok(!out.includes(copy));
});
test('a finished answer with a missing or extra last bracket is read; a cut-off one is not',()=>{
 const value={report:'a } in "text"',files:[{path:'a.js',content:'if(x){y([1]);}'}],review:null},text=JSON.stringify(value);
 assert.deepEqual(parseReply(text.slice(0,-1)),value);
 assert.deepEqual(parseReply(text+'}'),value);
 assert.deepEqual(parseReply('{"report":"x","files":[{"path":"a.js","content":"b"}}'),{report:'x',files:[{path:'a.js',content:'b'}]});
 assert.throws(()=>parseReply(text.slice(0,text.indexOf('y(['))),SyntaxError);
 assert.throws(()=>parseReply('no answer'),SyntaxError);
});
const asked='Play again must start a new round at once.';
const reviewer=({phase,n,p})=>phase==='reviewer'&&n===1?{report:'One gap.',files:[],review:{...p.reviewBinding,decision:'changes_requested',summary:'One gap.',findings:[asked]}}:null;
test('a garbled reply in the middle of a correction does not make the Builder forget the correction',async t=>{
 const f=await teamRun(t,{roles,worker:x=>{if(x.phase==='builder'&&x.n===2)throw Object.assign(new SyntaxError('DeepSeek final answer is not valid JSON.'),{stopped:true,badReply:true,writeAccessEnded:true});return reviewer(x);}});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 const third=f.calls.filter(c=>c.phase==='builder')[2].problems.join(' ');
 assert.ok(third.includes(asked),third);assert.match(third,/not valid JSON/);
});
test('when an old check contradicts what the Reviewer asked for, the group and the Builder are told about the request',async t=>{
 let runs=0;
 const f=await teamRun(t,{roles,worker:reviewer,tests:o=>!o.builderSmoke&&++runs===2?failing:null});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 const groups=f.calls.filter(c=>c.phase==='council_diagnosis'),last=groups.at(-1).packet.failure;
 assert.deepEqual(last.reviewerRequest,[asked]);assert.match(last.reviewerRequestNote,/out of date/);
 assert.ok(f.calls.filter(c=>c.phase==='builder')[2].problems.join(' ').includes(asked));
 assert.equal(f.done.state.openRequest,null);
});
test('every worker gets the same order of who wins when instructions conflict',()=>{
 for(const phase of ['builder','tester','reviewer']){
  const rule=rulesFor(phase).everyone.find(text=>/instructions conflict/.test(text));
  assert.match(rule,/1\. the owner.*2\. the confirmed plan.*3\. the Reviewer.*4\. an older check/);
 }
});
