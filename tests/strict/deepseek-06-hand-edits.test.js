import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {finished,check} from '../helpers/finished-build.js';

// Promise: seenHandEdits in src/services/hand-edits.js says a busy file must not stop the chat from opening, and Accept reads the files again and reports the problem.
test('D51 a busy file stops Check my changes but never the review or Accept',async t=>{
 const f=await finished(t),root=f.s.root,seen=root.call(f.s,f.done.project_id);f.write('page.txt','mine');
 const detail=f.s.detail(f.id);assert.equal(detail.status,'awaiting_owner');assert.deepEqual(detail.handEdits.files.map(x=>x.path+' '+x.change),['page.txt modified']);assert.equal(detail.state.review.decision,'approved');
 const original=root.call(f.s,f.done.project_id).fileHashes;
 seen.fileHashes=()=>{throw Object.assign(Error('busy'),{code:'EBUSY'});};
 f.s.root=id=>id===f.done.project_id?seen:root.call(f.s,id);
 try{
  assert.doesNotThrow(()=>f.s.detail(f.id));
  assert.throws(()=>f.ask(),/busy/);
  assert.equal(f.s.get(f.id).status,'awaiting_owner');
  assert.throws(()=>f.s.accept(f.id),/busy/);
  assert.equal(f.s.get(f.id).status,'awaiting_owner');
 }finally{f.s.root=root;}
 seen.fileHashes=original;
 f.ask();const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(f.s.accept(f.id).status,'accepted');
});

// Promise: hand-edits.js says a second round still names the files from the first one, and handEditNote tells the tester which files the owner changed.
test('D52 a second round of hand edits tells the team about files changed after the first check too',async t=>{
 const f=await finished(t),before=f.sent.length;
 f.write('page.txt','first');f.ask();let done=await f.settle();assert.equal(done.status,'awaiting_owner',done.state.alert);
 const first=f.sent.slice(before);assert.deepEqual(first.map(x=>x.phase),['tester','reviewer']);
 assert.deepEqual(first[0].handEdits.files,['page.txt (modified)']);
 f.write('extra.txt','second');const secondStart=f.sent.length;f.ask();done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);assert.deepEqual(f.sent.slice(secondStart).map(x=>x.phase),['tester','reviewer']);
 const told=f.sent[secondStart].handEdits;assert.deepEqual(told.files,['extra.txt (added)']);
 assert.match(told.note,/The team approved an earlier version/);assert.equal(f.s.accept(f.id).status,'accepted');
 // A first check that paused instead of finishing keeps its names for the next round.
 const g=await finished(t),start=g.sent.length;
 g.write('page.txt','first');g.failAt('tester');g.ask();let paused=await g.settle();assert.equal(paused.status,'paused');
 g.failAt(null);g.write('extra.txt','second');g.ask();const resumed=await g.settle();
 assert.equal(resumed.status,'awaiting_owner',resumed.state.alert);
 const toldAgain=g.sent.slice(start).filter(x=>x.phase==='tester').at(-1).handEdits;
 assert.deepEqual([...toldAgain.files].sort(),['extra.txt (added)','page.txt (modified)']);
 assert.equal(g.s.accept(g.id).status,'accepted');
});

// Promise: recordHandEdits says a second round still names the files from the first one, and only the first 40 names are kept.
test('D53 many rounds of hand edits keep the newest forty names and stay incomplete',async t=>{
 const f=await finished(t),before=f.sent.length;
 for(let i=0;i<45;i++)f.write('part-'+i+'.txt','x'+i);
 f.ask();const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 const last=f.sent.slice(before).find(x=>x.phase==='tester');
 assert.equal(last.handEdits.files.length,40);
 assert.equal(last.handEdits.complete,false);assert.match(last.handEdits.note,/and there may be others/);
 assert.equal(f.s.accept(f.id).status,'accepted');
});

