import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {finished,check} from '../helpers/finished-build.js';

// Promise: hand-edits.js handEdits()/recordHandEdits() — a second round of hand edits
// after a first check must name only the new changes, keep the earlier list, and
// still let the owner Accept the result.
test('F071 a second round of hand edits after a check names only the new change and Accept still works',async t=>{
 const f=await finished(t);
 f.write('page.txt','first edit');
 const firstSeen=f.s.detail(f.id).handEdits;
 assert.deepEqual(firstSeen.files.map(x=>x.path+' '+x.change),['page.txt modified']);
 f.ask();let done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.handEdits,null);
 assert.deepEqual(f.sent.at(-1).handEdits.files,['page.txt (modified)']);
 const before=f.sent.length;
 f.write('page.txt','second edit');
 f.write('extra.txt','added later');
 const seen=f.s.detail(f.id).handEdits;
 assert.deepEqual(seen.files.map(x=>x.path+' '+x.change),['extra.txt added','page.txt modified']);
 f.ask();done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 const later=f.sent.slice(before);
 assert.deepEqual(later.map(x=>x.phase),['tester','reviewer']);
 for(const x of later){
  assert.deepEqual(x.handEdits.files,['extra.txt (added)','page.txt (modified)']);
 }
 assert.equal(done.state.handEdits,null,'an approved round is closed');
 assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'second edit');
 assert.equal(f.s.accept(f.id).status,'accepted');
});

// Promise: hand-edits.js recordHandEdits() — the owner's hand edits become saved
// revisions, so Undo restores the owner's own text and not the team's old version.
test('F072 undo after a check restores the owner hand edit, not the team version',async t=>{
 const f=await finished(t);
 f.write('page.txt','owner text');
 f.ask();const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 const rev=f.r.db.prepare("SELECT id,previous_content,next_content FROM studio_revisions WHERE chat_id=? AND relative_path='page.txt' ORDER BY rowid DESC LIMIT 1").get(f.id);
 assert.equal(rev.next_content,'owner text');
 assert.equal(rev.previous_content,'v1');
 const result=f.s.rollback(f.id,{revisionId:rev.id,confirm:true});
 assert.equal(result.restored,true);
 assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'v1');
});

// Promise: project-studio.js retry() — a check of hand edits must not redo the
// Builder's work; the Builder is not called again for a check.
test('F073 checking hand edits never calls the Builder again',async t=>{
 const f=await finished(t);
 const builderCalls=f.sent.filter(x=>x.phase==='builder').length;
 f.write('page.txt','mine');
 f.ask();const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(f.sent.filter(x=>x.phase==='builder').length,builderCalls);
 assert.deepEqual(f.sent.slice(-2).map(x=>x.phase),['tester','reviewer']);
});

// Promise: project-studio.js retry() — a check is refused while a check is
// already running, and a double press of the same request starts only one check.
test('F074 a second check request while a check is running is refused and a repeat press is safe',async t=>{
 const f=await finished(t);
 f.write('page.txt','mine');
 const requestId=crypto.randomUUID();
 f.ask({requestId});
 assert.throws(()=>f.ask(),/running|active|changed/i);
 await f.settle();
 const after=f.sent.length;
 // Same request id again after the check finished: no new worker calls.
 f.ask({requestId});
 await f.settle();
 assert.equal(f.sent.length,after);
});

// Promise: project-studio.js retry() — a check of hand edits that fails in the
// Tester can be retried, and the retry does not lose the owner's file.
test('F075 a check that fails in the Tester can be retried without losing the hand edit',async t=>{
 const f=await finished(t);
 f.write('page.txt','mine');
 f.failAt('tester');
 f.ask();
 let now=await f.settle();
 assert.equal(now.status,'paused');
 assert.equal(now.resume.available,true,now.resume.reason);
 assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'mine');
 f.failAt(null);
 f.s.retry(f.id,{requestId:crypto.randomUUID(),expectedVersion:now.version});
 now=await f.settle();
 assert.equal(now.status,'awaiting_owner',now.state.alert);
 assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'mine');
});

