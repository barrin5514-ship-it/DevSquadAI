import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

// Simulation: the model reply and every worker here are fixtures. No real AI is contacted.
const {checks,...rest}={about:'A booking page for a bike shop.',users:'Customers and the owner',must:['Flat fix costs $25',' ','No payments'],checks:['A full slot is refused'],name:'Bike Bookings',questions:['Print a receipt?']},drafted={...rest,checks},written={...rest,tests:checks};
const plan={about:'A booking page that repairs broken bikes.',users:'Customers',must:['Flat fix costs $25','No payments'],checks:['A full slot is refused'],answers:[{question:'Print a receipt?',answer:'No'},{question:'Which font?',answer:''}]};
const roles={builder:'claude-code',tester:'codex-personal',reviewer:'deepseek'};
async function fixture(t,{reply=written,raw}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-plan-')),asked=[],worked=[],gate=Promise.withResolvers();
 const fetchImpl=async(url,options={})=>{
  assert.ok(url.startsWith('http://127.0.0.1:11434/'),'Planning may only contact local Ollama');
  if(url.endsWith('/api/tags'))return Response.json({models:[{name:'my-ai-fast:latest'}]});
  if(url.endsWith('/api/chat')){asked.push(JSON.parse(options.body));return Response.json({message:{content:raw??JSON.stringify(reply)},done:true,done_reason:'stop'});}
  return Response.json({});
 };
 const workers={call:async(agent,packet)=>{worked.push({agent,packet});await gate.promise;throw {code:'incomplete',stopped:true};},tests:async()=>({executed:true,passed:true})};
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'data/db.sqlite'),WORKSPACE_DIR:path.join(dir,'workspace'),BACKUP_DIR:path.join(dir,'backups')}),{fetchImpl,studioOptions:{workers}});
 const server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');const studio=runtime.team.studio;
 t.after(async()=>{gate.resolve();await Promise.all([...studio.pending.values()]);server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port,token=(await(await fetch(base+'/api/console/session')).json()).data.token;
 const post=async(route,body,headers={'x-dashboard-token':token})=>{const r=await fetch(base+route,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
 const get=async route=>(await(await fetch(base+route,{headers:{'x-dashboard-token':token}})).json()).data;
 const build=(extra={})=>post('/api/console/studio/plan-builds',{requestId:'build-1',name:'Bike Bookings',roles,plan,...extra});
 return {dir,base,asked,worked,studio,post,get,build,projects:()=>studio.list().projects};
}
const chat=[{role:'user',content:'Plan a bike shop page'},{role:'assistant',content:'Sure'},{role:'user',content:'Flat fix is $25'}];

test('a chat becomes a written plan, and writing it starts nothing',async t=>{
 const f=await fixture(t),r=await f.post('/api/ask/plan',{model:'my-ai-fast',messages:chat});
 assert.equal(r.status,200);
 assert.deepEqual(r.data,{...drafted,must:['Flat fix costs $25','No payments']});
 const [sent]=f.asked;assert.equal(sent.messages[0].role,'system');assert.deepEqual(sent.messages.slice(1,4),chat);assert.ok(sent.options.repeat_penalty>1,'a short chat must not send the model in circles');for(const list of ['must','questions','tests'])assert.ok(sent.format.properties[list].maxItems>0,list);assert.match(sent.messages.at(-1).content,/latest version/);assert.ok(sent.format.required.includes('questions'));
 assert.equal(f.projects().length,0);assert.equal(f.worked.length,0);
});
test('a check with an amount the person never gave is left out, because the model can get the math wrong',async t=>{
 const f=await fixture(t,{reply:{...written,tests:['A $10 bill split by 3 shows $3.33 each','A $1.10 bill for 1 person shows $1.10','Reset clears the bill']}});
 const r=await f.post('/api/ask/plan',{model:'my-ai-fast',messages:[{role:'user',content:'A $1.10 bill for one person is $1.10.'},{role:'assistant',content:'So $10 split by 3 is $3.33.'}]});
 assert.deepEqual(r.data.checks,['A $1.10 bill for 1 person shows $1.10','Reset clears the bill']);
});
test('a chat that ends with an answer can still be planned, and an empty one cannot',async t=>{
 const f=await fixture(t);
 assert.equal((await f.post('/api/ask/plan',{model:'my-ai-fast',messages:chat.slice(0,2)})).status,200);
 assert.equal((await f.post('/api/ask/plan',{model:'my-ai-fast',messages:[]})).status,400);
 assert.equal((await f.post('/api/ask/plan',{model:'other',messages:chat})).status,400);
 assert.equal((await f.post('/api/ask/plan',{model:'my-ai-fast',messages:chat},{})).status,403);
});
test('an unreadable plan is reported instead of shown half finished',async t=>{
 const f=await fixture(t,{raw:'{"about":"A boo'}),r=await f.post('/api/ask/plan',{model:'my-ai-fast',messages:chat});
 assert.equal(r.status,502);assert.match(r.error.message,/plan/i);
});
test('the confirm screen can offer the usual team',async t=>{
 const f=await fixture(t),team=await f.get('/api/console/studio/plan-team');
 assert.deepEqual(Object.keys(team.roles),['builder','tester','reviewer']);
 assert.ok(team.workers.some(w=>w.id==='claude-code'&&w.name&&typeof w.configured==='boolean'));
 assert.ok(!team.workers.some(w=>['groq','gemini','nvidia'].includes(w.id)),'These only work as a set of three');
});
test('Build it creates the project and starts the chosen team with the whole plan',async t=>{
 const f=await fixture(t),r=await f.build();
 assert.equal(r.status,202,r.error?.message);
 const [project]=f.projects();assert.equal(f.projects().length,1);assert.equal(project.name,'Bike Bookings');assert.equal(project.id,r.data.projectId);
 const job=f.studio.get(r.data.chatId);assert.equal(job.title,'Build Bike Bookings');assert.equal(job.status,'running');assert.deepEqual(job.state.roles,roles);
 for(const words of ['Bike Bookings','repairs broken bikes','Customers','Flat fix costs $25','No payments','A full slot is refused','Print a receipt? No'])assert.ok(job.state.goal.includes(words),words);
 assert.match(job.state.goal,/Not decided yet[\s\S]*Which font\?/);
 assert.equal(job.state.developmentMethod.id,'bmad-style','Words like repair in the plan must not turn a new build into a bug fix');
 while(!f.worked.length)await new Promise(setImmediate);
 assert.equal(f.worked[0].agent,'claude-code');
});
test('pressing Build it twice, or retrying after a lost answer, starts one build',async t=>{
 const f=await fixture(t),[a,b]=await Promise.all([f.build(),f.build()]),c=await f.build();
 assert.deepEqual([a.data,b.data],[c.data,c.data]);assert.equal(f.projects().length,1);
});
test('a new folder can be chosen, and an existing one is never used',async t=>{
 const f=await fixture(t),outside=fs.mkdtempSync(path.join(os.homedir(),'devsquad-plan-'));t.after(()=>fs.rmSync(outside,{recursive:true,force:true}));
 const taken=await f.build({folder:outside});assert.equal(taken.status,409);assert.equal(f.projects().length,0);
 const folder=path.join(outside,'bike-page'),r=await f.build({folder});assert.equal(r.status,202,r.error?.message);
 assert.equal(f.projects()[0].folder.toLowerCase(),folder.toLowerCase());assert.ok(fs.existsSync(path.join(folder,'.git')));
});
test('a bad team or an empty plan is refused before anything is created',async t=>{
 const f=await fixture(t);
 assert.ok([400,409].includes((await f.build({roles:{builder:'claude-code',tester:'codex-personal',reviewer:'claude-code'}})).status));
 assert.equal((await f.build({plan:{...plan,about:' '}})).status,400);
 assert.equal((await f.build({plan:{...plan,must:['x'.repeat(30000)]}})).status,400);
 assert.equal((await f.build({name:''})).status,400);
 assert.equal((await f.post('/api/console/studio/plan-builds',{requestId:'x',name:'A',roles,plan},{})).status,403);
 assert.equal(f.projects().length,0);assert.equal(f.worked.length,0);
});
test('if the build cannot start, trying again reuses the project that was made',async t=>{
 const f=await fixture(t),real=f.studio.start;f.studio.start=()=>{throw Error('disk is busy');};
 const failed=await f.build();assert.ok(failed.status>=400);assert.equal(f.projects().length,1);
 f.studio.start=real;const r=await f.build();
 assert.equal(r.status,202,r.error?.message);assert.equal(f.projects().length,1);assert.equal(f.projects()[0].id,r.data.projectId);
});