// Safety: a hand edit removed while the check is paused must not turn the resumed check into a failure about a removed file.
test('D54 deleting a removed hand edit while the check is paused still lets the check resume',async t=>{
 const f=await finished(t);
 f.write('page.txt','mine');fs.unlinkSync(path.join(f.root,'smoke.test.mjs'));
 f.failAt('tester');f.ask();let now=await f.settle();assert.equal(now.status,'paused');
 f.failAt(null);fs.unlinkSync(path.join(f.root,'page.txt'));
 assert.deepEqual(f.s.detail(f.id).handEdits.files.map(x=>x.path+' '+x.change),['page.txt removed']);
 const before=f.sent.length;f.ask();now=await f.settle();
 assert.equal(now.status,'awaiting_owner',now.state.alert);assert.equal(fs.existsSync(path.join(f.root,'page.txt')),false);
 const lastTester=f.sent.slice(before).find(x=>x.phase==='tester');
 assert.deepEqual([...lastTester.handEdits.files].sort(),['page.txt (removed)','smoke.test.mjs (removed)']);
});

// Promise: rollback in project-studio.js refuses to undo a file that changed after its revision, so unrelated owner work is preserved.
test('D55 undoing a checked hand edit is refused once the owner edits that file again',async t=>{
 const f=await finished(t);
 f.write('page.txt','mine');f.ask();await f.settle();
 const own=f.s.detail(f.id).revisions.filter(r=>r.relative_path==='page.txt').at(-1);
 f.write('page.txt','mine, again');
 assert.throws(()=>f.s.rollback(f.id,{revisionId:own.id,confirm:true}),/changed after this revision/);
 assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'mine, again');
 assert.equal(f.s.get(f.id).status,'awaiting_owner');
});

// Safety: the worker must see the file the check actually ran against, not a version you replaced while it was busy.
test('D56 a hand edit changed during the check is not reported as a failure of the checked version',async t=>{
 const f=await finished(t);
 f.write('page.txt','mine');
 f.onCall(phase=>{if(phase==='tester'){f.onCall(()=>{});f.write('page.txt','mine, changed during check');}});
 f.setResult(o=>({...o,executed:true,passed:false,exitCode:1,count:3,failed:1,summary:'1 failed',failures:['the page text did not match']}));
 f.ask();const now=await f.settle();
 assert.notEqual(now.status,'awaiting_owner');
 assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'mine, changed during check');
 if(now.status==='paused'){
  assert.equal(now.resume.available,false);
  assert.match(now.resume.reason,/changed after the failed step/);
  assert.deepEqual(now.resume.changedFiles.map(x=>x.path+' '+x.change),['page.txt modified']);
  const before=f.sent.length;f.setResult(()=>null);f.ask();const done=await f.settle();
  assert.equal(done.status,'awaiting_owner',done.state.alert);
  assert.deepEqual(f.sent.slice(before).map(x=>x.phase),['tester','reviewer']);
  assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'mine, changed during check');
 }
});

// Safety: stopping a check after the owner already sent it should still leave a way to continue, not a dead end or a silent stop.
test('D57 stopping a check while the Reviewer runs can still be continued',async t=>{
 const f=await finished(t);
 f.write('page.txt','mine');
 f.onCall(phase=>{if(phase==='reviewer'){f.onCall(()=>{});f.s.stop(f.id);}});
 f.ask();const now=await f.settle();
 assert.ok(['stopped','paused'].includes(now.status),now.status);
 assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'mine');
 if(now.status==='stopped')assert.equal(now.resume.available,true,now.resume.reason);
 f.s.retry(f.id,{requestId:crypto.randomUUID(),expectedVersion:now.version});const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
});