// Promise: hand-edits.js handEdits() — a file removed by hand is reported as
// removed and is not silently restored by the check.
test('F076 a file removed by hand is reported as removed and stays removed after the check',async t=>{
 const f=await finished(t);
 fs.unlinkSync(path.join(f.root,'smoke.test.mjs'));
 const seen=f.s.detail(f.id).handEdits;
 assert.deepEqual(seen.files.map(x=>x.path+' '+x.change),['smoke.test.mjs removed']);
 const before=f.sent.length;
 f.ask();
 const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(fs.existsSync(path.join(f.root,'smoke.test.mjs')),false);
 const tester=f.sent.slice(before).find(x=>x.phase==='tester');
 assert.deepEqual(tester.handEdits.files,['smoke.test.mjs (removed)']);
});

// Promise: hand-edits.js handEdits() — a file added by hand is reported as added
// and is included in the tests the Tester runs.
test('F077 a file added by hand is reported as added and its tests are run',async t=>{
 const f=await finished(t);
 f.write('extra.test.mjs','// my own test');
 const seen=f.s.detail(f.id).handEdits;
 assert.deepEqual(seen.files.map(x=>x.path+' '+x.change),['extra.test.mjs added']);
 const before=f.sent.length;
 f.ask();
 const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.ok(f.ran.at(-1).testFiles.includes('extra.test.mjs'));
 const tester=f.sent.slice(before).find(x=>x.phase==='tester');
 assert.deepEqual(tester.handEdits.files,['extra.test.mjs (added)']);
});

// Promise: hand-edits.js handEdits() — a file modified by hand is reported as
// modified and the Tester is told about it.
test('F078 a file modified by hand is reported as modified and the Tester is told',async t=>{
 const f=await finished(t);
 f.write('page.txt','changed by owner');
 const seen=f.s.detail(f.id).handEdits;
 assert.deepEqual(seen.files.map(x=>x.path+' '+x.change),['page.txt modified']);
 const before=f.sent.length;
 f.ask();
 const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 const tester=f.sent.slice(before).find(x=>x.phase==='tester');
 assert.deepEqual(tester.handEdits.files,['page.txt (modified)']);
 assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'changed by owner');
});

// Promise: hand-edits.js handEdits() — when nothing changed since the last
// approval, a check is refused and no worker is called.
test('F079 a check with no hand edits is refused and calls no worker',async t=>{
 const f=await finished(t);
 const before=f.sent.length;
 assert.throws(()=>f.ask(),/nothing has changed/i);
 assert.equal(f.sent.length,before);
});

// Promise: hand-edits.js handEdits() — a hand edit that breaks a test sends the
// work back to the Builder, the Builder is told which file the owner changed,
// the owner's text is kept in the revision history, and the final tests pass.
test('F080 a hand edit that breaks a test goes back to the Builder and the owner file is kept',async t=>{
 const f=await finished(t);
 f.write('page.txt','broken');
 const before=f.sent.length;
 f.setResult(o=>!o.builderSmoke&&fs.readFileSync(path.join(f.root,'page.txt'),'utf8')==='broken'?{executed:true,passed:false,exitCode:1,count:3,failed:1,summary:'1 failed',failures:['the page is broken']}:null);
 f.ask();
 const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 const later=f.sent.slice(before);
 assert.deepEqual(later.map(x=>x.phase),['tester','builder','tester','reviewer']);
 const builder=later.find(x=>x.phase==='builder');
 assert.ok(builder.handEdits,'the Builder must be told about the hand edit');
 assert.ok(builder.handEdits.files.includes('page.txt (modified)'));
 const rev=f.r.db.prepare("SELECT previous_content,next_content FROM studio_revisions WHERE chat_id=? AND relative_path='page.txt' AND next_content='broken' ORDER BY rowid DESC LIMIT 1").get(f.id);
 assert.ok(rev,'the owner text must be kept as a revision');
 assert.equal(rev.next_content,'broken');
 assert.equal(done.state.tests.passed,true);
});
