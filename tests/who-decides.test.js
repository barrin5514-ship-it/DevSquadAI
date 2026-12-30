import {loadConfig} from '../src/config/index.js';
import {ApiError} from '../src/middleware/errors.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {teamRun,good} from './helpers/team-run.js';
import {nativeDiagnostics,nativeFailure} from '../src/services/native-diagnostics.js';
import {validWorkerResponse} from '../src/services/nemotron-worker.js';
import {contextRequests} from '../src/services/studio-project-context.js';
import {packageConfigFailure} from '../src/services/studio-test-plan.js';
import {ProjectFiles} from '../src/services/project-files.js';
import {handEditNote} from '../src/services/hand-edits.js';
import {rulesFor} from '../src/services/studio-rulebook.js';
import {councilInstruction} from '../src/services/studio-repair-council.js';
import {containsWorkspaceCredentials} from '../src/services/studio-privacy.js';
import {cleanReport} from '../src/services/report-cleaning.js';
import {safeCouncilText,safeFailedReply} from '../src/services/studio-failure-evidence.js';
import {mergeBlueprint,blueprintProblems,builtBlueprint} from '../src/services/studio-blueprint.js';

// Simulations of what stopped the real builds on 28 December 2026: workers that
// disagreed with nobody deciding, and workers that were out of usage.
const roles={builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'};
const out={code:'usage_limit',stopped:true,writeAccessEnded:true};
const failing={executed:true,passed:false,count:3,failed:1,exitCode:1,summary:'1 failed',names:[{name:'main check',passed:true},{name:'orders need a sign-in',passed:false}],failures:['orders need a sign-in']};
const opinion=(agent,extra={})=>({causeKey:agent+'-cause',fixKey:agent+'-fix',cause:agent+' says the cause.',fix:agent+' says the fix.',confidence:'high',...extra});
const split=extra=>(agent,p)=>p.phase==='council_synthesis'?{causeKey:'',fixKey:'',supports:[],plan:'',why:'They do not agree.'}:opinion(agent,extra?.[agent]);
const once=()=>{let runs=0;return o=>!o.builderSmoke&&++runs===1?failing:null;};
const second=f=>f.calls.filter(c=>c.phase==='builder')[1].problems.join(' ');
const round=f=>f.done.events.filter(e=>e.kind==='repair_council_result')[0].content;

test('when the group disagrees the Reviewer decides, and the Builder gets one instruction instead of three',async t=>{
 const f=await teamRun(t,{roles,tests:once(),council:split()});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(round(f).decidedBy,'claude-code');assert.match(round(f).summary,/Claude decided/);
 assert.match(second(f),/claude-code says the fix/);assert.doesNotMatch(second(f),/deepseek says|codex-personal says/);
});
test('with the Reviewer out of usage the Tester decides, never the Builder judging its own work',async t=>{
 const f=await teamRun(t,{roles,tests:once(),council:(agent,p)=>{if(agent==='claude-code')throw out;return split()(agent,p);}});
 assert.equal(round(f).decidedBy,'codex-personal');
 assert.match(second(f),/codex-personal says the fix/);assert.doesNotMatch(second(f),/deepseek says/);
});
test('a Builder alone never decides its own dispute',async t=>{
 const f=await teamRun(t,{roles,available:['deepseek','codex-personal'],tests:once(),council:(agent,p)=>{if(agent!=='deepseek')throw out;return split()(agent,p);}});
 assert.equal(round(f).decidedBy??null,null);
});
test('a check that contradicts the request can be corrected once the one who decides says it is wrong',async t=>{
 const before="import test from 'node:test';import assert from 'node:assert/strict';test('main check',()=>{assert.equal(1,2);});",after=before.replace('assert.equal(1,2)','assert.equal(1,1)');
 for(const [agent,saved] of [['claude-code',after],['deepseek',before]]){
  const f=await teamRun(t,{roles,council:split({[agent]:{checkIsWrong:true}}),
   worker:({phase,n})=>phase!=='builder'?null:{...good.builder(n),files:n===1?[{path:'page.txt',content:'ready'},{path:'smoke.test.mjs',content:before}]:[{path:'smoke.test.mjs',content:after}]},
   tests:(o,root)=>fs.readFileSync(path.join(root,'smoke.test.mjs'),'utf8')===before?{...failing,names:[{name:'main check',passed:false}],failures:['main check']}:null});
  assert.equal(fs.readFileSync(path.join(f.root(),'smoke.test.mjs'),'utf8'),saved,agent);
  if(agent==='claude-code')assert.match(second(f),/check is wrong.*may correct/i);
 }
});
test('a worker that ran out of usage is not asked again in the next group meeting',async t=>{
 let runs=0;const f=await teamRun(t,{roles,tests:o=>!o.builderSmoke&&++runs<=2?{...failing,failures:['problem '+runs]}:null,council:(agent,p)=>{if(agent==='claude-code')throw out;return split()(agent,p);}});
 assert.equal(f.calls.filter(c=>c.agent==='claude-code'&&c.phase==='council_diagnosis').length,1);
});
test('the Reviewer sees its own earlier request, so it does not quietly reverse it',async t=>{
 const f=await teamRun(t,{roles,worker:({phase,p,n})=>phase==='reviewer'&&n===1?{report:'x',files:[],review:{...p.reviewBinding,decision:'changes_requested',summary:'One thing.',findings:['page.txt: say ready in capitals']}}:null});
 const reviews=f.calls.filter(c=>c.phase==='reviewer');
 assert.equal(reviews.length,2);assert.deepEqual(reviews[1].packet.yourEarlierRequest,['page.txt: say ready in capitals']);assert.equal(reviews[0].packet.yourEarlierRequest??null,null);
});

test('strong workers are moved before a weak stand-in is asked to test or build',async t=>{
 const testing=await teamRun(t,{roles,worker:({agent})=>{if(agent==='codex-personal')throw out;}});
 assert.equal(testing.done.status,'awaiting_owner',testing.done.state.alert);
 assert.deepEqual([testing.done.state.roles.tester,testing.done.state.roles.reviewer],['claude-code','nemotron']);assert.equal(testing.count('tester','nemotron'),0);
 const building=await teamRun(t,{roles:{builder:'codex-personal',tester:'claude-code',reviewer:'deepseek'},worker:({agent})=>{if(agent==='codex-personal')throw out;}});
 assert.equal(building.done.status,'awaiting_owner',building.done.state.alert);
 assert.deepEqual(building.done.state.roles,{builder:'deepseek',tester:'claude-code',reviewer:'nemotron'});assert.equal(building.count('builder','nemotron'),0);
});
test('a free worker is still used when nobody stronger is left',async t=>{
 const f=await teamRun(t,{roles,available:['deepseek','codex-personal','nemotron'],worker:({agent})=>{if(agent==='codex-personal')throw out;}});
 assert.ok(f.count('tester','nemotron')>=1);
});
test('Claude out of usage is recognised from the real shape of its last message',()=>{
 for(const said of ["You've hit your limit · resets 3am",'Claude AI usage limit reached|1798550000','5-hour limit reached ∙ resets 3am',"You've hit your weekly limit",'You\'re out of extra usage · resets 5pm']){
  const raw=[{type:'system',subtype:'init'},{type:'rate_limit_event'},{type:'result',subtype:'success',is_error:true,result:said}].map(v=>JSON.stringify(v)).join('\n');
  const seen=nativeDiagnostics({raw});assert.equal(nativeFailure(seen.stdout+'\n'+seen.stderr).code,'usage_limit',said);
 }
 assert.notEqual(nativeFailure('The file size limit was reached').code,'usage_limit');
 const other=nativeDiagnostics({raw:JSON.stringify({type:'result',is_error:true,result:'API Error: 529 overloaded_error'})});assert.equal(nativeFailure(other.stdout).code,'provider_outage');
});
test('empty extra fields do not throw away a good Nemotron answer; unknown ones still do',()=>{
 const reply={report:'Built.',files:[{path:'a.js',content:'1'}],review:null,methodEvidence:null,contextRequests:null};
 for(const extra of [{toolRequests:null},{ownerQuestion:null},{toolRequests:[]}])assert.equal(validWorkerResponse({...reply,...extra},{phase:'builder'}),true,JSON.stringify(extra));
 assert.equal(validWorkerResponse({...reply,command:'x'},{phase:'builder'}),false);
});
test('a request to read a file is honoured when it also repeats the name as a search word',()=>{
 assert.deepEqual(contextRequests([{operation:'read',path:'a.js',query:'a.js',offset:null}]),[{operation:'read',path:'a.js',offset:0}]);
 assert.throws(()=>contextRequests([{operation:'read',query:'a.js'}]));assert.throws(()=>contextRequests([{operation:'delete',path:'a.js'}]));
});
test('a broken settings file is named after paths were shortened, and a reserved file name says so',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'decide-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,'tests'));fs.writeFileSync(path.join(root,'tests/package.json'),'{broken');const repo=new ProjectFiles(root);
 for(const shown of ['.\\tests\\package.json','.\\\\tests\\\\package.json','./tests/package.json'])assert.equal(packageConfigFailure(repo,"Error [ERR_INVALID_PACKAGE_CONFIG]: Invalid package config "+shown+'.','')?.path,'tests/package.json',shown);
 assert.equal(packageConfigFailure(repo,'Error [ERR_INVALID_PACKAGE_CONFIG]: Invalid package config ../package.json.','').path,null);
 assert.throws(()=>repo.resolve('src/passwords.mjs'),/private file.*src\/passwords\.mjs.*another name/i);
});
test('a Builder cannot weaken its own failing check just because the Tester\'s checks passed',async t=>{
 const before="import test from 'node:test';import assert from 'node:assert/strict';test('main check',()=>{assert.equal(1,2);});",after=before.replace('assert.equal(1,2)','assert.equal(1,1)');
 const f=await teamRun(t,{roles,
  worker:({phase,n})=>phase!=='builder'?null:{...good.builder(n),files:n===1?[{path:'page.txt',content:'ready'},{path:'smoke.test.mjs',content:before}]:n===2?[{path:'smoke.test.mjs',content:after}]:[{path:'page.txt',content:'fixed'}]},
  tests:(o,root)=>o.builderSmoke&&fs.readFileSync(path.join(root,'page.txt'),'utf8')!=='fixed'?{...failing,names:[{name:'main check',passed:false}],failures:['main check']}:null});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(fs.readFileSync(path.join(f.root(),'smoke.test.mjs'),'utf8'),before);assert.equal(fs.readFileSync(path.join(f.root(),'page.txt'),'utf8'),'fixed');
 assert.ok(f.done.events.some(e=>e.kind==='check_change_refused'));
});
test('a service that is busy for a moment is waited for; the team is not changed',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase,n})=>{if(phase==='builder'&&agent==='deepseek'&&n===1)throw {code:'rate_limit',httpStatus:429,retryAt:Date.now()+50,stopped:true,writeAccessEnded:true};}});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.deepEqual(f.done.state.roles,roles);assert.equal(f.count('builder','deepseek'),2);
 const long=await teamRun(t,{roles,worker:({agent,phase})=>{if(phase==='builder'&&agent==='deepseek')throw {code:'rate_limit',httpStatus:429,retryAt:Date.now()+3600000,stopped:true,writeAccessEnded:true};}});
 assert.notEqual(long.done.state.roles.builder,'deepseek');
});
test('one file written in capitals and in small letters is one file in the plan',()=>{
 const plan=mergeBlueprint(null,[{file:'SRC\\Auth\\Login.js',provides:['signIn']},{file:'./src/auth/login.js',provides:['signIn','signOut']}],1);
 assert.equal(plan.files.length,1);assert.deepEqual(plan.files[0].provides,['signIn','signOut']);
 assert.deepEqual(blueprintProblems(plan,new Map([['src/auth/login.js','exports.signIn=()=>1;exports.signOut=()=>1;']]),1),[]);
 assert.equal(builtBlueprint(plan,new Map([['src/auth/login.js','exports.signIn=()=>1;']])).files.length,1);
});
test('a Builder that keeps sending nothing is replaced after the repair group has looked, not asked for ever',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase})=>phase==='builder'&&agent==='deepseek'?{report:'I need more files first.',files:[]}:null});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.count('builder','deepseek'),3);assert.notEqual(f.done.state.roles.builder,'deepseek');
});
test('the Builder is told what the owner changed by hand, and to keep it',()=>{
 const note=handEditNote({files:['page.txt (modified)'],complete:true},'builder');
 assert.match(note.note,/owner then changed.*keep what it was meant to do/i);assert.deepEqual(note.files,['page.txt (modified)']);
});
// The hot sauce shop: the Tester demanded a sign-in nobody asked for, while its other checks never signed in.
const invented="import test from 'node:test';import assert from 'node:assert/strict';\nconst setup=()=>'no sign-in here';\ntest('order works',()=>{assert.equal(setup().length,15);});\ntest('orders need a sign-in',()=>{assert.equal(1,2);});\n"+'// padding '.repeat(1500);
const shop=(says,extra={})=>({roles,council:split(says),
 worker:({phase,n})=>phase!=='tester'?null:{...good.tester(),files:[{path:'verification/app.test.mjs',content:n===1?invented:invented.replace("test('orders need a sign-in',()=>{assert.equal(1,2);});",'')}]},
 tests:(o,root)=>fs.existsSync(path.join(root,'verification/app.test.mjs'))&&fs.readFileSync(path.join(root,'verification/app.test.mjs'),'utf8').includes('need a sign-in')?failing:null,...extra});
