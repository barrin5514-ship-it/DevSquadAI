import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createApp} from '../../src/app.js';
import {loadConfig} from '../../src/config/index.js';
import {readPlan, planningNote, isPlanning, PLAN_REQUEST, PLAN_SYSTEM, PLANNING_RULES} from '../../src/services/ask-plan.js';
import {planText} from '../../src/services/plan-build.js';

// Every model reply and worker here is a fixture. No real AI is contacted.
const basePlan={about:'A booking page for a bike shop.',users:'Customers and the owner',must:['Flat fix costs $25','No payments'],checks:['A full slot is refused'],name:'Bike Bookings',questions:['Print a receipt?']};
const roles={builder:'claude-code',tester:'codex-personal',reviewer:'deepseek'};

async function fixture(t,{reply=basePlan,raw,chat}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-plan2-')),asked=[],worked=[],gate=Promise.withResolvers();
 const fetchImpl=async(url,options={})=>{
  assert.ok(url.startsWith('http://127.0.0.1:11434/'),'Planning may only contact local Ollama');
  if(url.endsWith('/api/tags'))return Response.json({models:[{name:'my-ai-fast:latest'}]});
  if(url.endsWith('/api/chat')){
   asked.push(JSON.parse(options.body));
   if(chat)return chat(options);
   return Response.json({message:{content:raw??JSON.stringify(reply)},done:true,done_reason:'stop'});
  }
  return Response.json({});
 };
 const workers={call:async(agent,packet)=>{worked.push({agent,packet});await gate.promise;throw {code:'incomplete',stopped:true};},tests:async()=>({executed:true,passed:true})};
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'data/db.sqlite'),WORKSPACE_DIR:path.join(dir,'workspace'),BACKUP_DIR:path.join(dir,'backups')}),{fetchImpl,studioOptions:{workers}});
 const server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');const studio=runtime.team.studio;
 t.after(async()=>{gate.resolve();await Promise.all([...studio.pending.values()]);server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port,token=(await(await fetch(base+'/api/console/session')).json()).data.token;
 const post=async(route,body,headers={'x-dashboard-token':token})=>{const r=await fetch(base+route,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
 const get=async route=>(await(await fetch(base+route,{headers:{'x-dashboard-token':token}})).json()).data;
 const send=(body,options={})=>fetch(base+'/api/ask/chat',{method:'POST',headers:{'content-type':'application/json','x-dashboard-token':token},body:JSON.stringify(body),...options});
 const build=(extra={})=>post('/api/console/studio/plan-builds',{requestId:'build-1',name:'Bike Bookings',roles,plan:{...basePlan,answers:[{question:'Print a receipt?',answer:'No'}]},...extra});
 return {dir,base,asked,worked,studio,post,get,send,build,projects:()=>studio.list().projects};
}
const chat=[{role:'user',content:'Plan a bike shop page'},{role:'assistant',content:'Sure'},{role:'user',content:'Flat fix is $25'}];

// Promise: ask-plan.js PLAN_REQUEST says "Keep every price, number, time, name, color and limit they gave" and
// "Silently leave out ideas they turned down or did not answer" — the plan request must carry both.
test('F041 the plan request tells the model to keep every price and to leave out what was turned down',async t=>{
 const f=await fixture(t),r=await f.post('/api/ask/plan',{model:'my-ai-fast',messages:chat});
 assert.equal(r.status,200);
 const [sent]=f.asked;
 assert.equal(sent.messages[0].content,PLAN_SYSTEM,'the chat model’s own instructions must not end up in the plan');
 assert.match(sent.messages.at(-1).content,/Keep every price, number, time, name, color and limit/);
 assert.match(sent.messages.at(-1).content,/turned down or did not answer/);
 assert.match(sent.messages.at(-1).content,/latest version/);
 assert.equal(sent.options.temperature,0);
 assert.ok(sent.options.repeat_penalty>1,'a short chat must not send the model in circles');
 assert.equal(sent.think,false);
 assert.ok(sent.format.required.includes('questions'));
});

// Promise: ask-plan.js "Copy each rule into must in the same words the person used, one line per rule" —
// the owner's own words must reach the model, and the plan must not be written before questions are answered.
test('F042 the owner’s own words reach the plan request, and a bare idea gets questions instead of a plan',async t=>{
 const f=await fixture(t);
 const said='Two people can never book the same slot. Flat fix is $25.';
 await f.post('/api/ask/plan',{model:'my-ai-fast',messages:[{role:'user',content:said}]});
 const [sent]=f.asked;
 assert.ok(sent.messages.some(m=>m.role==='user'&&m.content.includes(said)),'the owner’s words must arrive unchanged');
 assert.match(sent.messages.at(-1).content,/same words the person used/);
 assert.match(sent.messages.at(-1).content,/one line per rule/);
 // A bare idea in the chat gets questions first, not a plan.
 const note=planningNote([{role:'user',content:'I want a booking page'}]);
 assert.match(note,/Ask at most 3 short questions/);
 assert.match(note,/Write no plan yet/);
 assert.doesNotMatch(note,/write the whole final plan now/);
 // Once they have answered, the plan is written now, with every price.
 const later=planningNote([{role:'user',content:'I want a booking page'},{role:'assistant',content:'What price?'},{role:'user',content:'$25'}]);
 assert.match(later,/write the whole final plan now/);
 assert.match(later,/every price, number and limit/);
 assert.doesNotMatch(later,/Write no plan yet/);
});

// Promise: ask-plan.js "If they changed their mind, write only the latest version" and "Keep every price, time,
// rule and limit exactly as they gave it. Use their latest answer when something changed."
test('F043 a changed mind is written as the latest version, and the latest price wins',async t=>{
 const f=await fixture(t,{reply:{...basePlan,must:['Flat fix costs $30','No payments']}});
 const messages=[{role:'user',content:'Plan a bike shop page. Flat fix is $25.'},{role:'assistant',content:'Got it.'},{role:'user',content:'Actually make it $30.'}];
 const r=await f.post('/api/ask/plan',{model:'my-ai-fast',messages});
 assert.equal(r.status,200);
 assert.deepEqual(r.data.must,['Flat fix costs $30','No payments']);
 const [sent]=f.asked;
 assert.match(sent.messages.at(-1).content,/latest version/);
 assert.match(sent.messages.at(-1).content,/changed their mind/);
 assert.ok(sent.messages.some(m=>m.role==='user'&&m.content.includes('$25')),'the earlier price must still be visible so the model can drop it');
 assert.ok(sent.messages.some(m=>m.role==='user'&&m.content.includes('$30')));
 // The plan itself keeps only the latest price the person gave.
 const plan=readPlan(JSON.stringify({...basePlan,must:['Flat fix costs $30']}),'Flat fix is $25. Actually make it $30.');
 assert.deepEqual(plan.must,['Flat fix costs $30']);
});

// Promise: ask-plan.js "a check may only contain exact amounts that the person gave" and "Do not invent
// example amounts, clock times or time zones, or work out results."
test('F044 a check with an invented amount or an invented clock time is left out, and the rest kept',async t=>{
 const f=await fixture(t,{reply:{...basePlan,tests:[
  'A $10 bill split by 3 shows $3.33 each',
  'A $1.10 bill for 1 person shows $1.10',
  'A 4:30 PM booking is accepted',
  'A booking at 8:59 is refused',
  'A 4 PM booking works',
  'A 16:00 booking works',
  'A 9:00 AM booking works',
  'Sunday is refused',
  'Reset clears the bill'
 ]}});
 const r=await f.post('/api/ask/plan',{model:'my-ai-fast',messages:[{role:'user',content:'Open 9 AM to 5pm. The last booking starts at 4 PM. A $1.10 bill for one person is $1.10.'}]});
 assert.equal(r.status,200);
 assert.deepEqual(r.data.checks,['A $1.10 bill for 1 person shows $1.10','A 4 PM booking works','A 16:00 booking works','A 9:00 AM booking works','Sunday is refused','Reset clears the bill']);
 // Whole numbers without a currency are not amounts, so "try 3 times" stays.
 const plain=readPlan(JSON.stringify({...basePlan,tests:['Try 3 times and it still works']}),'Try 3 times');
 assert.deepEqual(plain.checks,['Try 3 times and it still works']);
});

// Promise: ask-plan.js "The model gets sums wrong, and a wrong expected amount would fail a correct build" —
// an amount the person gave in a different form must still be recognised, and a wrong one dropped.
test('F045 an amount the person gave in dollars is kept, and a different amount is dropped',async t=>{
 const f=await fixture(t,{reply:{...basePlan,tests:['A $25 flat fix shows $25','A $30 flat fix shows $30','A $25 flat fix shows $20']}});
 const r=await f.post('/api/ask/plan',{model:'my-ai-fast',messages:[{role:'user',content:'A flat fix is 25 dollars.'}]});
 assert.equal(r.status,200);
 assert.deepEqual(r.data.checks,['A $25 flat fix shows $25']);
});

// Promise: ask-plan.js "The same goes for clock times: 'a 4:30 booking is accepted' may break a rule the
// person gave" and "9:00 in a chat can also mean 9 in the evening."
test('F046 a clock time the person gave in the evening is accepted in the morning form too',async t=>{
 const f=await fixture(t,{reply:{...basePlan,tests:['A 9:00 booking works','A 9 PM booking works','A 10:00 booking works','A 4:30 PM booking works']}});
 const r=await f.post('/api/ask/plan',{model:'my-ai-fast',messages:[{role:'user',content:'Open 9 PM to 11 PM.'}]});
 assert.equal(r.status,200);
 assert.deepEqual(r.data.checks,['A 9:00 booking works','A 9 PM booking works']);
});

// Promise: ask-plan.js PLANNING_RULES "Never ask about something they already told you, or about time zones,
// phone or name formats, storing data, tools, or looks" and "Never make up a price."
test('F047 the planning rules forbid invented prices, repeated questions and unasked features',async t=>{
 const f=await fixture(t),r=await f.post('/api/ask/plan',{model:'my-ai-fast',messages:chat});
 assert.equal(r.status,200);
 const rules=PLANNING_RULES;
 for(const rule of [/Never make up a price/i,/Never ask about something they already told you/i,/time zones/i,/Do not add buttons, features or data they did not ask for/i,/Lines must not contradict each other/i,/no code/i,/How to check it/i,/real calendar date/i,/computer's local time/i,/only one person can have something/i,/cancelled, it can be taken and cancelled again/i])assert.match(rules,rule);
 assert.match(PLAN_REQUEST,/Never ask about programming tools, looks, or extra features/);
 assert.match(PLAN_REQUEST,/Do not invent example amounts, clock times or time zones/);
});

// Promise: ask-plan.js "Only a chat about making a piece of software gets them. Everyday questions stay as
// they were." — planning rules must not leak into ordinary chats, and must stay for the answers.
test('F048 planning rules go only to chats about building software, and stay through the answers',async t=>{
 const f=await fixture(t,{chat:()=>new Response(JSON.stringify({message:{content:'ok'},done:true,done_reason:'stop'})+'\n')});
 const user=content=>({role:'user',content}),bot={role:'assistant',content:'What price?'};
 const sent=async messages=>{
  const response=await f.send({model:'my-ai-fast',messages});
  assert.equal(response.status,200);
  await response.text();
  return f.asked.at(-1).messages;
 };
 const bookings=/real calendar date/;
 for(const [messages,wanted] of [
  [[user('I want to build a tip calculator')],/Write no plan yet/],
  [[user('Plan a booking page'),bot,user('$20')],bookings],
  [[user('Plan a booking page. '+'Flat repair is $20. '.repeat(8))],bookings]
 ]){
  const [rules,...rest]=await sent(messages);
  assert.equal(rules.role,'system');
  assert.deepEqual(rest.slice(0,-1),messages.slice(0,-1));
  assert.ok(rest.at(-1).content.startsWith(messages.at(-1).content));
  assert.match(rest.at(-1).content,wanted);
  for(const rule of [/never both/i,/server/i,/real calendar date/i,/did not ask for/i,/no code/i])assert.match(rules.content,rule);
 }
 assert.doesNotMatch((await sent([user('Plan a tip calculator page. '+'You type the bill and pick a tip. '.repeat(5))])).at(-1).content,bookings,'booking rules only go with bookings');
 for(const text of ['Hello','What is the plan for dinner?','How tall is the Eiffel Tower?','Make my email sound nicer'])assert.deepEqual(await sent([user(text)]),[user(text)]);
 assert.equal(isPlanning([{role:'user',content:'Hello'}]),false);
 assert.equal(isPlanning([{role:'user',content:'Build me a booking page'}]),true);
});

// Promise: plan-build.js "The owner’s own words from the chat, oldest first. A small model wrote the plan
// above, with its checks, and can get things wrong. Where the two differ, follow the owner’s words, and the
// newest message first" and "Changed by the owner on the plan itself. These win over everything above".
test('F049 the team gets the owner’s own words, which win over the written plan, and hand changes win over both',async t=>{
 const f=await fixture(t),said='Two people can never book the same slot.\n\nFlat fix is $25';
 const r=await f.build({plan:{...basePlan,must:['Only two people can book the same slot','Flat fix costs $30'],said,changed:['Flat fix costs $30']}});
 assert.equal(r.status,202,r.error?.message);
 const goal=f.studio.get(r.data.chatId).state.goal;
 assert.ok(goal.includes(said),'the words must arrive unchanged');
 assert.match(goal,/own words[^\n]*follow (these|the owner)/i);
 assert.ok(goal.indexOf('Changed by the owner')>goal.indexOf(said));
 assert.match(goal,/Changed by the owner[^\n]*win[^\n]*\n- Flat fix costs \$30/);
 assert.equal((await f.build({requestId:'b2',plan:{...basePlan,said:5}})).status,400);
 assert.equal((await f.build({requestId:'b3',plan:{...basePlan,changed:'not a list'}})).status,400);
});

// Promise: plan-build.js "The stated goal stays the same for every plan. Dev Squad picks how to work from
// it, so a word like 'repair' in the plan cannot turn a new build into a bug fix."
test('F050 a plan that mentions repair still starts a new build, and the goal carries every rule and check',async t=>{
 const f=await fixture(t);
 const r=await f.build({plan:{...basePlan,about:'A booking page that repairs broken bikes.',must:['Flat fix costs $25','No payments'],checks:['A full slot is refused'],answers:[{question:'Print a receipt?',answer:'No'},{question:'Which font?',answer:''}]}});
 assert.equal(r.status,202,r.error?.message);
 const job=f.studio.get(r.data.chatId);
 assert.equal(job.state.developmentMethod.id,'bmad-style','Words like repair in the plan must not turn a new build into a bug fix');
 for(const words of ['Bike Bookings','repairs broken bikes','Customers','Flat fix costs $25','No payments','A full slot is refused','Print a receipt? No'])assert.ok(job.state.goal.includes(words),words);
 assert.match(job.state.goal,/Not decided yet[\s\S]*Which font\?/);
 assert.match(job.state.goal,/Main goal: build this new project end to end/);
 const text=planText('Bike Bookings',{...basePlan,about:'A booking page that repairs broken bikes.'});
 assert.match(text,/Main goal: build this new project end to end/);
 assert.ok(!/bug fix|repair the/i.test(text),'the goal must not be turned into a bug fix');
});
