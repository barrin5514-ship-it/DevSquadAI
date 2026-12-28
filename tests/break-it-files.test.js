// Written by Codex in a separate copy on 2026-12-27, then moved here. All workers are SIMULATED.
﻿import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {ProjectFiles} from '../src/services/project-files.js';

function probe(name,body){
 test('SIMULATED '+name,t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'break-it-files-'));
  t.after(()=>fs.rmSync(root,{recursive:true}));
  body(new ProjectFiles(root));
 });
}
probe('long names and punctuation',repo=>{
 const file='new folder/λ #1 [demo] + café!.mjs';
 repo.apply(repo.changes([{path:file,content:'42'}])[0]);
 assert.equal(repo.read(file,10).toString(),'42');
 assert.throws(()=>repo.resolve('a'.repeat(241)),e=>e.status===403);
 assert.throws(()=>repo.resolve('odd. '),e=>e.status===403);
});
probe('large text omitted and oversized patch refused',repo=>{
 const file=repo.resolve('big.txt');
 fs.writeFileSync(file,Buffer.alloc(8*1024*1024,97));
 assert.throws(()=>repo.read('big.txt',128000),e=>e.status===413);
 assert.deepEqual(repo.snapshot(128000),{files:[],truncated:true});
 assert.throws(()=>repo.changes([{path:'big.txt',content:'x'.repeat(256001)}]),e=>e.status===422);
 assert.equal(fs.statSync(file).size,8388608);
});
probe('disk full during replacement preserves prior content',repo=>{
 const file=repo.resolve('owner.txt');
 fs.writeFileSync(file,'complete original');
 const [change]=repo.changes([{path:'owner.txt',content:'replacement'}]);
 const write=fs.writeFileSync;
 let fired=false;
 fs.writeFileSync=(target,data,...args)=>{
  if(data!=='replacement')return write(target,data,...args);
  fired=true;
  write(target,'rep');
  throw Object.assign(Error('SIMULATED storage full'),{code:'ENOSPC'});
 };
 try{assert.throws(()=>repo.apply(change),{code:'ENOSPC'});}
 finally{fs.writeFileSync=write;}
 assert.ok(fired);
 assert.equal(fs.readFileSync(file,'utf8'),'complete original');
});
