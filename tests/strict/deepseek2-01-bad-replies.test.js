import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {teamRun,good} from '../helpers/team-run.js';

// The default team: DeepSeek builds, Codex Personal tests, Claude Code reviews.
const roles={builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'};
// A Tester that answers with prose and no files: the exact shape that got stuck.
const prose={report:'Already verified by the builder phase. No additional tests needed.',files:[]};

// Promise: a Tester that keeps returning no files must not loop forever; the
// run ends paused with a true reason and a working next step (Retry), and no
// paid Builder is called again for no reason. (studio-independence.js
// independentTestFiles; project-studio.js driveAttempt tester branch.)
test('F001 a Tester that repeatedly returns no files pauses with a true reason and Retry works',async t=>{
 let back=false;
 const f=await teamRun(t,{roles,available:['deepseek','claude-code'],worker:({phase})=>{
  if(phase==='tester'&&!back)return prose;
 }});
 assert.equal(f.done.status,'paused');
 assert.match(f.done.state.alert,/no independent tests|no usable tests/i);
 assert.match(f.done.state.alert,/Team|Retry/);
 // Builder ran once; Tester ran and was asked again; Reviewer never ran.
 assert.equal(f.count('builder'),1,'the finished Builder is not called again');
 assert.equal(f.count('reviewer'),0);
 assert.ok(f.count('tester')>=1);
 // The saved checkpoint is intact and the owner has a working Retry.
 assert.equal(f.done.resume.available,true);
 assert.equal(f.done.resume.phase,'tester');
 back=true;
 const done=await f.retry();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(f.count('builder'),1,'saved work is not built again');
});

// Promise: a Tester that returns implementation files is refused; the
// implementation is not overwritten and the run pauses truthfully.
// (studio-independence.js independentTestFiles.)
test('F002 a Tester that returns implementation files is refused and the app is not changed',async t=>{
 const f=await teamRun(t,{roles,available:['deepseek','claude-code'],worker:({agent,phase})=>{
  if(phase==='tester'&&agent==='codex-personal')return {report:'Fixed it.',files:[{path:'page.txt',content:'hacked'}]};
 }});
 assert.equal(f.done.status,'paused');
 assert.match(f.done.state.alert,/asked twice and still sent no usable tests/i);
 // The second call was told the exact reason: the Tester may not change the implementation.
 const second=f.calls.filter(c=>c.phase==='tester'&&c.agent==='codex-personal')[1];
 assert.match(second.problems.join(' '),/not change the implementation|independent test files/i);
 const page=fs.readFileSync(path.join(f.root(),'page.txt'),'utf8');
 assert.equal(page,'ready 1','implementation was not overwritten by the Tester');
 assert.equal(f.count('builder'),1);
});

// Promise: a Tester that returns the Builder's own unchanged test file is not
// accepted as independent evidence. (studio-independence.js independentTestFiles
// "Unchanged Builder tests are insufficient".)
test('F003 a Tester that returns an unchanged Builder test file is not accepted as independent',async t=>{
 const f=await teamRun(t,{roles,available:['deepseek','claude-code'],worker:({agent,phase})=>{
  if(phase==='tester'&&agent==='codex-personal')return {report:'Tested.',files:[{path:'smoke.test.mjs',content:'// smoke'}]};
 }});
 assert.equal(f.done.status,'paused');
 assert.match(f.done.state.alert,/asked twice and still sent no usable tests/i);
 const second=f.calls.filter(c=>c.phase==='tester'&&c.agent==='codex-personal')[1];
 assert.match(second.problems.join(' '),/no new or changed independent tests|no independent tests/i);
 assert.equal(f.count('builder'),1);
});

// Promise: a Tester that returns a good reply after two useless ones is used;
// the run finishes awaiting_owner, and the replacement Tester takes over after
// TWO tries of codex-personal (count 2 for codex-personal, count 1 for the next).
test('F004 a Tester that returns a good reply after two useless ones finishes the build',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase,n})=>{
  if(phase==='tester'&&agent==='codex-personal'&&n<=2)return prose;
 }});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.done.state.review.decision,'approved');
 assert.equal(f.count('tester','codex-personal'),2);
 assert.equal(f.count('tester','claude-code'),1);
 assert.equal(f.count('builder'),1,'Builder was not re-called');
});

