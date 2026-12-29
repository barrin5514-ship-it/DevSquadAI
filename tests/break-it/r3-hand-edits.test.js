// SIMULATION ONLY. Round 3: rough treatment of finished work and "Check my changes".
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {finished} from '../helpers/finished-build.js';

test('putting a file back exactly as it was makes the work keepable without a check',async t=>{
 const f=await finished(t);f.write('page.txt','mine');assert.ok(f.s.detail(f.id).handEdits);
 f.write('page.txt','v1');assert.equal(f.s.detail(f.id).handEdits,null);assert.equal(f.s.accept(f.id).status,'accepted');
});
test('a password typed into a file is refused in plain words and nothing starts',async t=>{
 const f=await finished(t),before=f.sent.length;f.write('page.txt',"const password='Tr0ub4dor-and-3-horses';\nconst api_key='sk-abcdefghijklmnopqrstuvwxyz123456';");
 let error;try{f.ask();}catch(e){error=e;}
 if(!error){const done=await f.settle();assert.ok(['paused','awaiting_owner'].includes(done.status));assert.ok(!JSON.stringify(done).includes('sk-abcdefghijklmnopqrstuvwxyz123456'),'the key was saved into history');return;}
 assert.ok(error.message.length<300&&!/sk-abc/.test(error.message),error.message);assert.equal(f.s.get(f.id).status,'awaiting_owner');assert.equal(f.sent.length,before);
});
test('a picture and an unusual text file changed by hand do not break the check',async t=>{
 const f=await finished(t);fs.writeFileSync(path.join(f.root,'logo.png'),Buffer.from([0x89,0x50,0x4e,0x47,0xff,0xfe,0,1]));fs.writeFileSync(path.join(f.root,'notes.txt'),Buffer.from([0xff,0xfe,0x41,0]));
 f.ask();const done=await f.settle();assert.equal(done.status,'awaiting_owner',done.state.alert);assert.equal(f.s.accept(f.id).status,'accepted');
});
test('sixty changed files are checked without failing, and the list stays short',async t=>{
 const f=await finished(t),before=f.sent.length;for(let i=0;i<60;i++)f.write('part-'+i+'.txt','x'+i);
 f.ask();const done=await f.settle();assert.equal(done.status,'awaiting_owner',done.state.alert);assert.ok(f.sent[before].handEdits.files.length<=40);assert.equal(f.sent[before].handEdits.complete,false);
});
test('changing a file again right after a check asks for another check',async t=>{
 const f=await finished(t);f.write('page.txt','one');f.ask();await f.settle();f.write('page.txt','two');
 assert.deepEqual(f.s.detail(f.id).handEdits.files.map(x=>x.path),['page.txt']);assert.throws(()=>f.s.accept(f.id));
 f.ask();const done=await f.settle();assert.equal(done.status,'awaiting_owner',done.state.alert);assert.equal(f.s.accept(f.id).status,'accepted');
});
test('undoing a checked hand edit brings the team version back and asks for a check',async t=>{
 const f=await finished(t);f.write('page.txt','mine');f.ask();await f.settle();
 const own=f.s.detail(f.id).revisions.filter(r=>r.relative_path==='page.txt').at(-1);f.s.rollback(f.id,{revisionId:own.id,confirm:true});
 assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'v1');assert.ok(f.s.detail(f.id).handEdits);
 f.ask();const done=await f.settle();assert.equal(done.status,'awaiting_owner',done.state.alert);
});
test('a file edited while the check is running leaves a way to carry on',async t=>{
 const f=await finished(t);f.write('page.txt','mine');f.onCall(phase=>{if(phase==='tester'){f.onCall(()=>{});f.write('page.txt','mine, edited during the check');}});
 f.ask();const now=await f.settle();assert.equal(now.status,'paused');
 assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'mine, edited during the check');
 f.ask();const done=await f.settle();assert.equal(done.status,'awaiting_owner',done.state.alert);
});
test('a file edited while the check is paused leaves a way to carry on',async t=>{
 const f=await finished(t);f.write('page.txt','mine');f.failAt('tester');f.ask();const now=await f.settle();assert.equal(now.status,'paused');
 f.failAt(null);f.write('page.txt','fixed it myself');f.ask();const done=await f.settle();assert.equal(done.status,'awaiting_owner',done.state.alert);
});
test('another tool holding the folder stops the check and keeps the work as it was',async t=>{
 const f=await finished(t),{signOut,signIn}=await import('../../src/services/sign-out.js');f.write('page.txt','mine');const held=signOut(f.root,{who:'Copilot',task:'testing'});assert.ok(held.ok);
 assert.throws(()=>f.ask(),/Copilot/);assert.equal(f.s.get(f.id).status,'awaiting_owner');assert.ok(f.s.detail(f.id).handEdits);
 signIn(f.root,held.claim.id);f.ask();const done=await f.settle();assert.equal(done.status,'awaiting_owner',done.state.alert);
});
test('stopping the check keeps the hand edits and can be continued',async t=>{
 const f=await finished(t);f.write('page.txt','mine');f.onCall(phase=>{if(phase==='tester'){f.onCall(()=>{});f.s.stop(f.id);}});
 f.ask();const now=await f.settle();assert.ok(['stopped','paused'].includes(now.status),now.status);assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'mine');
 f.s.retry(f.id,{requestId:crypto.randomUUID(),expectedVersion:now.version});const done=await f.settle();assert.equal(done.status,'awaiting_owner',done.state.alert);
});
test('asking for a new change after hand edits keeps them',async t=>{
 const f=await finished(t);f.write('extra.txt','mine');
 f.s.retry(f.id,{requestId:crypto.randomUUID(),expectedVersion:f.s.get(f.id).version,mode:'new',prompt:'Change the color.'});const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);assert.equal(fs.readFileSync(path.join(f.root,'extra.txt'),'utf8'),'mine');assert.equal(done.handEdits,null);
});
