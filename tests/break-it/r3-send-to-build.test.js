// SIMULATION ONLY. Round 3: turning a chat into a project when things go wrong around it.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../../src/app.js';
import {loadConfig} from '../../src/config/index.js';
import {PlanBuilds} from '../../src/services/plan-build.js';

const roles={builder:'claude-code',tester:'codex-personal',reviewer:'deepseek'},plan={about:'A booking page.',users:'Customers',must:['Flat fix is $25'],checks:['A full slot is refused'],answers:[]};
const open=new Map(); // Every copy of the app using a folder is closed before the folder goes.
function hub(t,dir=null){
 const own=!dir;dir||=fs.mkdtempSync(path.join(os.tmpdir(),'r3-plan-'));let up=true;
 const workers={preflight:async()=>null,call:async()=>{throw {code:'incomplete',stopped:true};},tests:async()=>({executed:true,passed:true})};
 const r=createApp(loadConfig({DATABASE_PATH:path.join(dir,'data/db.sqlite'),WORKSPACE_DIR:path.join(dir,'workspace'),BACKUP_DIR:path.join(dir,'backups')}),{fetchImpl:async()=>{throw Error('No network');},studioOptions:{workers}}),s=r.team.studio,builds=new PlanBuilds(r.team);
 const close=async()=>{if(!up)return;up=false;await s.close();r.team.messenger.close();r.team.fileActions.close();r.team.preview.close();r.db.prepare('DELETE FROM team_runtime_lease').run();r.db.close();};
 open.set(dir,[...open.get(dir)||[],close]);
 if(own)t.after(async()=>{for(const end of open.get(dir))await end();fs.rmSync(dir,{recursive:true,force:true,maxRetries:5});});
 const build=(extra={})=>builds.start({requestId:'press-1',name:'Bike Bookings',roles,plan,...extra});
 return {dir,r,s,close,build,projects:()=>s.list().projects};
}
const outcome=async fn=>{try{return {value:await fn()};}catch(error){return {error};}};

test('after a restart, trying a failed start again does not make a second project',async t=>{
 const a=hub(t);a.s.start=()=>{throw Error('disk is busy');};assert.ok((await outcome(()=>a.build())).error);assert.equal(a.projects().length,1);const [first]=a.projects();
 await a.close();const b=hub(t,a.dir),again=await outcome(()=>b.build());
 assert.ok(again.value,again.error?.message);assert.equal(b.projects().length,1);assert.equal(again.value.projectId,first.id);
});
test('the same with a chosen folder',async t=>{
 const outside=fs.mkdtempSync(path.join(os.homedir(),'r3-plan-'));t.after(()=>fs.rmSync(outside,{recursive:true,force:true,maxRetries:5}));const folder=path.join(outside,'bike');
 const a=hub(t);a.s.start=()=>{throw Error('disk is busy');};await outcome(()=>a.build({folder}));await a.close();
 const b=hub(t,a.dir),again=await outcome(()=>b.build({folder}));assert.ok(again.value,again.error?.message);assert.equal(b.projects().length,1);
});
test('a restart after a build started joins that build',async t=>{
 const a=hub(t),first=await a.build();await a.s.wait(first.chatId);await a.close();
 const b=hub(t,a.dir);assert.deepEqual(await b.build(),first);assert.equal(b.projects().length,1);
});
test('two different chats may use the same project name',async t=>{
 const a=hub(t),one=await a.build(),two=await a.build({requestId:'press-2'});assert.notEqual(one.projectId,two.projectId);assert.equal(a.projects().length,2);
});
test('strange names give a project or a plain refusal, never a half-made project',async t=>{
 const a=hub(t);let n=0;
 for(const name of ['CON','..','../../evil','a/b\\c','Joe’s 🚲 Shop','x'.repeat(100),'x'.repeat(5000),'\u200b\u200b','.','name.','<b>hi</b>']){
  const before=a.projects().length,{value,error}=await outcome(()=>a.build({name,requestId:'name-'+n++}));
  if(value)assert.equal(a.projects().length,before+1,name);else{assert.ok(error.status>=400&&error.status<500,name.slice(0,20)+': '+error.stack);assert.equal(a.projects().length,before,name.slice(0,20));}
 }
});
test('a plan with the wrong shapes is refused plainly before anything is made',async t=>{
 const a=hub(t);let n=0;
 for(const bad of [null,[],'text',{about:5},{...plan,must:'one'},{...plan,must:{a:1}},{...plan,answers:'x'},{...plan,checks:5}]){const {error}=await outcome(()=>a.build({plan:bad,requestId:'shape-'+n++}));assert.ok(error?.status===400,JSON.stringify(bad)+' '+error?.stack);}
 for(const odd of [{...plan,must:[null,5,{},'  ']},{...plan,answers:[null,{question:5},{question:'Font?',answer:null}]}]){const {value,error}=await outcome(()=>a.build({plan:odd,requestId:'shape-'+n++}));assert.ok(value,error?.stack);}
});
test('a key pasted into the plan never reaches a project or the saved history',async t=>{
 const a=hub(t),key='sk-abcdefghijklmnopqrstuvwxyz123456',{value,error}=await outcome(()=>a.build({plan:{...plan,must:['Use '+key]}}));
 if(error){assert.ok(error.status>=400&&error.status<500);assert.ok(!error.message.includes(key));assert.equal(a.projects().length,0);}
 else assert.ok(!JSON.stringify(a.s.detail(value.chatId)).includes(key));
});
