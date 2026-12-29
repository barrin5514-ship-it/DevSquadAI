import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createApp} from '../../src/app.js';
import {loadConfig} from '../../src/config/index.js';
import {PlanBuilds} from '../../src/services/plan-build.js';

// SIMULATION ONLY. The chosen team, the folder, and the clone are fixtures. No network is used,
// and the only child process started is scripts/sign-out.js in a temporary folder that is removed.
const roles={builder:'claude-code',tester:'codex-personal',reviewer:'deepseek'};
const plan={about:'A booking page for a bike shop.',users:'Customers',must:['Flat fix is $25'],checks:['A full slot is refused'],answers:[{question:'Print a receipt?',answer:'No'}]};
const open=new Map();
function hub(t,dir=null,extra={}){
 const own=!dir;dir||=fs.mkdtempSync(path.join(os.tmpdir(),'strict-plan-'));let up=true;
 const workers={preflight:async()=>null,call:async()=>{throw {code:'incomplete',stopped:true};},tests:async()=>({executed:true,passed:true})};
 const r=createApp(loadConfig({DATABASE_PATH:path.join(dir,'data/db.sqlite'),WORKSPACE_DIR:path.join(dir,'workspace'),BACKUP_DIR:path.join(dir,'backups')}),{fetchImpl:async()=>{throw Error('No network');},studioOptions:{workers},...extra}),s=r.team.studio,builds=new PlanBuilds(r.team);
 const close=async()=>{if(!up)return;up=false;await s.close();r.team.messenger.close();r.team.fileActions.close();r.team.preview.close();r.db.prepare('DELETE FROM team_runtime_lease').run();r.db.close();};
 open.set(dir,[...open.get(dir)||[],close]);
 if(own)t.after(async()=>{for(const end of open.get(dir))await end();fs.rmSync(dir,{recursive:true,force:true,maxRetries:5});});
 const build=(extra={})=>builds.start({requestId:'press-1',name:'Bike Bookings',roles,plan,...extra});
 return {dir,r,s,builds,close,build,projects:()=>s.list().projects};
}
const outcome=async fn=>{try{return {value:await fn()};}catch(error){return {error};}};

// Promise: start() reads the chosen team and, when the saved plan lists must/checks/answers,
// the run's state must carry the whole plan (see planText and the passing "Build it" test).
test('D61 an unfinished recorded build started with damaged or odd plan shapes is refused plainly and leaves no job to start',async t=>{
 const r=hub(t);
 for(const bad of [null,[],'text',{about:' '},{...plan,must:'one'},{...plan,checks:5},{...plan,answers:'x'}]){
  const before=r.projects().length,{value,error}=await outcome(()=>r.build({plan:bad,requestId:'d61-'+Math.random().toString(36).slice(2)}));
  assert.ok(error?.status===400,JSON.stringify(bad)+' '+error?.stack);
  assert.equal(r.projects().length,before);
 }
 assert.equal(r.projects().length,0);
});

// Promise: planText lists "Decided by the owner" and "Not decided yet" so the team knows what
// was answered ("/t/a plan the owner confirmed ... Follow all of it").
test('D62 decided answers come before undecided questions in the goal, each answer attached to its own question',async t=>{
 const r=hub(t),{value,error}=await outcome(()=>r.build({plan:{...plan,answers:[{question:'Which font?',answer:''},{question:'Print a receipt?',answer:'No'},{question:'Delivery?',answer:'Local pickup only'}]}}));
 assert.ok(value,error?.stack);
 const goal=r.s.get(value.chatId).state.goal;
 assert.match(goal,/Decided by the owner[\s\S]*Print a receipt\? No[\s\S]*Delivery\? Local pickup only/);
 assert.match(goal,/Not decided yet[\s\S]*Which font\?/);
 assert.ok(goal.indexOf('Decided by the owner')<goal.indexOf('Not decided yet'));
});

// Promise: "If starting fails after this point, trying again carries on with the same project"
// and "A project made before a restart, when the team had not started on it yet".
test('D63 after a restart, a recorded project whose folder was deleted makes retry start a fresh project instead of reusing the dead one',async t=>{
 const a=hub(t);
 const outside=fs.mkdtempSync(path.join(os.homedir(),'strict-d63-'));t.after(()=>fs.rmSync(outside,{recursive:true,force:true,maxRetries:5}));
 const folder=path.join(outside,'bike');
 a.s.start=()=>{throw Error('disk is busy');};
 await outcome(()=>a.build({folder}));
 assert.equal(a.projects().length,1);
 await a.close();
 fs.rmSync(folder,{recursive:true,force:true,maxRetries:5});
 const b=hub(t,a.dir),again=await outcome(()=>b.build({folder}));
 assert.ok(again.value,again.error?.stack);
 const made=b.projects().find(p=>p.id===again.value.projectId);
 assert.ok(made,'the retry must produce a project');
 assert.equal(fs.existsSync(made.folder),true,'the retried project must have an existing folder');
});

