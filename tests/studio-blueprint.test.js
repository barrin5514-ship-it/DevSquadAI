import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wiringProblems,moduleExports} from '../src/services/studio-wiring.js';
import {mergeBlueprint,blueprintProblems,builtBlueprint,problemsBeforeBuild} from '../src/services/studio-blueprint.js';
import {rulesFor} from '../src/services/studio-rulebook.js';
import {builderMethodEvidence} from '../src/services/studio-methods.js';

const check=(files,options)=>wiringProblems(new Map(Object.entries(files)),options);

test('a call to a function another file does not provide is found (live build 3)',()=>{
 const problems=check({
  'src/auth.js':'function signIn(){}\nmodule.exports = {\n  signIn, // isSignedIn is gone\n  verify: (req) => ({ok:true, isSignedIn:1}),\n};',
  'src/server.js':"const auth = require('./auth');\nfunction page(req){ if (!auth.isSignedIn(req)) return auth.signIn(); }\nmodule.exports = { page };",
 });
 assert.equal(problems.length,1);assert.match(problems[0],/src\/server\.js.*isSignedIn.*src\/auth\.js/);
});
test('an import of a missing name is found (live build 1)',()=>{
 const problems=check({'src/db.js':'export class JsonDatabase {}','src/server.js':"import { createRepairRequest, JsonDatabase } from './db.js';"});
 assert.equal(problems.length,1);assert.match(problems[0],/createRepairRequest/);
});
test('missing names are found in tests, dynamic imports and re-exports too',()=>{
 const files={'src/a.mjs':'export const one=1;'};
 assert.equal(check({...files,'t.test.mjs':"const {two}=await import('./src/a.mjs');"}).length,1);
 assert.equal(check({...files,'src/b.mjs':"export {two} from './a.mjs';"}).length,1);
 assert.equal(check({...files,'src/b.mjs':"import * as a from './a.mjs';\na.two();"}).length,1);
 assert.equal(check({...files,'src/b.mjs':"import a from './a.mjs';"}).length,1);
});
test('correct code in common styles is never reported',()=>{
 for(const files of [
  {'a.js':'module.exports = { one, two: { deep: 1 }, async three(){}, get four(){return 1}, };','b.js':"const { one, two: renamed, three = 1 } = require('./a');const a=require('./a.js');a.three();a.four();"},
  {'a.js':'exports.one = 1;\nmodule.exports.two = 2;','b.js':"const a=require('./a');a.one();a.two();"},
  {'a.js':'module.exports = createStore();','b.js':"const a=require('./a');a.anything();const {x}=require('./a');"},
  {'a.js':'module.exports = { ...require("./c") };','c.js':'module.exports={one:1}','b.js':"require('./a').one();const a=require('./a');a.one();"},
  {'a.mjs':'export const one=1, two=2;\nexport {one as three};\nexport default function(){}','b.mjs':"import d,{one,two,three} from './a.mjs';"},
  {'a.mjs':"export * from './c.mjs';",'c.mjs':'export const one=1;','b.mjs':"import {one} from './a.mjs';"},
  {'a.mjs':'export const {one,two}=make();','b.mjs':"import {one} from './a.mjs';"},
  {'a.js':'module.exports={one:1}','b.js':"const a=require('./a');\n// a.two()\nconst s='a.three()',t=`a.four() ${'x'}`,r=/a.five(\\/)/;\nfunction f(a){return a.six();}"},
  {'a.js':'module.exports={one:1}','b.js':"const a=require('./a');if(typeof a.two==='function')a.two();a.three=()=>1;a.three();"},
  {'index.js':'exports.one=1;','lib/index.js':'exports.two=2;','lib/x.js':"const {two}=require('./');const {one}=require('..');",'t/a.js':"const {one}=require('../');const {two}=require('../lib');"},
  {'package.json':'{"main":"lib/main.js"}','lib/main.js':'exports.one=1;','t/a.js':"const {one}=require('../');"},
  {'b.js':"const fs=require('node:fs');const e=require('express');fs.readFileSync('x');e.json();"},
 ])assert.deepEqual(check(files,{final:true}),[],JSON.stringify(files));
});
test('a missing file is reported at the end, but not while a later step will add it',()=>{
 const files={'src/server.js':"const pages=require('./pages');"};
 assert.deepEqual(check(files),[]);
 assert.match(check(files,{final:true})[0],/src\/pages.*does not exist/);
});
test('object exports with nested braces and methods are read completely',()=>{
 const found=moduleExports('module.exports = { a: { b: 1 }, c() { return {d:1}; }, "e-f": 1, g };');
 assert.ok(found.names.has('a')&&found.names.has('c')&&found.names.has('g'));assert.ok(!found.names.has('b')&&!found.names.has('d'));
});

