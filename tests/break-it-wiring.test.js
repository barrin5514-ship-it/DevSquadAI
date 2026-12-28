// Written by Codex in a separate copy on 2026-12-27, then moved here. All workers are SIMULATED.
﻿import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {wiringProblems} from '../src/services/studio-wiring.js';

function check(title,source,consumer,error){
 test('SIMULATED '+title,async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'break-it-w-'));
  t.after(()=>fs.rmSync(dir,{recursive:true}));
  const files=new Map([['lib.mjs',source],['main.mjs',consumer]]);
  for(const [name,text] of files)fs.writeFileSync(dir+'/'+name,text);
  const run=import(pathToFileURL(dir+'/main.mjs'));
  if(error)await assert.rejects(run,error);
  else assert.equal((await run).default,42);
  const issues=wiringProblems(files,{final:true});
  if(error)assert.ok(issues.length,'Node rejected this module but wiring returned no findings');
  else assert.deepEqual(issues,[]);
 });
}
check('Unicode binding','export const café=42',"import {café} from './lib.mjs'; export default café");
check('local shadow','export const x=1',"import * as api from './lib.mjs'; function run(){const api={read:()=>42};return api.read()} export default run()");
check('encoded filename','export const x=42',"import {x} from './%6cib.mjs'; export default x");
check('private second declarator','export const x=1; const y=2, hidden=42',"import {hidden} from './lib.mjs'",/does not provide.*hidden/);
check('empty module default','// no exports',"import x from './lib.mjs'",/does not provide.*default/);
check('template call','export const x=1',"import * as api from './lib.mjs'; export default `${api.read()}`",/read is not a function/);
check('optional receiver','export const x=1',"import * as api from './lib.mjs'; api?.read()",/read is not a function/);
check('alias control','export const x=42',"import {x as value} from './lib.mjs'; export default value");