test('a wrong check goes back to the Tester who wrote it; the app is left alone',async t=>{
 const f=await teamRun(t,shop({'claude-code':{checkIsWrong:true}}));
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.count('builder'),1,'the app was right, so it is not rebuilt');assert.equal(f.count('tester','codex-personal'),2);
 const again=f.calls.filter(c=>c.phase==='tester')[1].problems.join(' ');
 assert.match(again,/your own test/i);assert.match(again,/claude-code says the fix/);assert.match(again,/keep every other check/i);
 assert.equal(round(f).phase,'tester');assert.match(round(f).summary,/Codex.*correct/);
 assert.match(JSON.stringify(f.calls.findLast(c=>c.phase==='reviewer').packet.changedChecks),/verification\/app\.test\.mjs/);
});
test('the group reads the owner\'s request and the failing check, even in a long test file',async t=>{
 const f=await teamRun(t,shop());
 const {failure}=f.calls.find(c=>c.phase==='council_diagnosis').packet;
 assert.match(failure.request,/page that says ready/);
 const text=failure.checkSource.map(c=>c.path+' '+c.text).join('\n');
 assert.match(text,/verification\/app\.test\.mjs/);assert.match(text,/no sign-in here/);assert.match(text,/orders need a sign-in/);assert.ok(text.length<10000);
});
// The real library build: the check failed on line 228, and the group was only shown the lines before it.
test('the group reads the exact line that failed, also deep inside one long check',async t=>{
 const steps=Array.from({length:120},(_,i)=>' const step'+i+'=setup();assert.ok(step'+i+'.length);').join('\n'),long=invented.replace("const setup",'// setup line\n'.repeat(400)+'const setup').replace("{assert.equal(1,2);}","{\n"+steps+"\n assert.equal(1,2,'the line that failed');\n}");
 const line=long.split('\n').findIndex(l=>l.includes('the line that failed'))+1,stdout="not ok 2 - orders need a sign-in\n location: 'verification/app.test.mjs:4:1'\n stack: |-\n TestContext.<anonymous> (./verification/app.test.mjs:"+line+":8)";
 const f=await teamRun(t,{...shop(),worker:({phase,n})=>phase!=='tester'?null:{...good.tester(),files:[{path:'verification/app.test.mjs',content:n===1?long:invented.replace("test('orders need a sign-in',()=>{assert.equal(1,2);});",'')}]},tests:(o,root,record)=>fs.existsSync(path.join(root,'verification/app.test.mjs'))&&fs.readFileSync(path.join(root,'verification/app.test.mjs'),'utf8').includes('need a sign-in')?(record({kind:'execution_finished',content:{exit:1,stdout}}),failing):null});
 const {failure}=f.calls.find(c=>c.phase==='council_diagnosis').packet,text=failure.checkSource.map(c=>c.text).join('\n');
 assert.match(text,/the line that failed/);assert.match(text,/orders need a sign-in/);assert.ok(text.length<10000);
});
// The same library build: 97 KB of code, a first look of 48 KB and two more looks. The Builder never reached the failing check, twice.
const bulk=Object.fromEntries(Array.from({length:12},(_,i)=>['a-part-'+String(i).padStart(2,'0')+'.mjs','// filler code '.repeat(500)]));
const big=extra=>({roles,...extra,worker:({agent,phase,n,p})=>phase==='builder'&&n===1?{...good.builder(1),files:[...good.builder(1).files,...Object.entries(bulk).map(([path,content])=>({path,content})),{path:'z-rule.mjs',content:'export const late=37;'+' // detail'.repeat(1200)}]}:extra.worker({agent,phase,n,p})});
test('a worker asked again starts with the files it had asked for, instead of losing them',async t=>{
 const asks=[];
 const f=await teamRun(t,big({worker:({phase,p})=>{
  if(phase!=='tester')return null;
  const seen=p.files.some(x=>x.path==='z-rule.mjs');asks.push(seen);
  return seen?null:{report:'I need the rule.',files:[],review:null,contextRequests:[{operation:'read',path:'z-rule.mjs'}]};}}));
 assert.deepEqual(asks,[false,false,false,false,true]);assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(f.count('tester','codex-personal'),5,'the same Tester carries on');
});
test('after a failed check the Builder first sees that test file, however big the project is',async t=>{
 const f=await teamRun(t,big({tests:once(),worker:({phase,n})=>phase==='tester'?{...good.tester(),files:[{path:'verification/app.test.mjs',content:invented}]}:null}));
 const fix=f.calls.filter(c=>c.phase==='builder')[1].packet;
 assert.ok(fix.contextTruncated,'the project must not fit whole');assert.ok(fix.files.some(x=>x.path==='verification/app.test.mjs'));
});
// The library build again: after a takeover there was no repair group. The Builder was right about the Tester's check, and nobody asked the Tester.
const small={builder:'deepseek',tester:'codex-personal',reviewer:'nemotron'},refuses={report:'BLOCKED. The Tester must correct the check: it returns the book and then expects it to be lent.',files:[],review:null};
// Three saved steps, as in every real build, or one. After that the Builder only explains.
const threeSteps=n=>{const b=good.builder(1),plan=[{file:'page.txt',step:1,provides:[],purpose:'The page'},{file:'note.txt',step:2,provides:[],purpose:'The note'},{file:'more.txt',step:3,provides:[],purpose:'More'}],step=name=>({report:'Built '+name,methodEvidence:{mainCheck:'main check',dataBoundary:'The page only.'},files:[{path:name,content:'text'}]});return n===1?{...b,methodEvidence:{...b.methodEvidence,steps:['Write the page','Write the note','Write more'],blueprint:plan}}:n===2?step('note.txt'):n===3?step('more.txt'):refuses;},oneStep=n=>n===1?null:refuses;
for(const [size,build,turns] of [['large',threeSteps,5],['small',oneStep,3]])test('without a repair group, the Tester judges its own check when the Builder explains why it is wrong: '+size+' job',async t=>{
 const f=await teamRun(t,shop({},{roles:small,council:undefined,worker:({phase,n})=>phase==='builder'?build(n):phase==='tester'?{...good.tester(),files:[{path:'verification/app.test.mjs',content:n===1?invented:invented.replace("test('orders need a sign-in',()=>{assert.equal(1,2);});",'')}]}:null}));
 assert.equal(f.count('council'),0);assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(f.count('builder'),turns);assert.equal(f.count('tester'),3);
 // One last round confirms that the main check passes on the corrected files.
 const asked=f.calls.filter(c=>c.phase==='tester')[1].problems.join(' ');assert.match(asked,/returns the book and then expects it to be lent/);assert.match(asked,/if the check is right.*unchanged/i);
});
test('a Tester that keeps its check is not asked for ever, and the work pauses clearly',async t=>{
 const f=await teamRun(t,shop({},{roles:small,council:undefined,worker:({phase,n})=>phase==='builder'?threeSteps(n):phase==='tester'?{...good.tester(),files:[{path:'verification/app.test.mjs',content:invented}]}:null}));
 assert.equal(f.done.status,'paused');assert.ok(f.count('tester')<=4);assert.ok(f.count('builder')<=9);assert.match(f.done.state.alert,/STUCK/);
});
test('a group that calls a check wrong for ever still ends in a clear pause',async t=>{
 const f=await teamRun(t,shop({'claude-code':{checkIsWrong:true}},{worker:({phase})=>phase==='tester'?{...good.tester(),files:[{path:'verification/app.test.mjs',content:invented}]}:null}));
 assert.equal(f.done.status,'paused');assert.ok(f.count('tester')<=5);assert.match(f.done.state.alert,/STUCK|asked twice/);
});
// The real bike shop and file tidier: Claude listed exact problems as objects. They were thrown away and it was told to approve.
const wants=findings=>({phase,n,p})=>phase==='reviewer'&&n===1?{report:'Reviewed.',files:[],review:{...p.reviewBinding,decision:'changes_requested',summary:'Not yet.',findings}}:null;
test('problems a Reviewer lists as objects reach the Builder in words, and the Reviewer is not asked to approve',async t=>{
 const f=await teamRun(t,{roles,council:split(),worker:wants([{severity:'major',file:'page.txt',requirement:'Owner: pick an open time slot',problem:'Taken slots are still offered.',toSettle:['Hide taken slots.','Keep the server check.']}])});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.done.events.filter(e=>e.kind==='asked_again').length,0);assert.equal(f.count('builder'),2);
 const told=f.calls.filter(c=>c.phase==='builder')[1].problems.join('\n');
 for(const part of ['page.txt','pick an open time slot','Taken slots are still offered.','Hide taken slots.','Keep the server check.'])assert.ok(told.includes(part),part+' is missing from: '+told);
 assert.doesNotMatch(told,/\[object Object\]|[{}]/);
 const review=f.done.events.find(e=>e.kind==='independent_review');assert.equal(typeof (review.content?.findings||review.payload?.findings)[0],'string');
});
test('a review with only empty findings is still asked for an exact problem',async t=>{
 const f=await teamRun(t,{roles,worker:wants([{},null,'  ',{problem:''}])});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(f.done.events.filter(e=>e.kind==='asked_again').length,1);
});
test('a Reviewer request that is only about the Tester\'s own test file goes to the Tester, and the app is not rebuilt',async t=>{
 const f=await teamRun(t,{roles,council:split(),worker:wants([{file:'verification/app.test.mjs',problem:'The security check was skipped on Windows, although page.txt needs it.',fix:'Use a junction.'}])});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.count('builder'),1);assert.equal(f.count('tester'),2);assert.equal(f.count('council_diagnosis'),0);
 assert.match(f.calls.filter(c=>c.phase==='tester')[1].problems.join(' '),/Use a junction[^]*The Reviewer asks/);
});
test('a Reviewer that keeps sending the test file back cannot loop for ever',async t=>{
 const f=await teamRun(t,{roles,council:split(),worker:({phase,p})=>phase==='reviewer'?{report:'Reviewed.',files:[],review:{...p.reviewBinding,decision:'changes_requested',summary:'Not yet.',findings:[{file:'verification/app.test.mjs',problem:'Still skipped.'}]}}:null});
 assert.equal(f.done.status,'paused');assert.ok(f.count('tester')<=8,String(f.count('tester')));
});
test('everyday words after "Basic" are not mistaken for a sign-in secret, real ones still are',()=>{
 const team={coordinator:{configuredSecrets:()=>[]}},secret='Basic '+Buffer.from(['user','pass-word'].join(':')).toString('base64');
 for(const text of ['Basic tune-up. $60','{name:"Basic tune-up/service"}','Basic tune-up_2','Basic Tune-Up, Full tune-up','Basic information/help'])assert.equal(containsWorkspaceCredentials(team,text),false,text);
 for(const text of [secret,'x = "'+secret+'"','Authorization: Basic abcdefgh',secret+'.'])assert.equal(containsWorkspaceCredentials(team,text),true,text);
 assert.equal(cleanReport('Name it Basic tune-up here.'),'Name it Basic tune-up here.');assert.equal(safeFailedReply(team,'Name it Basic tune-up here.').text,'Name it Basic tune-up here.');
 assert.doesNotMatch(cleanReport('Sent '+secret),new RegExp(secret.slice(6)));assert.doesNotMatch(safeFailedReply(team,'Sent '+secret).text,new RegExp(secret.slice(6)));
});
// The real quiz build: the repair group was told a name was refused, but the name itself had been blanked out.
test('a refused file name is still readable after cleaning, with the reason and a way out',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'names-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const repo=new ProjectFiles(root);
 const said=name=>{try{repo.resolve(name);}catch(error){return cleanReport(error.message);}return 'accepted';};
 assert.match(said('dist/quiz.bundle.js'),/"dist".*generated.*public/);assert.match(said('src/build/app.js'),/"build"/);
 assert.match(said('src/token-list.js'),/"token".*secrets/);assert.match(said('.github/ci.yml'),/start with a dot/);assert.equal(said('public/quiz.bundle.js'),'accepted');
});
test('a command the Builder may not run is answered with the ones it may, and the build goes on',async t=>{
 let seen;const f=await teamRun(t,{roles,worker:({phase,n,p})=>{if(phase!=='builder')return null;if(n===1)return {report:'I need to bundle.',files:[],review:null,methodEvidence:null,toolRequests:[{command:'node',args:['scripts/bundle.mjs']}]};seen=p.toolResults;return null;}});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(seen[0].status,'refused');
 const text=JSON.stringify(seen);assert.match(text,/npm run build/);assert.match(text,/did not run/);
});
test('the repair group knows what the worker that applies the fix can and cannot do',()=>assert.match(councilInstruction,/only return files.*cannot.*dist/s));
// The real hot sauce shop: the app was right and only tests were missing, but that request has no file to name yet.
test('a request marked for the Tester goes to the Tester even when no test file is named; a mixed review still goes to the Builder',async t=>{
 const only=await teamRun(t,{roles,council:split(),worker:wants(['Tester: no test applies the code SPICY10. Add one that checks the discount.',{for:'Tester',problem:'No test proves a restart keeps orders.'}])});
 assert.equal(only.done.status,'awaiting_owner',only.done.state.alert);assert.equal(only.count('builder'),1);assert.equal(only.count('tester'),2);
 const mixed=await teamRun(t,{roles,council:split(),worker:wants(['Tester: no test applies the code.','page.txt: the total is wrong.'])});
 assert.equal(mixed.done.status,'awaiting_owner',mixed.done.state.alert);assert.equal(mixed.count('builder'),2);
 assert.match(rulesFor('reviewer').yours.join(' '),/"Tester:"/);
});
// The real library build: the Tester's file declared a name twice, so none of it ran, and the Builder was asked to repair it.
test('a Tester file that cannot load goes straight back to the Tester, with the error, before anyone meets about the app',async t=>{
 const broken="SyntaxError: Identifier 'bookA' has already been declared";
 const f=await teamRun(t,{roles,council:split(),worker:({phase,n})=>phase==='tester'?{...good.tester(),files:[{path:'verification/app.test.mjs',content:n===1?'const bookA=1;const bookA=2;':'// fixed\n'+good.tester().files[0].content}]}:null,
  tests:(o,root)=>fs.existsSync(path.join(root,'verification/app.test.mjs'))&&fs.readFileSync(path.join(root,'verification/app.test.mjs'),'utf8').includes('bookA=2')?{executed:true,passed:false,count:1,failed:1,exitCode:1,summary:'1 test failed.',failures:['verification\\\\app.test.mjs',broken]}:null});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.count('builder'),1);assert.equal(f.count('tester'),2);assert.equal(f.count('council_diagnosis'),0);
 const told=f.calls.filter(c=>c.phase==='tester')[1].problems.join(' ');assert.match(told,/bookA/);assert.match(told,/your own test file/i);
});
test('a Tester file that never loads does not go round for ever',async t=>{
 const f=await teamRun(t,{roles,council:split(),tests:o=>o.builderSmoke?null:{executed:true,passed:false,count:1,failed:1,exitCode:1,summary:'1 test failed.',failures:['verification/app.test.mjs','SyntaxError: Unexpected token']}});
 assert.equal(f.done.status,'paused');assert.ok(f.count('tester')<=8,String(f.count('tester')));
});
// The real library build: all agreed "have the Tester" correct its clock, and the Builder was still asked three times.
test('a repair plan the group agrees is for the Tester goes to the Tester, also when nobody ticked that the check is wrong',async t=>{
 const agreed=plan=>(agent,p)=>p.phase==='council_synthesis'?{causeKey:'clock-off',fixKey:'fix-clock',supports:p.diagnoses.map(d=>d.executionId),plan,why:'All see it.'}:{causeKey:'clock-off',fixKey:'fix-clock',cause:'The test clock is one second late.',fix:'Set the clock exactly.',confidence:'high'};
 const theirs=await teamRun(t,{...shop(),council:agreed('Have the Tester set the clock exactly in verification/app.test.mjs.')});
 assert.equal(theirs.done.status,'awaiting_owner',theirs.done.state.alert);assert.equal(theirs.count('builder'),1);assert.equal(theirs.count('tester'),2);
 const app=await teamRun(t,{...shop(),council:agreed('Correct the total in page.txt so the Tester check passes.'),tests:once()});
 assert.equal(app.done.status,'awaiting_owner',app.done.state.alert);assert.equal(app.count('builder'),2);
});
// The real library build: three reviews in a row only found another way a passing test could be stricter.
test('the Reviewer is told to list everything at once and not to send work back over a stricter test',()=>{
 const said=rulesFor('reviewer').yours.join(' ');assert.match(said,/every problem you can see now/);assert.match(said,/could be stricter is not a reason/);
 assert.match(said,/Do not approve while a required check is missing/);
});
// The real library build: after a pause, Retry told the Builder only about the pause. It changed nothing, and another Reviewer approved.
const ask='page.txt lets anyone in; check the sign-in on the server.',f0={seen:p=>(p.problems||[]).join(' ').includes(ask)||(p.problems||[]).length>0};
test('after a pause and Retry the Builder still hears what the Reviewer asked for',async t=>{
 let broken=true;
 const f=await teamRun(t,{roles,available:['deepseek','codex-personal','claude-code'],worker:({agent,phase,n,p})=>wants([ask])({phase,n,p})||(phase==='builder'&&broken&&f0.seen(p)?{report:'x'}:null)});
 assert.equal(f.done.status,'paused',f.done.state.alert);broken=false;
 // What the library's record held at this point: only the reason for the pause, with the request kept apart.
 f.r.db.prepare("UPDATE studio_chats SET state=json_set(state,'$.problems',json(?),'$.openRequest',json(?),'$.openWork',json(?)) WHERE id=?").run(JSON.stringify(['This role needs more project context.']),JSON.stringify([ask]),JSON.stringify([ask]),f.id);
 const before=f.count('builder'),done=await f.retry();
 const told=f.calls.filter(c=>c.phase==='builder')[before];
 assert.ok(told,'a Builder ran');assert.ok(told.problems.join('\n').includes(ask),JSON.stringify(told.problems));
 assert.equal(done.status,'awaiting_owner',done.state.alert);
});
test('a Builder that changes nothing while the Reviewer\'s request is open is asked once more, not passed on in silence',async t=>{
 let idle=0;
 const f=await teamRun(t,{roles,council:split(),worker:({phase,n,p})=>wants([ask])({phase,n,p})||(phase==='builder'&&f0.seen(p)&&!idle++?{...good.builder(1),report:'BLOCKED. Nothing changed.',files:[]}:null)});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(f.count('builder'),3);
 assert.ok(f.calls.filter(c=>c.phase==='builder')[2].problems.join('\n').includes(ask));
});
test('a Builder that twice says no change is needed leaves the decision to the Reviewer',async t=>{
 const f=await teamRun(t,{roles,council:split(),worker:({phase,n,p})=>wants([ask])({phase,n,p})||(phase==='builder'&&f0.seen(p)?{...good.builder(1),report:'The check is already there.',files:[]}:null)});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(f.count('builder'),3);assert.equal(f.count('reviewer'),2);
});
// The real bike shop: the repair plan said "../data/bookings.sqlite", cleaning blanked it, and the finished app got the blank as its database location.
test('a repair plan keeps the project\'s own relative paths and still hides folders on the laptop',()=>{
 const team={coordinator:{configuredSecrets:()=>[]}},said=text=>safeCouncilText(team,text);
 for(const own of ["new URL('../data/bookings.sqlite', import.meta.url)","import {a} from '../src/a.js'","require('../../lib/b.cjs')"])assert.equal(said(own),own);
 for(const outside of ['../../Users/someone/notes.txt','..\\..\\Users\\someone\\notes.txt','../../home/someone/x','C:\\Users\\someone\\a.txt','/home/someone/a','~/notes',"'../../Users/someone/a.txt'",'../someone/a.js'])assert.doesNotMatch(said('Read '+outside),/someone|notes/,outside);
});
test('a file that contains one of Dev Squad\'s own blanks is sent back once with the reason',async t=>{
 const blank="const db='[path removed]';",f=await teamRun(t,{roles,council:split(),worker:({phase,n})=>phase==='builder'&&n===1?{...good.builder(1),files:[...good.builder(1).files,{path:'db.mjs',content:blank}]}:null});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(f.count('builder'),2);
 assert.match(f.calls.filter(c=>c.phase==='builder')[1].problems.join(' '),/db\.mjs[^]*\[path removed\]/);
 assert.ok(!f.done.revisions.some(r=>String(r.next_content).includes('path removed')),'the blank was never saved');
});
test('an app that really needs such words is not held up for ever',async t=>{
 const f=await teamRun(t,{roles,council:split(),worker:({phase,n})=>phase==='builder'?{...good.builder(n),files:[...good.builder(n).files,{path:'clean.mjs',content:"export const blank='[path removed]';"}]}:null});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(f.count('builder'),2);
});
test('a command written the way Dev Squad lists it is understood, and others are still refused',async t=>{
 const ran=[],f=await teamRun(t,{roles,council:split(),worker:({phase,n,s})=>{
  if(phase!=='builder'||n!==1)return null;
  const real=s.tools.run.bind(s.tools);s.tools.run=async(id,body)=>{if(body.command==='npm'&&body.args.join(' ')==='test'){ran.push('npm test');return {command:'npm test',status:'completed',exit:0,timedOut:false,output:[],truncated:false};}return real(id,body);};
  return {report:'Check first.',files:[],review:null,methodEvidence:null,toolRequests:[{command:'npm test',args:[]},{command:'npm publish',args:[]},{command:'npm test && del x',args:[]}]};}});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.deepEqual(ran,['npm test']);
 const results=f.calls.filter(c=>c.phase==='builder')[1].packet.toolResults;assert.deepEqual(results.map(r=>r.status),['completed','refused','refused']);
});
// The real library build: npm could not start, so Codex reported BLOCKED although Dev Squad runs the tests itself.
test('a command that cannot run does not stop the Builder: it is told that Dev Squad runs the tests itself',async t=>{
 const f=await teamRun(t,{roles,council:split(),worker:({phase,n,s})=>{
  if(phase!=='builder'||n!==1)return null;
  s.tools.run=async()=>{throw new ApiError(500,'The project tool could not start: spawn npm ENOENT');};
  return {report:'Check first.',files:[],review:null,methodEvidence:null,toolRequests:[{command:'npm',args:['test']}]};}});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 const said=f.calls.filter(c=>c.phase==='builder')[1].packet.toolResults[0].output.join(' ');
 assert.match(said,/runs? (all )?the tests itself/i);assert.match(said,/without this command/i);
});
test('a Builder has ten minutes for a large step',async t=>{
 const f=await teamRun(t,{roles,council:split()}),limit=f.done.state.runApproval.timeoutMs;
 assert.equal(limit,600000);const {studioTimeouts}=loadConfig({DATABASE_PATH:'x.sqlite',WORKSPACE_DIR:'x',BACKUP_DIR:'y'});
 assert.equal(studioTimeouts['claude-code'],600000);assert.equal(studioTimeouts['codex-personal'],600000);
});
