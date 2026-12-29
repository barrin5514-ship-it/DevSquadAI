// Faults found while working through the strict exams that the exams do not test themselves.
// SIMULATION: every worker here is a fixture. No real AI is contacted.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {finished} from '../helpers/finished-build.js';
import {moduleExports} from '../../src/services/studio-wiring.js';
import {changedChecks} from '../../src/services/studio-check-guard.js';
import {readPlan} from '../../src/services/ask-plan.js';

const swapped={builder:'codex-personal',tester:'claude-code',reviewer:'deepseek'};
const change=(f,roles)=>{const id=f.s.get(f.id).project_id,now=f.s.roleManager.get(id);return f.s.roleManager.update(id,{version:now.version,chatId:f.id,chatVersion:f.s.get(f.id).version,roles});};

test('a team chosen after the work was finished does the next build',async t=>{
 const f=await finished(t),before=f.sent.length;
 assert.equal(change(f,swapped).queued,true);
 f.s.retry(f.id,{requestId:crypto.randomUUID(),mode:'new',prompt:'Add a footer.',expectedVersion:f.s.get(f.id).version});
 const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.deepEqual(f.sent.slice(before).map(x=>x.agent),['codex-personal','claude-code','deepseek']);
 assert.equal(done.state.pendingRoles,null);
});

test('a waiting team cannot check work that its new Tester built, and the approved work stays as it was',async t=>{
 const f=await finished(t),before=f.sent.length;
 change(f,swapped);f.write('page.txt','mine');
 assert.throws(()=>f.ask(),/cannot independently test/);
 assert.equal(f.s.get(f.id).status,'awaiting_owner');assert.equal(f.sent.length,before);
 change(f,{builder:'claude-code',tester:'codex-personal',reviewer:'deepseek'});f.ask();
 const done=await f.settle();assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.state.pendingRoles,null);
});

test('a folder can be added again after its project was deleted, but never twice at once',async t=>{
 const f=await finished(t),hub=f.r.team.projectConnections,folder=path.join(path.dirname(f.r.team.config.workspace),'mine');fs.mkdirSync(folder);
 const add=async()=>(await hub.confirm({receipt:hub.inspect({kind:'folder',name:'Mine',folder}).receipt,confirmed:true})).project;
 const first=await add();await assert.rejects(add(),/already registered/);
 f.s.deleteProject(first.id,{approvedBy:'owner',confirm:true});
 const second=await add();assert.notEqual(second.id,first.id);
 await assert.rejects(add(),/already registered/);
 assert.equal(f.s.root(second.id).root,fs.realpathSync(folder));
 assert.equal(f.r.db.prepare('SELECT count(*) n FROM studio_roots WHERE root=?').get(folder).n,2,'the deleted project keeps its record');
});

test('only a replacement that always runs drops earlier exports',()=>{
 const names=text=>[...moduleExports(text).names].sort();
 assert.deepEqual(names('exports.save=1;\nmodule.exports={load};'),['load']);
 assert.deepEqual(names('exports.save=1;\nif(old)module.exports={load};'),['load','save']);
 assert.deepEqual(names('exports.save=1;\nif(old){module.exports={load};}'),['load','save']);
 assert.deepEqual(names('exports.save=1;\nif(old)\n module.exports={load};'),['load','save']);
 assert.equal(moduleExports('exports.save=1;\nmodule.exports={...exports,load};').has('save'),true);
});

test('a moved or reformatted check is not reported as weakened, and its strings still count',()=>{
 const guard=(before,after)=>changedChecks({list:()=>['a.test.js'],read:()=>Buffer.from(before)},[{path:'a.test.js',content:after}]).changed;
 const check="test('x',()=>{\n assert.equal(\n  total(1),\n  'one // two',\n );\n});";
 assert.deepEqual(guard(check,'// a new note\n'+check+"\ntest('y',()=>{assert.ok(1);});"),[]);
 assert.equal(guard(check,check.replace('one // two','one // three')).length,1);
 assert.equal(guard("expect(a)\n .toBe(1);","expect(a)\n .toBe(2);").length,1);
});

test('plan checks keep amounts the person gave in another style and ordinary counts',()=>{
 const checks=(tests,said)=>readPlan(JSON.stringify({about:'Shop',tests}),said).checks;
 assert.deepEqual(checks(['Show $1,500','Show $25.00','Try 3 times','Show 40 dollars','Show $99'],'A bike is 1500 and a fix is $25'),['Show $1,500','Show $25.00','Try 3 times']);
});
