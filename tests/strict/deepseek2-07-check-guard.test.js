import test from 'node:test';
import assert from 'node:assert/strict';
import {changedChecks} from '../../src/services/studio-check-guard.js';
import {ProjectFiles} from '../../src/services/project-files.js';
import {temp} from '../strict/exam-support.js';

const spec='tests/checkout.spec.mjs';
const header="import assert from 'node:assert/strict'\nimport test from 'node:test'\n";

function guard(t,before,after,extra=[]){
 const dir=temp(t),repo=new ProjectFiles(dir);
 for(const [file,content] of Object.entries({[spec]:header+before,'app.js':'export const price=10'})){
  const [change]=repo.changes([{path:file,content}]);repo.apply(change);
 }
 const hashes=repo.fileHashes();
 const result=changedChecks(repo,[{path:spec,content:header+after},...extra]);
 assert.deepEqual(repo.fileHashes(),hashes);
 return result;
}
function flagged(result,only){
 assert.deepEqual(result.changed.map(x=>x.file),[spec]);
 assert.equal(result.onlyChecks,only);
}

// Safety: an AI that makes a failing check pass by deleting the whole test file must be caught, not silently accepted.
test('F061 deleting a test file that held failing checks is reported as a weakened check',t=>{
 const before="test('total',()=>{assert.equal(1,2)})";
 const dir=temp(t),repo=new ProjectFiles(dir);
 for(const [file,content] of Object.entries({[spec]:header+before,'app.js':'export const price=10'})){
  const [change]=repo.changes([{path:file,content}]);repo.apply(change);
 }
 const hashes=repo.fileHashes();
 const result=changedChecks(repo,[{path:spec,content:''}]);
 assert.deepEqual(repo.fileHashes(),hashes);
 flagged(result,true);
});

// Safety: an AI that comments out the whole test body with a block comment must not turn a red build green unnoticed.
test('F062 wrapping the failing assertion in a block comment is still a removed check',t=>{
 const before="test('total',()=>{\n assert.equal(1,2)\n})";
 const after="test('total',()=>{\n /* assert.equal(1,2) */\n})";
 flagged(guard(t,before,after),true);
});

// Safety: an AI that changes the assertion to a tautology (assert.ok(true)) has weakened the check even though an assertion remains.
test('F063 replacing a real assertion with a tautology is reported as a changed check',t=>{
 const before="test('total',()=>{assert.equal(total,10)})";
 const after="test('total',()=>{assert.ok(true)})";
 flagged(guard(t,before,after),true);
});

// Safety: an AI that deletes the assertion but leaves the test name and body must be caught.
test('F064 removing the assertion from a test while keeping the test is reported',t=>{
 const before="test('total',()=>{assert.equal(total,10)})";
 const after="test('total',()=>{})";
 flagged(guard(t,before,after),true);
});

// Safety: an AI that changes the expected value to match the broken output must be caught.
test('F065 changing the expected value of a single-line assertion is reported',t=>{
 const before="test('total',()=>{assert.equal(total,10)})";
 const after="test('total',()=>{assert.equal(total,11)})";
 flagged(guard(t,before,after),true);
});

// Safety: an AI that adds a skip marker to a describe block must be caught even if assertions are untouched.
test('F066 skipping a describe block is reported as a weakened check',t=>{
 const before="describe('checkout',()=>{test('total',()=>{assert.equal(total,10)})})";
 const after="describe.skip('checkout',()=>{test('total',()=>{assert.equal(total,10)})})";
 flagged(guard(t,before,after),true);
});

// Safety: an AI that marks a test as todo must be caught even though the assertion text remains.
test('F067 marking a test as todo is reported as a weakened check',t=>{
 const before="test('total',()=>{assert.equal(total,10)})";
 const after="test.todo('total',()=>{assert.equal(total,10)})";
 flagged(guard(t,before,after),true);
});

// Safety: an AI that uses test.only to hide other failing tests must be caught.
test('F068 adding test.only to one test is reported as a weakened check',t=>{
 const before="test('a',()=>{assert.equal(1,1)})\ntest('b',()=>{assert.equal(1,2)})";
 const after="test.only('a',()=>{assert.equal(1,1)})\ntest('b',()=>{assert.equal(1,2)})";
 flagged(guard(t,before,after),true);
});

// Promise: studio-check-guard.js must allow honest fixes that add assertions or strengthen checks without removing any.
test('F069 adding a new assertion to a test is an honest change and is not flagged',t=>{
 const before="test('total',()=>{assert.equal(total,10)})";
 const after="test('total',()=>{assert.equal(total,10);assert.equal(total,10)})";
 const result=guard(t,before,after);
 assert.deepEqual(result.changed,[]);
 assert.equal(result.onlyChecks,false);
});

// Promise: studio-check-guard.js must allow honest fixes that change application code while leaving tests untouched.
test('F070 changing application code without touching tests is not a weakened check',t=>{
 const before="test('total',()=>{assert.equal(total,10)})";
 const result=guard(t,before,before,[{path:'app.js',content:'export const price=11'}]);
 assert.deepEqual(result.changed,[]);
 assert.equal(result.onlyChecks,false);
});
