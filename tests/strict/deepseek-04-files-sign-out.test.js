import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ProjectFiles} from '../../src/services/project-files.js';
import {signOut,readSignOut,clearEntry} from '../../src/services/sign-out.js';

const script=fileURLToPath(new URL('../../scripts/sign-out.js',import.meta.url));
const cli=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',windowsHide:true});
const folder=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'strict-signout-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
const applied=(repo,file,content)=>repo.apply(repo.changes([{path:file,content}])[0]);

// Promise: readSignOut comment "A damaged entry still means someone took the folder."
test('D31 a damaged or wrong-shaped sign-out entry still keeps the folder taken for every tool',t=>{
 const root=folder(t);
 const dir=path.join(root,'.devsquad-sign-out');
 fs.mkdirSync(dir);
 fs.writeFileSync(path.join(dir,'claim.json'),'{"id":"abc","who":"Codex"}');
 const held=readSignOut(root);
 assert.equal(held.id,'abc');
 assert.equal(held.who,'Codex');
 assert.equal(held.task,'');
 assert.equal(held.since,null);
 assert.equal(held.app,null);
 assert.equal(signOut(root,{who:'Claude',task:'Fixes'}).ok,false);
 {
  const target=path.join(dir,'claim.json');
  fs.rmSync(target,{force:true});
  fs.mkdirSync(target); // a directory where a file should be
 }
 assert.equal(readSignOut(root).id,null);
 assert.match(readSignOut(root).who,/unknown/i);
 assert.equal(signOut(root,{who:'Claude',task:'Fixes'}).ok,false);
 assert.match(cli('take','--folder',root,'--who','Claude','--task','Fixes').stdout,/unknown/i);
 assert.equal(cli('check','--folder',root).status,1);
 assert.equal(cli('done','--folder',root,'--id','abc').status,2);
 clearEntry(root);
 assert.equal(readSignOut(root),null);
});

// Promise: signOut comment "It holds its own .gitignore, so it never shows up as a change."
test('D32 the sign-out sheet is never listed or snapshotted as a project file',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'strict-files-'));
 t.after(()=>fs.rmSync(root,{recursive:true}));
 const repo=new ProjectFiles(root);
 applied(repo,'readme.md','hello');
 const taken=signOut(root,{who:'Codex',task:'Build'});
 assert.equal(taken.ok,true);
 const listed=repo.list();
 assert.equal(listed.includes('readme.md'),true);
 assert.equal(listed.some(f=>f.startsWith('.devsquad-sign-out')),false);
 const snap=repo.snapshot();
 assert.deepEqual(snap.files.map(f=>f.path),['readme.md']);
 assert.equal(snap.truncated,false);
 assert.throws(()=>repo.changes([{path:'.devsquad-sign-out/claim.json',content:'{}'}]),e=>e.status===403);
 assert.equal(readSignOut(root).id,taken.claim.id);
});

// Safety: the owner's own sign-out sheet file must never be deleted by an accident.
test('D33 clearing a file sitting where the sign-out folder belongs removes only that file',t=>{
 const root=folder(t);
 const entry=path.join(root,'.devsquad-sign-out');
 fs.writeFileSync(entry,'not a folder');
 const claim=readSignOut(root);
 assert.equal(claim.id,null);
 assert.match(claim.who,/unknown/i);
 assert.equal(signOut(root,{who:'Codex',task:'Take it'}).ok,false);
 assert.equal(cli('check','--folder',root).status,1);
 clearEntry(root);
 assert.equal(fs.existsSync(entry),false);
 const again=signOut(root,{who:'Codex',task:'Take it'});
 assert.equal(again.ok,true);
 assert.equal(readSignOut(root).id,again.claim.id);
});

// Promise: signOut always writes its own .gitignore into the entry folder.
test('D34 a tool can take a folder even when a damaged entry folder has no .gitignore',t=>{
 const root=folder(t);
 const dir=path.join(root,'.devsquad-sign-out');
 fs.mkdirSync(dir);
 const refused=signOut(root,{who:'Codex',task:'Stale job'});
 assert.equal(refused.ok,false);
 assert.equal(readSignOut(root).id,null);
 clearEntry(root);
 const taken=signOut(root,{who:'Claude',task:'Fresh job'});
 assert.equal(taken.ok,true);
 assert.equal(fs.readFileSync(path.join(dir,'.gitignore'),'utf8'),'*\n');
 assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'claim.json'),'utf8')).id,taken.claim.id);
});

// Promise: apply() comment "The new text goes into a hidden file first, so a full disk or a crash never leaves the real file empty or half written."
test('D35 a refused patch leaves no hidden temp files and the previous content intact',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'strict-files-'));
 t.after(()=>fs.rmSync(root,{recursive:true}));
 const repo=new ProjectFiles(root);
 applied(repo,'keep.txt','first');
 const [afterRead]=repo.changes([{path:'keep.txt',content:'second'}]);
 fs.writeFileSync(repo.resolve('keep.txt'),'changed by owner');
 assert.throws(()=>repo.apply(afterRead),e=>e.status===409);
 assert.deepEqual(fs.readdirSync(root).filter(n=>n.startsWith('.devsquad-')),[]);
 assert.throws(()=>repo.changes([{path:'keep.txt',content:'x'.repeat(256001)}]),e=>e.status===422);
 assert.equal(fs.readFileSync(repo.resolve('keep.txt'),'utf8'),'changed by owner');
 assert.deepEqual(fs.readdirSync(root).filter(n=>n.startsWith('.devsquad-')),[]);
});

