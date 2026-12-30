import test from 'node:test';
import assert from 'node:assert/strict';
import {teamRun} from './helpers/team-run.js';
import {StudioWorkers} from '../src/services/studio-workers.js';
import {neverSent} from '../src/providers/never-sent.js';
import {sameProgram} from '../src/services/runtime-lease.js';
import {containsWorkspaceCredentials} from '../src/services/studio-privacy.js';

// Simulations of the owner's bike shop retry on 29 December 2026: good tests were thrown
// away over a service name, and one lost answer in the repair group ended the build.
const roles={builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'};
const refused=()=>Object.assign(TypeError('fetch failed'),{cause:Object.assign(Error('connect'),{code:'ECONNREFUSED'})});
const outcome=f=>f.done.events.filter(e=>e.kind==='repair_council_result').map(e=>e.content.outcome);
const testerReply=content=>({report:'Tested.',methodEvidence:{testPlan:'Check the page.',failureCheck:'failure check',securityCheck:'security check'},files:[{path:'verification/app.test.mjs',content}]});
const badOnce=()=>{let runs=0;return o=>!o.builderSmoke&&++runs===1?{executed:true,passed:false,count:3,failed:1,exitCode:1,summary:'1 failed',names:[{name:'main check',passed:true},{name:'the page is right',passed:false}],failures:['the page is right']}:null;};

test('one group member whose answer was lost on the way does not stop a repair the others agree on',async t=>{
 const f=await teamRun(t,{roles,tests:badOnce(),council:(agent,p)=>{if(agent==='deepseek'&&p.phase==='council_diagnosis')throw Object.assign(Error('lost'),{code:'provider_error',stopped:true,unknownOutcome:true});}});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.deepEqual(outcome(f),['agreed']);
 assert.equal(f.calls.filter(c=>c.agent==='deepseek'&&c.phase==='council_diagnosis').length,1,'the lost call is not sent again');
 assert.equal(f.done.executions.find(e=>e.agent==='deepseek'&&e.phase==='council_diagnosis').status,'unknown','and it stays on record as unknown');
});
test('a group member whose program may still be running still stops the repair',async t=>{
 const f=await teamRun(t,{roles,tests:badOnce(),council:(agent,p)=>{if(agent==='codex-personal'&&p.phase==='council_diagnosis')throw Object.assign(Error('lost'),{code:'timeout',stopped:false,unknownOutcome:true});}});
 assert.equal(f.done.status,'paused');assert.deepEqual(outcome(f),['advice_only']);
});
test('only a call that surely never left the computer counts as never sent',()=>{
 for(const error of [refused(),Object.assign(TypeError('fetch failed'),{cause:{code:'ENOTFOUND'}}),Object.assign(TypeError('fetch failed'),{cause:Object.assign(new AggregateError([{code:'ECONNREFUSED'},{code:'ENETUNREACH'}]),{code:'ECONNREFUSED'})}),Error('Free provider mode')])assert.equal(neverSent(error),true,String(error.cause?.code||error.message));
 for(const error of [null,undefined,Error('Offline'),TypeError('fetch failed'),Object.assign(TypeError('fetch failed'),{cause:{code:'ECONNRESET'}}),Object.assign(TypeError('fetch failed'),{cause:{code:'UND_ERR_SOCKET'}}),Object.assign(TypeError('fetch failed'),{cause:{code:'UND_ERR_HEADERS_TIMEOUT'}}),new DOMException('x','AbortError')])assert.equal(neverSent(error),false,String(error?.cause?.code||error));
 const loop=Error('x');loop.cause=loop;assert.equal(neverSent(loop),false);
});
for(const [name,error] of [['a refused connection',refused()],['the free shortcut, which blocks DeepSeek,',Error('Free provider mode')]])test(name+' is reported as DeepSeek being unavailable, not as a lost answer',async t=>{
 const f=await teamRun(t,{roles,wait:false});await f.settle();
 f.r.team.fetch=async()=>{throw error;};
 await assert.rejects(new StudioWorkers(f.r.team).call('deepseek',{phase:'builder'},f.root(),new AbortController().signal,{}),e=>{assert.equal(e.code,'connection_error');assert.equal(e.unknownOutcome,false);assert.equal(e.stopped,true);return true;});
});
test('a line that broke halfway is still an unknown outcome',async t=>{
 const f=await teamRun(t,{roles,wait:false});await f.settle();
 f.r.team.fetch=async()=>{throw Object.assign(TypeError('fetch failed'),{cause:{code:'ECONNRESET'}});};
 await assert.rejects(new StudioWorkers(f.r.team).call('deepseek',{phase:'builder'},f.root(),new AbortController().signal,{}),e=>e.unknownOutcome===true&&e.code!=='connection_error');
});
test('a build whose DeepSeek cannot be reached goes on with the others',async t=>{
 const f=await teamRun(t,{roles,worker:({agent})=>{if(agent==='deepseek')throw Object.assign(Error('no way out'),{code:'connection_error',stopped:true,unknownOutcome:false});}});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(f.calls.filter(c=>c.agent==='deepseek').length,1);
});
test('a reply refused for something that looks like a password names the file and line, and the same worker fixes it',async t=>{
 const secret='pass'+'word: "'+'x'.repeat(12)+'"';
 const f=await teamRun(t,{roles,worker:({phase,n})=>phase==='tester'&&n===1?testerReply('// first line\nconst login={'+secret+'};'):null});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);assert.equal(f.count('council'),0,'no meeting for a slip the worker can fix itself');
 const again=f.calls.filter(c=>c.phase==='tester');assert.equal(again.length,2);assert.equal(again[1].agent,'codex-personal');
 const told=again[1].problems.join(' ');assert.match(told,/app\.test\.mjs line 2/);assert.match(told,/ordinary words|not a real/i);
 assert.doesNotMatch(JSON.stringify(f.done),/x{12}/,'the value itself is kept nowhere');
});
test('a worker that keeps sending a password is replaced, and nothing of it is saved',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase})=>phase==='tester'&&agent==='codex-personal'?testerReply('const pass'+'word="'+'y'.repeat(12)+'";'):null});
 assert.ok(f.calls.filter(c=>c.phase==='tester'&&c.agent==='codex-personal').length<=3);assert.doesNotMatch(JSON.stringify(f.done),/y{12}/);
 assert.ok(['awaiting_owner','paused'].includes(f.done.status));
});
test('"Basic" plus any ordinary name is never a sign-in; a real one always is',()=>{
 const team={},real=pair=>'Basic '+Buffer.from(pair).toString('base64');
 for(const name of ['Basic tune-up','Basic Service60','Basic Maintenance2','Basic Overhaul=90','Basic TuneUp','Basic CheckUp2027','Basic Wheel/Truing1'])assert.equal(containsWorkspaceCredentials(team,'["basic", "'+name+'", 6000]'),false,name);
 for(const pair of ['user:password','a:bcdefgh','bike.shop@example.com:Tr0ub4dor&3','ü:pässwörd'])assert.equal(containsWorkspaceCredentials(team,'x "'+real(pair)+'"'),true,pair);
});
test('a number left by an ended Dev Squad and now used by another program does not block the start',{skip:process.platform!=='win32'},()=>{
 const says=name=>()=>'"'+name+'","4321","Console","1","9,000 K"';
 assert.equal(sameProgram(4321,says('explorer.exe')),false);
 assert.equal(sameProgram(4321,says('node.exe')),true);
 assert.equal(sameProgram(4321,()=>'INFO: No tasks are running'),true,'not sure means it still counts');
 assert.equal(sameProgram(4321,()=>{throw Error('blocked');}),true);
 assert.equal(sameProgram(process.pid),true,'the real list names this program');
});