// Promise: the existing Retry tests require a repeated Retry with the same request id to be refused with a plain 409 while the work runs and after it has finished.
test('D58 a repeated Retry with the same request id is refused while the check runs and after it finished, and changes nothing',async t=>{
 const f=await finished(t),before=f.sent.length;
 f.write('page.txt','mine');f.failAt('tester');f.ask();const now=await f.settle();assert.equal(now.status,'paused');
 f.failAt(null);const requestId=crypto.randomUUID(),version=f.s.get(f.id).version;
 let during=null;
 f.onCall(phase=>{if(phase==='tester'&&!during){try{f.s.retry(f.id,{requestId,expectedVersion:version});during='accepted';}catch(error){during=error;}}});
 f.s.retry(f.id,{requestId,expectedVersion:version});
 const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.ok(during,'the second press was never made while the check ran');
 assert.ok(during instanceof Error,'the second press was accepted while the check ran');
 assert.equal(during.status,409);
 assert.match(during.message,/Retry is allowed only after a failed or unknown attempt/);
 assert.equal(f.sent.slice(before).filter(x=>x.phase==='tester').length,2);
 assert.equal(f.sent.slice(before).filter(x=>x.phase==='reviewer').length,1);
 const records=f.r.db.prepare('SELECT status FROM studio_retry_requests WHERE request_id=?').all(requestId);
 assert.equal(records.length,1);assert.equal(records[0].status,'accepted');
 const after=f.s.get(f.id);
 assert.throws(()=>f.s.retry(f.id,{requestId,expectedVersion:version}),/Retry is allowed only after a failed or unknown attempt/);
 const unchanged=f.s.get(f.id);
 assert.equal(unchanged.status,'awaiting_owner');assert.equal(unchanged.version,after.version);assert.equal(unchanged.request_id,after.request_id);
 assert.equal(f.sent.slice(before).filter(x=>x.phase==='tester').length,2);
 assert.equal(f.r.db.prepare('SELECT count(*) n FROM studio_retry_requests WHERE request_id=?').get(requestId).n,1);
 assert.equal(f.s.accept(f.id).status,'accepted');
});

// Promise: recordHandEdits says the owner's version is in the project history so Undo treats it as saved work, and the worker question in hand-edits.js says only tests the change affects should be updated.
test('D59 a hand edit that breaks a test is fixed by the team: the team is still told the file was changed by hand',async t=>{
 const f=await finished(t),before=f.sent.length;
 f.write('page.txt','broken');
 f.setResult(o=>{
  if(o.builderSmoke)return null;
  const file=fs.readFileSync(path.join(f.root,'page.txt'),'utf8');
  if(file==='broken')return {...o,executed:true,passed:false,exitCode:1,count:3,failed:1,summary:'1 failed',failures:['the page is broken']};
  return null;
 });
 f.ask();const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.deepEqual(f.sent.slice(before).map(x=>x.phase),['tester','builder','tester','reviewer']);
 for(const x of f.sent.slice(before).filter(x=>x.phase==='tester')){
  assert.ok(x.handEdits,x.phase+' lost the hand-edit note');
  assert.deepEqual(x.handEdits.files,['page.txt (modified)']);
  assert.match(x.handEdits.note,/Test what the change affects/);
 }
 for(const x of f.sent.slice(before).filter(x=>x.phase==='reviewer')){
  assert.deepEqual(x.handEdits.files,['page.txt (modified)']);
  assert.match(x.handEdits.note,/Do not assume the change is right/);
 }
 const own=f.r.db.prepare("SELECT next_content FROM studio_revisions WHERE chat_id=? AND relative_path='page.txt' ORDER BY rowid DESC LIMIT 1").get(f.id);
 assert.match(own.next_content,/^v\d+$/);
 assert.equal(f.s.accept(f.id).status,'accepted');
});

// Safety: the owner should be told that carrying on pauses over a file they changed by hand, and the fresh check should get that latest file.
test('D60 a resume after the owner changed a file by hand pauses with the difference listed, and a fresh check proceeds',async t=>{
 const f=await finished(t);
 f.write('page.txt','mine');f.failAt('tester');f.ask();const now=await f.settle();assert.equal(now.status,'paused');
 f.failAt(null);f.write('page.txt','mine, fixed myself');f.write('extra.txt','new');
 assert.throws(()=>f.s.retry(f.id,{requestId:crypto.randomUUID(),expectedVersion:now.version}),/changed after the failed step/);
 const fresh=f.s.detail(f.id).handEdits;assert.deepEqual(fresh.files.map(x=>x.path+' '+x.change).sort(),['extra.txt added','page.txt modified']);
 const before=f.sent.length;f.ask();const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 const latest=f.sent.slice(before).find(x=>x.phase==='tester');assert.deepEqual([...latest.handEdits.files].sort(),['extra.txt (added)','page.txt (modified)']);
 assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'mine, fixed myself');
 assert.equal(f.s.accept(f.id).status,'accepted');
});
