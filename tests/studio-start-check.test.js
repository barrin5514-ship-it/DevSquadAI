import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {startEntry,startCheckArgs,startCheckResult} from '../src/services/studio-start-check.js';

function run(t,files){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'start-check-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const [name,content] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(dir,name)),{recursive:true});fs.writeFileSync(path.join(dir,name),content);}
 const entry=startEntry(dir);if(!entry)return {entry,result:null};
 const r=spawnSync(process.execPath,startCheckArgs(entry),{cwd:dir,encoding:'utf8',timeout:20000,windowsHide:true});
 return {entry,result:startCheckResult({exit:r.status,stdout:r.stdout,stderr:r.stderr})};
}
const pkg=JSON.stringify({type:'module',scripts:{start:'node src/server.js'}});

test('an app that imports a function which does not exist is reported as not starting',t=>{
 const {entry,result}=run(t,{'package.json':pkg,'src/db.js':'export class Store{}','src/server.js':"import {createRepairRequest} from './db.js';createRepairRequest();"});
 assert.equal(entry,'src/server.js');assert.equal(result.status,'failed');assert.match(result.message,/createRepairRequest/);
});
test('an app that keeps listening counts as started, including when it only listens if run directly',t=>{
 const {result}=run(t,{'package.json':pkg,'src/server.js':"import http from 'node:http';import {fileURLToPath} from 'node:url';import path from 'node:path';if(path.resolve(process.argv[1])!==fileURLToPath(import.meta.url))throw Error('not run directly');http.createServer(()=>{}).listen(0,'127.0.0.1');"});
 assert.equal(result.status,'passed',result.message);
});
test('sandbox limits and packages that are not installed are not blamed on the app',t=>{
 assert.equal(run(t,{'package.json':pkg,'src/server.js':"throw Object.assign(Error('listen'),{code:'EACCES',syscall:'listen'});"}).result.status,'unchecked');
 assert.equal(run(t,{'package.json':pkg,'src/server.js':"import 'some-package-that-is-not-installed';"}).result.status,'unchecked');
 assert.equal(run(t,{'package.json':pkg,'src/server.js':"import './missing.js';"}).result.status,'failed');
 assert.equal(run(t,{'index.html':'<p>static</p>'}).entry,null);
 assert.equal(run(t,{'package.json':JSON.stringify({scripts:{start:'vite'}})}).entry,null);
});

// Runs the exact command Dev Squad gives the isolated runner, in a plain folder.
async function testRun(t,content){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'test-run-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'app.test.mjs'),content);
 const {testPlan}=await import('../src/services/studio-test-plan.js');const {ProjectFiles}=await import('../src/services/project-files.js');
 const {NODE_TEST_CONTEXT,...env}=process.env; // set by the outer test run
 return spawnSync(process.execPath,testPlan(new ProjectFiles(dir)).command,{cwd:dir,env,encoding:'utf8',timeout:12000,windowsHide:true});
}
test('a failed test still reports its error when the app keeps running afterwards',async t=>{
 const r=await testRun(t,"import {test} from 'node:test';import http from 'node:http';test('main',async()=>{await new Promise(r=>http.createServer(()=>{}).listen(0,'127.0.0.1',r));throw new TypeError('auth.isSignedIn is not a function');});");
 assert.equal(r.error,undefined,'the run hung');assert.equal(r.status,1);
 assert.match(r.stdout,/not ok 1 - main/);assert.match(r.stdout,/auth\.isSignedIn is not a function/);assert.match(r.stdout,/# fail 1/);
});
test('tests that never finish are returned to the Builder as a finding, not a pause',async t=>{
 const {StudioWorkers}=await import('../src/services/studio-workers.js');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'test-slow-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'app.test.mjs'),"import {test} from 'node:test';test('main',()=>{for(;;);});");
 const workers=new StudioWorkers({config:{},coordinator:{configuredSecrets:()=>[]},safe(){}});
 let runs=0;workers.command=async()=>{if(++runs===1)return {exit:0,stdout:'',stderr:''};throw Object.assign(Error('limit'),{code:'timeout',stopped:true});};
 const r=await workers.tests(dir,new AbortController().signal,()=>{},{testFiles:['app.test.mjs'],builderSmoke:true});
 assert.equal(r.executed,true);assert.equal(r.passed,false);assert.equal(r.timedOut,true);assert.match(r.failures[0],/did not finish/);
});
