// SIMULATED workers only. Each case is something real AI workers did, after
// which they behaved again. The build must then finish without the owner.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {faultLab,broken} from './helpers/fault-lab.js';
import {councilEvidence} from '../src/services/studio-repair-council.js';
import {independentTestFiles} from '../src/services/studio-independence.js';
import {parseDemoCli} from '../src/services/demo-workers.js';

const windows={skip:process.platform!=='win32'},task='Build a simple one-page tip calculator with a friendly message for a negative amount.';
const many=(name,n)=>Array(n).fill(name);
async function lab(t,script,extra={}){const f=await faultLab({script,task,...extra});t.after(()=>f.close());const result=await f.run();assert.deepEqual(broken(result),[]);return {f,result};}
const finished=r=>assert.equal(r.status,'awaiting_owner',r.alert);

test('complete files without a summary are kept instead of thrown away',windows,async t=>{
 for(const name of ['noReport','blankReport','reportObject']){const {f,result}=await lab(t,{builder:[name]});finished(result);assert.equal(result.repairs,0,name);assert.deepEqual(f.log,['builder: '+name,'smoke: pass','tester','tests: pass','reviewer']);}
});
test('a command-line worker reply without a summary is kept, but only for studio work',()=>{
 const raw=JSON.stringify({type:'result',subtype:'success',is_error:false,result:JSON.stringify({files:[{path:'a.js',content:'1'}],review:null}),usage:{}});
 const reply=parseDemoCli('claude',raw,65536,{allowContext:true});assert.equal(reply.files.length,1);assert.match(reply.report,/no summary/i);
 assert.throws(()=>parseDemoCli('claude',raw));
});
test('a repair group that disagrees hands the recorded findings to the Builder',windows,async t=>{
 const {f,result}=await lab(t,{tests:['fail'],council:many('disagree',4)});finished(result);assert.equal(result.repairs,1);
 const round=f.studio().detail(f.chatId()).events.find(e=>e.kind==='repair_council_result').content;
 assert.equal(round.outcome,'findings_only');assert.equal(round.reason,'disagreement');assert.ok(round.correctionRequestId);
 const told=f.sent.filter(p=>p.phase==='builder').at(-1).problems.join('\n');
 assert.match(told,/failure check/);assert.match(told,/10\.07/);assert.match(told,/A different cause seen by/);assert.doesNotMatch(told,/council plan/i);
});
test('a repair group with no usable answers still leads to a repair',windows,async t=>{
 const {f,result}=await lab(t,{tests:['fail'],council:many('emptyAnswer',3)});finished(result);
 assert.equal(f.studio().detail(f.chatId()).events.find(e=>e.kind==='repair_council_result').content.reason,'missing_quorum');
});
test('when the Tester itself failed, the Tester is asked again and the Builder is left alone',windows,async t=>{
 const {f,result}=await lab(t,{tester:['garbled'],council:many('disagree',4)});finished(result);
 assert.equal(f.log.filter(x=>x.startsWith('builder')).length,1);assert.equal(f.log.filter(x=>x.startsWith('tester')).length,2);
});
test('a problem that never goes away still stops as stuck when the group keeps disagreeing',windows,async t=>{
 const {result}=await lab(t,{tests:many('fail',40),council:many('disagree',200)});assert.equal(result.status,'paused');assert.match(result.alert,/STUCK/);assert.ok(result.calls<40);
});
test('the repair group reads the failing check and what the Tester reported',windows,async t=>{
 const {f,result}=await lab(t,{tests:['fail']});finished(result);
 const run=f.studio().executions.list(f.chatId()).find(e=>e.phase==='tests'&&e.evidence.failureEvidence);
 assert.match(run.evidence.failureEvidence.tests.detail,/expected '\$10\.08', actual '\$10\.07'/);assert.match(run.evidence.failureEvidence.tests.testerReport,/Simulated Tester/);
});
test('missing labels do not cancel a diagnosis that explains the cause and the fix',()=>{
 const v=councilEvidence({cause:'parseCents loses the minus sign.',fix:'Check the sign first.'});
 assert.equal(v.causeKey,'parsecents-loses-the-minus-sign');assert.equal(v.fixKey,'check-the-sign-first');assert.equal(v.confidence,'low');
 assert.equal(councilEvidence({causeKey:'a-b',fix:'x'}).cause,undefined);assert.equal(councilEvidence(null),null);
});
test('a Tester who keeps its own unchanged tests may run them again after a repair',windows,async t=>{
 const {f,result}=await lab(t,{tests:['fail'],tester:[null,'noFiles']});finished(result);assert.equal(result.repairs,1);assert.equal(f.log.at(-1),'reviewer');
});
test('a Tester cannot reuse tests that changed, belong to someone else or never existed',()=>{
 const repo={fileHashes:()=>[['verification/a.test.js','h1']],changes:()=>[]},prior={tester:'claude-code',executionId:'old',files:[{path:'verification/a.test.js',hash:'h1'}]};
 assert.deepEqual(independentTestFiles(repo,[],'claude-code','new',prior),{tester:'claude-code',executionId:'new',files:prior.files});
 for(const [who,saved] of [['deepseek',prior],['claude-code',null],['claude-code',{...prior,files:[{path:'verification/a.test.js',hash:'h2'}]}],['claude-code',{...prior,files:[]}]])
  assert.throws(()=>independentTestFiles(repo,[],who,'new',saved),/no independent tests/);
});
test('a short rate limit is waited out and the same worker continues',windows,async t=>{
 const {f,result}=await lab(t,{builder:['rateLimited','rateLimited']});finished(result);assert.equal(result.repairs,0);
 const waits=f.studio().detail(f.chatId()).events.filter(e=>e.kind==='rate_limit_wait');assert.equal(waits.length,2);assert.match(waits[0].content.alert,/busy/i);
});
test('a rate limit that never ends pauses with a reason, and Stop works during the wait',windows,async t=>{
 const {result}=await lab(t,{builder:many('rateLimited',40)});assert.equal(result.status,'paused');assert.match(result.alert,/rate limit/i);assert.ok(result.calls<=4);
 const slow=await faultLab({script:{builder:many('rateLimited',9)},task,retryAfter:30});t.after(()=>slow.close());
 const run=slow.run(),until=Date.now()+15000;while(Date.now()<until&&!(slow.chatId()&&slow.studio().detail(slow.chatId()).events.some(e=>e.kind==='rate_limit_wait')))await new Promise(r=>setTimeout(r,20));
 const at=Date.now();slow.studio().stop(slow.chatId());const stopped=await run;assert.equal(stopped.status,'stopped');assert.ok(Date.now()-at<5000);assert.equal(stopped.calls,1);
});
test('a Builder that describes its check is asked for the exact test name',windows,async t=>{
 const {f,result}=await lab(t,{builder:['vagueCheckName']});finished(result);
 assert.match(f.sent.filter(p=>p.phase==='builder')[1].problems.join('\n'),/builder smoke/);
});
test('a Reviewer who twice forgets to say what is wrong is asked once more',windows,async t=>{
 const {f,result}=await lab(t,{reviewer:['rejectWithoutReason','rejectWithoutReason']});finished(result);assert.equal(f.log.filter(x=>x.startsWith('builder')).length,1);
});
test('a Tester who switches to the other login of the same AI may run its own tests again',()=>{
 const file={path:'verification/a.test.js',hash:'h1'},repo={fileHashes:()=>[[file.path,file.hash]],changes:()=>[{path:file.path,before:'h1',after:'h1'}]},prior={tester:'codex-personal',executionId:'old',files:[file]};
 for(const files of [[],[{path:file.path,content:'same'}]])assert.deepEqual(independentTestFiles(repo,files,'codex-school','new',prior),{tester:'codex-school',executionId:'new',files:[file]});
 assert.throws(()=>independentTestFiles(repo,[{path:file.path,content:'same'}],'claude-code','new',prior),/no new or changed/);
});
test('a small job whose Builder check failed or never ran goes back to the Builder before review',windows,async t=>{
 for(const script of [{smoke:['fail']},{smoke:['hang']},{builder:['noEvidence']}]){const {f,result}=await lab(t,script);finished(result);
  assert.equal(f.log.filter(x=>x.startsWith('reviewer')).length,1);assert.ok(f.log.indexOf('smoke: pass')>=0,f.log.join(' > '));}
});
test('a check that hangs twice gets a real repair, never a pause that claims the group is still working',windows,async t=>{
 const {f,result}=await lab(t,{smoke:['hang','hang']});finished(result);assert.ok(f.log.includes('council_synthesis'));
});
test('Rebuild after a lost connection accepts the same Tester\'s unchanged tests',windows,async t=>{
 const {f,result}=await lab(t,{tests:['fail'],builder:[null,'dropped']});assert.equal(result.status,'paused');
 const after=await f.rebuild();assert.deepEqual(broken(after),[]);finished(after);
});
test('a new problem every time with a group that never agrees still stops, so it cannot run up calls forever',windows,async t=>{
 const cycle=['garbled','filesMissing','outsidePath','passwordInCode','fileTextMissing'],bad=Array.from({length:60},(_,i)=>cycle[i%5]);
 const {f,result}=await lab(t,{builder:bad,council:many('emptyAnswer',300)},{maxCalls:200});
 assert.equal(result.status,'paused');assert.match(result.alert,/without agreeing/);
 assert.equal(f.studio().detail(f.chatId()).events.filter(e=>e.kind==='repair_council_result'&&e.content.outcome==='findings_only').length,8);
 const after=await f.retry();assert.deepEqual(broken(after),[]);finished(after);
});