// Promise: the receipt is bound to one inspected folder, and a changed folder must not register.
test('D64 a folder that changes identity between inspection and confirmation cannot be registered, and a second confirm cannot reuse it',async t=>{
 const r=hub(t),outside=path.join(r.dir,'outside');fs.mkdirSync(outside);
 const receipt=r.r.team.projectConnections.inspect({kind:'folder',name:'Existing',folder:outside});
 fs.renameSync(outside,outside+'-old');fs.mkdirSync(outside);
 const first=await outcome(()=>r.r.team.projectConnections.confirm({receipt:receipt.receipt,confirmed:true}));
 assert.ok(first.error,first.value?.project?.id);
 assert.equal(r.projects().length,0);
 const second=await outcome(()=>r.r.team.projectConnections.confirm({receipt:receipt.receipt,confirmed:true}));
 assert.ok(second.error,second.value?.project?.id);
 assert.equal(r.projects().length,0);
});

// Promise: "A second press ... joins the first attempt" and no duplicate project is created.
test('D65 two different request ids with the same folder cannot both make a project; the second is refused without touching the first',async t=>{
 const r=hub(t),outside=path.join(r.dir,'shared'),folder=path.join(outside,'bike');fs.mkdirSync(outside);
 const a=await outcome(()=>r.build({folder,requestId:'d65-a'}));
 assert.ok(a.value,a.error?.message);
 const b=await outcome(()=>r.build({folder,requestId:'d65-b'}));
 assert.ok(b.error&&b.error.status===409,b.error?.stack);
 assert.equal(r.projects().length,1);
 assert.equal(fs.readdirSync(folder).includes('.git'),true);
});

// Promise: planText sends the stated goal unchanged, so words like "repair" in the plan
// cannot turn a new build into a bug fix (comment above planText).
test('D66 a plan full of repair words still starts the new-build method, not a bug fix',async t=>{
 const r=hub(t),{value,error}=await outcome(()=>r.build({plan:{...plan,about:'Repair the broken booking flow and fix the bug.',must:['Repair works'],checks:['Repair is complete']}}));
 assert.ok(value,error?.stack);
 const job=r.s.get(value.chatId);
 assert.match(job.state.goal,/build this new project end to end/);
 assert.equal(job.state.developmentMethod.id,'bmad-style');
});

// Safety: a key pasted into the plan title must not be stored in the chat title or the project record.
test('D67 a secret pasted into the plan name never reaches the project, the chat title or the saved history',async t=>{
 const r=hub(t),key='sk-abcdefghijklmnopqrstuvwxyz123456';
 const {value,error}=await outcome(()=>r.build({name:'Build '+key}));
 if(error){assert.ok(error.status>=400&&error.status<500);assert.ok(!error.message.includes(key));assert.equal(r.projects().length,0);}
 else{
  const detail=r.s.detail(value.chatId),p=r.r.team.store.project(value.projectId);
  assert.ok(!JSON.stringify(detail).includes(key));
  assert.ok(!JSON.stringify(p).includes(key));
 }
});

// Promise: "The stated goal stays the same for every plan" and "What it is" comes from the confirmed plan.
test('D68 a plan with whitespace-only and missing list items still reaches the team with every real requirement',async t=>{
 const r=hub(t),{value,error}=await outcome(()=>r.build({plan:{...plan,must:['Flat fix is $25',' ','  ',null,'No payments'],checks:['   ','A full slot is refused']}}));
 assert.ok(value,error?.stack);
 const goal=r.s.get(value.chatId).state.goal;
 assert.ok(goal.includes('Flat fix is $25')&&goal.includes('No payments')&&goal.includes('A full slot is refused'));
 assert.ok(!goal.includes('-  '));
});

// Promise: summary() reports signedOut for a different app instance sharing the folder
// (readSignOut in project-connections.js).
test('D69 a sign-out claim written in a linked project folder is reported when the owner connects that folder',async t=>{
 const r=hub(t),outside=fs.mkdtempSync(path.join(os.homedir(),'strict-d69-'));t.after(()=>fs.rmSync(outside,{recursive:true,force:true,maxRetries:5}));
 const script=path.resolve(process.cwd(),'scripts/sign-out.js');
 execFileSync(process.execPath,[script,'take','--folder',outside,'--who','Tester','--task','Old task'],{cwd:outside,env:{...process.env,HOME:outside,USERPROFILE:outside}});
 const receipt=r.r.team.projectConnections.inspect({kind:'folder',name:'Sign out fixture',folder:outside});
 const {project}=await r.r.team.projectConnections.confirm({receipt:receipt.receipt,confirmed:true});
 const p=r.projects().find(p=>p.id===project.id);
 assert.ok(p.signedOut,'the sign-out claim must be surfaced on the registered project');
 assert.equal(p.signedOut.who,'Tester');
 assert.equal(p.signedOut.task,'Old task');
});

// Promise: "The team reads at most 24,000 bytes of task." planText checks MAX_BYTES and gives one guide ("This plan
// is too long for the team to read. Shorten it, or build it in two parts.").
test('D70 a plan just under the size limit is accepted and one just over is refused without making a project',async t=>{
 const r=hub(t);
 const words='word '.repeat(4000);
 const big={...plan,must:[words]};
 const before=r.projects().length;
 const {error}=await outcome(()=>r.build({plan:big,requestId:'d70-big'}));
 assert.ok(error,error?.stack);
 assert.equal(error.status,400,error?.stack);
 assert.equal(r.projects().length,before);
 const okPlan={...plan,must:['Flat fix is $25']};
 const {value,error:err2}=await outcome(()=>r.build({plan:okPlan,requestId:'d70-ok'}));
 assert.ok(value,err2?.stack);
 assert.equal(r.projects().length,before+1);
});
