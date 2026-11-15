import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';
import {DemoCliTransport} from '../src/services/demo-cli-transport.js';

function fixture(t, call){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-prelaunch-'));
 const workers={
  call:async(agent,packet)=>call(agent,packet),
  tests:async()=>({executed:true,passed:true,count:3,failed:0,summary:'Disposable fixture tests',fixtureOnly:true})
 };
 const r=createApp(loadConfig({DATABASE_PATH:path.join(root,'data/main.sqlite'),WORKSPACE_DIR:path.join(root,'projects'),BACKUP_DIR:path.join(root,'backup')}),{fetchImpl:async()=>{throw Error('No network permitted');},studioOptions:{workers}});
 const studio=r.team.studio;
 const project=studio.project({name:'Disposable pre-launch recovery fixture'});
 t.after(async()=>{await studio.close();r.team.messenger.close();r.db.close();fs.rmSync(root,{recursive:true,force:true});});
 return {r,studio,project};
}

async function finish(f){
 const job=f.studio.start(f.project.id,{task:'Build a disposable utility',requestId:crypto.randomUUID()});
 await new Promise(setImmediate);
 await f.studio.wait(job.id);
 return f.studio.get(job.id);
}

test('native configuration validation proves no worker launched before spawn',async()=>{
 const transport=new DemoCliTransport({executables:{codex:path.join(os.tmpdir(),'missing-codex.exe')}});
 await assert.rejects(()=>transport.run('codex',{phase:'tester'},process.cwd()),error=>{
  assert.equal(error.code,'native_configuration');
  assert.equal(error.preLaunch,true);
  assert.equal(error.workerLaunched,false);
  assert.equal(error.stopped,true);
  return true;
 });
});

test('confirmed pre-launch failure releases the matching claim',async t=>{
 const f=fixture(t,async(agent,packet)=>{
  if(packet.phase==='builder')return {report:'Disposable builder',files:[{path:'src/add.mjs',content:'export const add=(a,b)=>a+b;'}]};
  throw Object.assign(Error('Native worker configuration is invalid'),{code:'native_configuration',preLaunch:true,workerLaunched:false,stopped:true});
 });
 const j=await finish(f),execution=f.studio.executions.list(j.id).at(-1);
 assert.equal(j.status,'paused');
 assert.equal(j.state.activeExecutionId,null);
 assert.equal(j.state.writeAccess.status,'released');
 assert.equal(f.studio.lock(j.id),null);
 assert.equal(execution.status,'failed');
 assert.equal(execution.evidence.failureEvidence.preLaunch,true);
 assert.equal(execution.evidence.failureEvidence.workerLaunched,false);
});

test('ambiguous termination retains the claim without PID or lock evidence',async t=>{
 const f=fixture(t,async(agent,packet)=>{if(packet.phase==='builder')return {report:'Disposable builder',files:[{path:'src/add.mjs',content:'export const add=(a,b)=>a+b;'}]};throw Object.assign(Error('Worker stopped without a confirmed close'),{code:'test_process_unknown',stopped:false});});
 const j=await finish(f),execution=f.studio.executions.list(j.id).at(-1);
 assert.equal(j.status,'paused');
 assert.equal(j.state.activeExecutionId,execution.id);
 assert.equal(j.state.writeAccess.status,'held');
 assert.ok(f.studio.lock(j.id));
 assert.throws(()=>f.studio.executions.reconcile(j.id,{executionId:execution.id,version:j.version}),/Reliable process identity and descendant evidence are missing/);
 assert.equal(f.studio.get(j.id).state.writeAccess.status,'held');
});

test('scoped pre-launch reconciliation repairs only an explicitly marked record',async t=>{
 const f=fixture(t,async(agent,packet)=>{if(packet.phase==='builder')return {report:'Disposable builder',files:[{path:'src/add.mjs',content:'export const add=(a,b)=>a+b;'}]};throw Object.assign(Error('Worker outcome is ambiguous'),{code:'test_process_unknown',stopped:false});});
 const j=await finish(f),execution=f.studio.executions.list(j.id).at(-1);
 f.studio.executions.record(execution.id,{status:'failed',preLaunch:true,workerLaunched:false,launchAcknowledged:false,code:'native_configuration'});
 const current=f.studio.get(j.id);
 const repaired=f.studio.executions.reconcilePreLaunch(j.id,{executionId:execution.id,version:current.version});
 assert.equal(repaired.state.writeAccess.status,'released');
 assert.equal(repaired.state.activeExecutionId,null);
 assert.equal(f.studio.lock(j.id),null);
});