test('the blueprint is cleaned, merged by file and kept inside the project',()=>{
 let plan=mergeBlueprint(null,[{file:'./src/auth.js',step:2,provides:['signIn()','isSignedIn'],purpose:'Staff sign-in'},{file:'../outside.js',provides:['x']},{file:5}],8);
 assert.deepEqual(plan.files,[{file:'src/auth.js',step:2,provides:['signIn','isSignedIn'],purpose:'Staff sign-in'}]);
 plan=mergeBlueprint(plan,[{file:'src/auth.js',provides:['signIn']},{file:'src/db.js',step:1,provides:['open']}],8);
 assert.deepEqual(plan.files.map(f=>[f.file,f.step,f.provides]),[['src/auth.js',2,['signIn']],['src/db.js',1,['open']]]);
 assert.deepEqual(mergeBlueprint(plan,[{file:'src/db.js',removed:true}],8).files.map(f=>f.file),['src/auth.js']);
 assert.equal(mergeBlueprint(null,'nonsense',8),null);
});
test('a file that breaks its blueprint promise is reported only once its step is done',()=>{
 const plan=mergeBlueprint(null,[{file:'src/auth.js',step:2,provides:['isSignedIn']},{file:'public/form.js',step:1,provides:['setup']}],3);
 const files=new Map([['src/auth.js','exports.signIn=()=>1;'],['public/form.js','document.title="x";']]);
 assert.deepEqual(blueprintProblems(plan,files,1),[]);
 const late=blueprintProblems(plan,files,2);assert.equal(late.length,1);assert.match(late[0],/src\/auth\.js.*isSignedIn/);
 files.delete('src/auth.js');assert.match(blueprintProblems(plan,files,3)[0],/src\/auth\.js.*missing/);
});
test('without a Builder blueprint, one is made from the saved files',()=>{
 const plan=builtBlueprint(null,new Map([['src/a.js','exports.one=1;'],['a.test.mjs','x'],['notes.md','x']]));
 assert.equal(plan.source,'saved files');assert.deepEqual(plan.files,[{file:'src/a.js',provides:['one']}]);
});
test('older problems are excused in an existing project, but not in a build that is already under way',()=>{
 const files=new Map([['a.js','exports.one=1;'],['b.js',"require('./a').two();"]]);
 assert.equal(problemsBeforeBuild(null,files).length,1);
 assert.equal(problemsBeforeBuild({current:0},files).length,1);
 assert.deepEqual(problemsBeforeBuild({current:8,complete:true},files),[]);
});
test('every role gets the shared rules and its own short list',()=>{
 for(const phase of ['builder','tester','reviewer']){const rules=rulesFor(phase);assert.ok(rules.everyone.length<=10);assert.ok(rules.yours.length&&rules.yours.length<=5);assert.ok(JSON.stringify(rules).length<3000);}
 assert.notDeepEqual(rulesFor('builder').yours,rulesFor('reviewer').yours);
});
test('a later step may update only its check name without sending the plan again',()=>{
 assert.equal(builderMethodEvidence({id:'bmad-style'},{mainCheck:'new name'},{planSaved:true}),null);
 assert.throws(()=>builderMethodEvidence({id:'bmad-style'},{mainCheck:'new name'}),/requirements/);
});