// Promise: a Reviewer that keeps requesting changes without naming a finding is
// asked again (bounded), then pauses with a true reason; the Builder is not
// called in a circle. (project-studio.js askAgain / review_needs_specific_finding.)
test('F005 a Reviewer that requests changes without findings is asked again then pauses',async t=>{
 const f=await teamRun(t,{roles,worker:({phase,p})=>{
  if(phase==='reviewer')return {report:'Reviewed.',files:[],review:{...p.reviewBinding,decision:'changes_requested',summary:'Reviewed.',findings:[]}};
 }});
 assert.equal(f.done.status,'paused');
 assert.match(f.done.state.alert,/without a specific finding|naming a problem/i);
 // Builder ran once; Reviewer was asked again but never triggered a Builder repair.
 assert.equal(f.count('builder'),1);
 assert.ok(f.count('reviewer')>=1);
});

// Promise: a Reviewer that returns a review not matching the current files and
// test evidence is refused; when only claude-code sends a stale review, another
// able worker reviews and the run ends awaiting_owner with a different Reviewer,
// and the stale review was never saved as the result.
test('F006 a Reviewer whose review does not match the current evidence is refused',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase,p})=>{
  if(phase==='reviewer'&&agent==='claude-code')return {report:'Reviewed.',files:[],review:{...p.reviewBinding,artifactHash:'0'.repeat(64),decision:'approved',summary:'Reviewed.',findings:[]}};
 }});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.notEqual(f.done.state.roles.reviewer,'claude-code','a different Reviewer took over');
 assert.notEqual(f.done.state.review?.artifactHash,'0'.repeat(64),'the stale review was never saved as the result');
 assert.equal(f.done.state.review.decision,'approved');
});

// Promise: a Tester that is out of usage is replaced at once (count 1 for it),
// the role in f.done.state.roles changes, and the build finishes; the Builder
// is not re-called.
test('F007 a usage limit during the Tester step is recovered and the build finishes',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase,n})=>{
  if(phase==='tester'&&agent==='codex-personal'&&n===1)throw {code:'usage_limit',stopped:true,writeAccessEnded:true};
 }});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.count('builder'),1,'Builder was not re-called');
 assert.equal(f.count('tester','codex-personal'),1);
 assert.notEqual(f.done.state.roles.tester,'codex-personal','the Tester role changed');
});

// Promise: a Reviewer that is out of usage is replaced at once (count 1 for it),
// the role in f.done.state.roles changes, and the build finishes; the Tester is
// not re-called. (project-studio.js driveAttempt reviewer branch.)
test('F008 a usage limit during the Reviewer step is recovered and the build finishes',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase,n})=>{
  if(phase==='reviewer'&&agent==='claude-code'&&n===1)throw {code:'usage_limit',stopped:true,writeAccessEnded:true};
 }});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.count('tester'),1,'Tester was not re-called');
 assert.equal(f.count('reviewer','claude-code'),1);
 assert.notEqual(f.done.state.roles.reviewer,'claude-code','the Reviewer role changed');
});

// Promise: a Tester that returns a very long reply with Windows line endings and
// capitalised/backslash paths is still handled; the run finishes and the saved
// test file is on disk. (project-files.js path normalisation; driveAttempt.)
test('F009 a Tester reply with long prose, CRLF and odd paths is handled',async t=>{
 const long='x'.repeat(5000);
 const f=await teamRun(t,{roles,worker:({agent,phase})=>{
  if(phase==='tester'&&agent==='codex-personal')return {report:long,methodEvidence:{testPlan:'Check page',failureCheck:'failure',securityCheck:'security'},
   files:[{path:'Verification\\\\App.test.mjs',content:'// independent\r\nassert.ok(true)\r\n'}]};
 }});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 const saved=f.s.root(f.projectId).list().find(p=>/app\.test\.mjs$/i.test(p));
 assert.ok(saved,'test file was saved on disk');
});

// Promise: a Tester that times out is replaced at once (count 1 for it), the
// role in f.done.state.roles changes, and the build finishes; the Builder is
// not re-called.
test('F010 a timeout during the Tester step is recovered and the build finishes',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase,n})=>{
  if(phase==='tester'&&agent==='codex-personal'&&n===1)throw {code:'timeout',stopped:true,writeAccessEnded:true};
 }});
 assert.equal(f.done.status,'awaiting_owner',f.done.state.alert);
 assert.equal(f.count('builder'),1,'Builder was not re-called');
 assert.equal(f.count('tester','codex-personal'),1);
 assert.notEqual(f.done.state.roles.tester,'codex-personal','the Tester role changed');
});
