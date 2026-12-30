import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ProjectFiles, hashText} from '../../src/services/project-files.js';

function repo(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'strict2-files-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return {root,repo:new ProjectFiles(root)};
}

// Promise: project-files.js snapshot() skips files over maxBytes and reports truncated, never returning a partial file.
test('F111 snapshot omits a large file whole and keeps the smaller files that fit',t=>{
 const {root,repo:r}=repo(t);
 fs.writeFileSync(path.join(root,'small.txt'),'hello');
 fs.writeFileSync(path.join(root,'big.txt'),Buffer.alloc(20000,97));
 const snap=r.snapshot(14000);
 assert.equal(snap.truncated,true);
 assert.deepEqual(snap.files.map(f=>f.path),['small.txt']);
 assert.equal(snap.files[0].content,'hello');
 assert.equal(fs.statSync(path.join(root,'big.txt')).size,20000);
});

// Promise: project-files.js read() refuses files over the safe read limit with 413 and leaves them untouched.
test('F112 read refuses an oversized file and does not truncate it on disk',t=>{
 const {root,repo:r}=repo(t);
 const file=path.join(root,'huge.bin');
 fs.writeFileSync(file,Buffer.alloc(300000,7));
 assert.throws(()=>r.read('huge.bin',128000),e=>e.status===413);
 assert.equal(fs.statSync(file).size,300000);
 assert.equal(fs.readFileSync(file)[0],7);
});

// Promise: project-files.js resolve() rejects backslashes, capitals are allowed, and Windows line endings survive a round trip.
test('F113 Windows line endings and capitalised paths round-trip through changes and apply',t=>{
 const {root,repo:r}=repo(t);
 const name='Src/Components/BookingPage.JSX';
 const content='line one\r\nline two\r\n';
 const [change]=r.changes([{path:name,content}]);
 r.apply(change);
 assert.equal(fs.readFileSync(path.join(root,'Src','Components','BookingPage.JSX'),'utf8'),content);
 assert.equal(r.read(name,1000).toString(),content);
 assert.throws(()=>r.resolve('Src\\Components\\BookingPage.JSX'),e=>e.status===403);
});

// Promise: project-files.js changes() rejects a patch that repeats the same path in different case.
test('F114 a patch naming the same file twice in different case is refused',t=>{
 const {repo:r}=repo(t);
 assert.throws(()=>r.changes([
  {path:'Readme.md',content:'a'},
  {path:'readme.md',content:'b'},
 ]),e=>e.status===422);
});

// Promise: project-files.js apply() refuses to overwrite a file that changed since the worker read it, preserving the newer content.
test('F115 a file changed during a build is not overwritten by a stale patch',t=>{
 const {root,repo:r}=repo(t);
 const file=path.join(root,'app.js');
 fs.writeFileSync(file,'original');
 const [change]=r.changes([{path:'app.js',content:'worker version'}]);
 fs.writeFileSync(file,'owner edited this');
 assert.throws(()=>r.apply(change),e=>e.status===409);
 assert.equal(fs.readFileSync(file,'utf8'),'owner edited this');
});

// Promise: project-files.js undo() restores the previous content only when the file has not changed again.
test('F116 undo restores the previous text and refuses after a later edit',t=>{
 const {root,repo:r}=repo(t);
 const file=path.join(root,'notes.txt');
 fs.writeFileSync(file,'before');
 const [change]=r.changes([{path:'notes.txt',content:'after'}]);
 r.apply(change);
 assert.equal(fs.readFileSync(file,'utf8'),'after');
 r.undo(change);
 assert.equal(fs.readFileSync(file,'utf8'),'before');
 r.apply(change);
 fs.writeFileSync(file,'someone else');
 assert.throws(()=>r.undo(change),e=>e.status===409);
 assert.equal(fs.readFileSync(file,'utf8'),'someone else');
});

// Promise: project-files.js list() and snapshot() leave out private and secret-named files.
test('F117 secret and credential files are never listed or snapshotted',t=>{
 const {root,repo:r}=repo(t);
 fs.writeFileSync(path.join(root,'app.js'),'export const x=1;');
 fs.writeFileSync(path.join(root,'.env'),'SECRET=1');
 fs.writeFileSync(path.join(root,'credentials.json'),'{}');
 fs.writeFileSync(path.join(root,'server.key'),'key');
 fs.writeFileSync(path.join(root,'webhook-out.json'),'{}');
 const listed=r.list();
 assert.deepEqual(listed,['app.js']);
 const snap=r.snapshot();
 assert.deepEqual(snap.files.map(f=>f.path),['app.js']);
});

// Promise: project-files.js resolve() rejects odd names ending in a dot or space and reserved Windows device names.
test('F118 odd names with trailing dot, space or reserved device names are refused',t=>{
 const {repo:r}=repo(t);
 for(const bad of ['odd. ','trailing.','con','CON.txt','nul','aux.js','com1','lpt9.log']){
  assert.throws(()=>r.resolve(bad),e=>e.status===403,bad);
 }
});

// Promise: project-files.js changes() refuses a patch over 256000 bytes and leaves existing files intact.
test('F119 an oversized patch is refused without touching the project',t=>{
 const {root,repo:r}=repo(t);
 const file=path.join(root,'keep.txt');
 fs.writeFileSync(file,'keep me');
 assert.throws(()=>r.changes([{path:'keep.txt',content:'x'.repeat(256001)}]),e=>e.status===422);
 assert.equal(fs.readFileSync(file,'utf8'),'keep me');
});

// Promise: project-files.js fingerprint() changes when any file changes, so a build can tell the project moved.
test('F120 fingerprint changes when a file is edited and matches when nothing changed',t=>{
 const {root,repo:r}=repo(t);
 fs.writeFileSync(path.join(root,'a.js'),'one');
 const first=r.fingerprint();
 assert.equal(r.fingerprint(),first);
 fs.writeFileSync(path.join(root,'a.js'),'two');
 assert.notEqual(r.fingerprint(),first);
 assert.equal(r.fingerprint(),hashText(JSON.stringify(r.fileHashes())));
});