// Promise: ProjectFiles comment "All paths are relative to one pinned folder."
test('D36 a project folder removed after pinning is reported as changed when a worker asks',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'strict-files-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=new ProjectFiles(root);
 applied(repo,'note.md','one');
 const [change]=repo.changes([{path:'note.md',content:'two'}]);
 fs.rmSync(root,{recursive:true,force:true});
 assert.throws(()=>repo.resolve('note.md'),e=>e.status===403);
 assert.throws(()=>repo.apply(change),e=>e.status===403);
 assert.equal(fs.existsSync(root),false);
});

// Safety: a hard-linked copy of a private file must not be readable through the project.
test('D37 a hard link to a file outside the project cannot be read or written through the project',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'strict-files-'));
 const outside=fs.mkdtempSync(path.join(os.tmpdir(),'strict-outside-'));
 t.after(()=>{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(outside,{recursive:true,force:true});});
 const repo=new ProjectFiles(root);
 const secret=path.join(outside,'password.txt');
 fs.writeFileSync(secret,'owner secret');
 fs.linkSync(secret,path.join(root,'linked.txt'));
 assert.throws(()=>repo.read('linked.txt',100),e=>e.status===403);
 assert.throws(()=>repo.resolve('linked.txt'),e=>e.status===403);
 assert.throws(()=>repo.changes([{path:'linked.txt',content:'x'}]),e=>e.status===403);
 assert.deepEqual(repo.list(),[]);
 assert.equal(fs.readFileSync(secret,'utf8'),'owner secret');
});

// Promise: ProjectFiles comment "Neither links nor secret files can be supplied to a model or written by a returned patch."
test('D38 snapshot and changes both refuse a private-named file beside ordinary project files',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'strict-files-'));
 t.after(()=>fs.rmSync(root,{recursive:true}));
 const repo=new ProjectFiles(root);
 fs.writeFileSync(path.join(root,'secret-token.json'),'"abc"');
 fs.writeFileSync(path.join(root,'agents_secret.db'),'x');
 fs.writeFileSync(path.join(root,'visible.md'),'hello');
 const listed=repo.list();
 assert.equal(listed.includes('visible.md'),true);
 assert.equal(listed.some(f=>/token|secret|agents_secret/.test(f)),false);
 const snap=repo.snapshot();
 assert.equal(snap.files.some(f=>/token|secret|agents_secret/.test(f.path)),false);
 assert.deepEqual(snap.files.map(f=>f.path),['visible.md']);
 assert.throws(()=>repo.changes([{path:'sub/secret-token.json',content:'new'}]),e=>e.status===403);
 assert.throws(()=>repo.changes([{path:'agents_secret.db',content:'new'}]),e=>e.status===403);
});

// Safety: typing a folder for check must not create or change anything and free is exit 0.
test('D39 check reports a free folder without writing and take refuses empty visible text',t=>{
 const root=folder(t);
 const listed=fs.readdirSync(root);
 assert.equal(cli('check','--folder',root).status,0);
 assert.deepEqual(fs.readdirSync(root),listed);
 assert.equal(cli('take','--folder',root,'--who',' ','--task','Fixes').status,2);
 assert.equal(cli('take','--folder',root,'--who','   ','--task','Fixes').status,2);
 assert.deepEqual(fs.readdirSync(root),listed);
 assert.equal(readSignOut(root),null);
 const taken=signOut(root,{who:'Codex',task:'Fixes'});
 assert.equal(taken.ok,true);
 assert.equal(cli('check','--folder',root).status,1);
 clearEntry(root);
 assert.equal(cli('check','--folder',root).status,0);
});

// Safety: every tool must agree on one location for the sheet so two can never both hold the folder.
test('D40 two copies of the command entering by a link to the same project share one sheet',t=>{
 const real=fs.mkdtempSync(path.join(os.tmpdir(),'strict-signout-'));
 const linked=fs.mkdtempSync(path.join(os.tmpdir(),'strict-signout-'));
 t.after(()=>{fs.rmSync(real,{recursive:true,force:true});fs.rmSync(linked,{recursive:true,force:true});});
 const alias=path.join(linked,'project');
 fs.symlinkSync(real,alias,'junction');
 const took=cli('take','--folder',alias,'--who','Codex','--task','Build');
 assert.equal(took.status,0,took.stderr);
 assert.equal(fs.existsSync(path.join(real,'.devsquad-sign-out','claim.json')),true);
 assert.equal(fs.existsSync(path.join(linked,'.devsquad-sign-out')),false);
 assert.equal(cli('check','--folder',real).status,1);
 assert.equal(cli('take','--folder',real,'--who','Claude','--task','Other').status,1);
 assert.equal(readSignOut(real).who,'Codex');
});
