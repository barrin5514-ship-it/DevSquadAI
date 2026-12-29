import test from 'node:test';
import assert from 'node:assert/strict';
import {builtBlueprint,governanceProblems,problemsBeforeBuild} from '../../src/services/studio-blueprint.js';
import {changedChecks} from '../../src/services/studio-check-guard.js';

test('D41 checker flags missing file, wrong exports and broken wiring once the plan step is done',()=>{
 const files=new Map([
  ['src/server.js',"const pages=require('./pages');\nconst missing=require('./missing');\nexports.start=()=>1;"],
  ['src/auth.js','exports.signIn=()=>1;'],
  ['tests/server.test.js',"const {signIn}=require('../src/auth');\nassert.equal(signIn(),1);"],
 ]);
 const plan={source:'builder',files:[
  {file:'src/server.js',step:1,provides:['createServer']},
  {file:'src/missing.js',step:2,provides:['open']},
  {file:'src/auth.js',step:1,provides:['signIn']},
 ]};
 const problems=governanceProblems(plan,files,{stepsDone:2,final:true});
 assert.ok(problems.some(p=>/The blueprint lists src\/missing\.js, but that file is missing\./.test(p)),JSON.stringify(problems));
 assert.ok(problems.some(p=>/src\/server\.js does not provide createServer/.test(p)),JSON.stringify(problems));
 assert.ok(problems.some(p=>/src\/server\.js loads src\/missing, which does not exist/.test(p)),JSON.stringify(problems));
});

test('D42 a later blueprint step does not excuse its own missing file',()=>{
 const plan={source:'builder',files:[{file:'src/later.js',step:2,provides:['setup']}]};
 const files=new Map([['src/a.js','exports.one=1;']]);
 const early=governanceProblems(plan,files,{stepsDone:1,final:true});
 assert.deepEqual(early,[]);
 const due=governanceProblems(plan,files,{stepsDone:2,final:true});
 assert.ok(due.some(p=>/src\/later\.js.*missing/.test(p)),JSON.stringify(due));
});

test('D43 files the builder saved without listing are added once to the blueprint',()=>{
 const contents=new Map([['src/a.js','exports.one=1;'],['src/list.test.js','x'],['notes.md','x'],['src/b.js','exports.two=2;']]);
 const plan={source:'saved files',files:[{file:'src/a.js',provides:['one']}]};
 const built=builtBlueprint(plan,contents);
 assert.ok(built.files.some(f=>f.file==='src/b.js'),JSON.stringify(built));
 assert.equal(built.files.filter(f=>f.file==='src/a.js').length,1);
 assert.ok(!built.files.some(f=>f.file==='src/list.test.js'));
 assert.ok(!built.files.some(f=>f.file==='notes.md'));
});

test('D44 removing a check or skipping it is flagged by the guard',()=>{
 const before="import assert from 'node:assert/strict';\ntest('old',()=>{assert.equal(1,1);});\n";
 const file={path:'tests/a.test.js',content:"import assert from 'node:assert/strict';\ntest.skip('old',()=>{assert.equal(1,1);});\n"};
 const repo={list:()=>['tests/a.test.js'],read:()=>Buffer.from(before)};
 const found=changedChecks(repo,[file]);
 assert.equal(found.changed.length,1,JSON.stringify(found));
 assert.equal(found.onlyChecks,true);
});

test('D45 an added assertion beside a removed one is not only a weakened check',()=>{
 const before="import assert from 'node:assert/strict';\nassert.equal(1,1);\n";
 const after="import assert from 'node:assert/strict';\nassert.equal(2,2);\n";
 const repo={list:()=>['tests/a.test.js'],read:()=>Buffer.from(before)};
 const found=changedChecks(repo,[{path:'tests/a.test.js',content:after}]);
 assert.equal(found.changed.length,1);
 assert.equal(found.onlyChecks,true);
});

test('D46 changes to tests are flagged alongside other files as not only checks',()=>{
 const before="import assert from 'node:assert/strict';\nassert.equal(1,1);\n";
 const repo={list:()=>['tests/a.test.js','src/app.js'],read:()=>Buffer.from(before)};
 const files=[{path:'tests/a.test.js',content:"import assert from 'node:assert/strict';\nassert.equal(1,2);\n"},{path:'src/app.js',content:'export const x=1;'}];
 const found=changedChecks(repo,files);
 assert.equal(found.changed.length,1);
 assert.equal(found.onlyChecks,false);
});

test('D47 existing problems are excused before a build starts but not after',()=>{
 const files=new Map([['a.js','exports.one=1;'],['b.js',"require('./a').two();"]]);
 assert.equal(problemsBeforeBuild(null,files).length,1);
 assert.equal(problemsBeforeBuild({current:0},files).length,1);
 assert.deepEqual(problemsBeforeBuild({current:8,complete:true},files),[]);
 assert.equal(governanceProblems(null,files,{final:true}).length,1);
 const plan={source:'builder',current:1,files:[]};
 assert.equal(governanceProblems(plan,files,{final:true}).length,1);
});

test('D48 a browser script that exports nothing keeps its blueprint promises',()=>{
 const files=new Map([['public/form.js','document.title="x";']]);
 const plan={source:'builder',files:[{file:'public/form.js',step:1,provides:['setup']}]};
 const problems=governanceProblems(plan,files,{stepsDone:1,final:true});
 assert.deepEqual(problems,[]);
});

test('D49 a rename in the blueprint fails when a consumer still uses the old name',()=>{
 const plan={source:'builder',files:[
  {file:'src/auth.js',step:1,provides:['signIn']},
  {file:'src/server.js',step:1,provides:['page']},
 ]};
 const files=new Map([
  ['src/auth.js','exports.signIn=()=>1;'],
  ['src/server.js',"const auth=require('./auth');\nauth.isSignedIn();\n"],
 ]);
 const problems=governanceProblems(plan,files,{stepsDone:1,final:true});
 assert.ok(problems.some(p=>/src\/server\.js.*isSignedIn.*src\/auth\.js/.test(p)),JSON.stringify(problems));
});

test('D50 three replaced checks are fully reported in order',()=>{
 const before="import assert from 'node:assert/strict';\nassert.equal(1,1);\nassert.equal(2,2);\nassert.equal(3,3);\n";
 const repo={list:()=>['tests/a.test.js'],read:()=>Buffer.from(before)};
 const after="import assert from 'node:assert/strict';\n";
 const found=changedChecks(repo,[{path:'tests/a.test.js',content:after}]);
 assert.equal(found.changed.length,1);
 assert.equal(found.changed[0].removed.length,3,JSON.stringify(found));
 assert.equal(found.changed[0].removed[0],'assert.equal(1,1);');
 assert.equal(found.onlyChecks,true);
});
