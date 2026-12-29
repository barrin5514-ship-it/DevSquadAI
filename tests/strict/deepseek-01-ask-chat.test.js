import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createApp} from '../../src/app.js';
import {loadConfig} from '../../src/config/index.js';

// Every model reply here is a fixture. Ollama and the web are never contacted.
const LOCAL=[{name:'my-ai:latest'},{name:'my-ai-fast:latest'}];
const written={about:'A booking page for a bike shop.',users:'Customers and the owner',must:['Flat fix costs $25','No payments'],tests:['A full slot is refused'],name:'Bike Bookings',questions:['Print a receipt?']};
const chat=[{role:'user',content:'Plan a bike shop page'},{role:'assistant',content:'Sure'},{role:'user',content:'Flat fix is $25'}];
async function fixture(t,{models=LOCAL,reply=written,raw,chatImpl}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-strict-')),calls=[];
 const fetchImpl=async(url,options={})=>{
  calls.push({url,body:options.body?String(options.body):''});
  assert.ok(url.startsWith('http://127.0.0.1:11434/'),'Ask may only contact local Ollama');
  if(!models)throw TypeError('fetch failed');
  if(url.endsWith('/api/tags'))return Response.json({models});
  if(url.endsWith('/api/show'))return Response.json({parameters:'num_ctx                        16384'});
  if(url.endsWith('/api/chat'))return chatImpl?chatImpl(options):Response.json({message:{content:raw??JSON.stringify(reply)},done:true,done_reason:'stop'});
  return Response.json({});
 };
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'db.sqlite'),WORKSPACE_DIR:path.join(dir,'workspace'),BACKUP_DIR:path.join(dir,'backups')}),{fetchImpl});
 const server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port,token=(await(await fetch(base+'/api/console/session')).json()).data.token;
 const post=async(route,body,headers={'x-dashboard-token':token})=>{const r=await fetch(base+route,{method:'POST',headers:{'content-type':'application/x-ask+json',...headers},body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
 const plan=(body={})=>post('/api/ask/plan',{model:'my-ai-fast',messages:chat,...body});
 const asked=()=>calls.filter(c=>c.url.endsWith('/api/chat')).map(c=>JSON.parse(c.body));
 return {base,token,calls,post,plan,asked};
}

test('D01 a plan request with a damaged or oversized attachment is refused before the model runs',async t=>{
 // Promise: checkChat in ask-chat.js refuses broken attachments and oversized files before any model call.
 const f=await fixture(t);
 for(const messages of [
  [{role:'user',content:'Plan it',images:'x'}],
  [{role:'user',content:'Plan it',images:['not a picture']}],
  [{role:'user',content:'Plan it',files:5}],
  [{role:'user',content:'Plan it',files:'x'.repeat(100001)}],
  [{role:'assistant',content:'Sure',files:'notes'}],
 ])assert.equal((await f.plan({messages})).status,400,JSON.stringify(messages).slice(0,60));
 assert.equal(f.asked().length,0);
});

test('D02 a plan request with a missing or non-boolean web flag is still accepted, and web search never runs',async t=>{
 // Promise: /plan in ask-chat.js takes only model and messages; web search is a /chat-only feature.
 const f=await fixture(t);
 for(const web of [undefined,true,'yes'])assert.equal((await f.plan({web})).status,200,String(web));
 assert.equal(f.asked().length,3);
 for(const c of f.calls)assert.ok(c.url.startsWith('http://127.0.0.1:11434/'),'planning must not search the web');
});

test('D03 a plan request when the chosen model is not installed is refused with 409 and no model call',async t=>{
 // Promise: /plan in ask-chat.js answers 409 "<model> is not installed in Ollama." when installed() lacks the model.
 const f=await fixture(t,{models:[{name:'my-ai:latest'}]});
 const r=await f.plan();
 assert.equal(r.status,409);assert.match(r.error.message,/my-ai-fast is not installed/);
 assert.equal(f.asked().length,0);
});

test('D04 a plan request when Ollama is closed gives a clear 503 message',async t=>{
 // Promise: /plan in ask-chat.js turns a failed Ollama call into 503 "Ollama is not running. Open the Ollama app, then try again."
 const f=await fixture(t,{models:null});
 const r=await f.plan();
 assert.equal(r.status,503);assert.match(r.error.message,/Ollama is not running/);
});

test('D05 a plan with no "about" is reported as a bad plan, not shown half finished',async t=>{
 // Promise: readPlan in ask-plan.js throws 'Empty plan' when about is blank; /plan answers 502.
 const f=await fixture(t,{reply:{...written,about:'   '}});
 const r=await f.plan();
 assert.equal(r.status,502);assert.match(r.error.message,/plan/i);
});

test('D06 a plan with duplicate, blank and overlong entries is cleaned up and capped',async t=>{
 // Promise: lines() in ask-plan.js trims, removes blanks and repeats, and caps must at 100, questions at 3, tests at 100.
 const many=Array.from({length:120},(_,i)=>'Feature '+i);
 const f=await fixture(t,{reply:{...written,must:['Flat fix costs $25','  Flat   fix costs $25 ','',...many],questions:['A?','B?','C?','D?','E?'],tests:['A full slot is refused','A full slot is refused',...many]}});
 const r=await f.plan();
 assert.equal(r.status,200);
 assert.equal(r.data.must.length,100);
 assert.equal(r.data.must[0],'Flat fix costs $25');
 assert.equal(r.data.must.filter(m=>m==='Flat fix costs $25').length,1);
 assert.ok(!r.data.must.includes(''));
 assert.deepEqual(r.data.questions,['A?','B?','C?']);
 assert.equal(r.data.checks.length,100);
 assert.equal(r.data.checks[0],'A full slot is refused');
});

test('D07 a check with an amount the person gave in an attached file is kept',async t=>{
 // Promise: /plan in ask-chat.js passes each user message plus its files to readPlan as "said", so amounts in attachments count.
 const f=await fixture(t,{reply:{...written,tests:['A $12.50 ticket shows $12.50','A $99.99 ticket shows $99.99']}});
 const r=await f.plan({messages:[{role:'user',content:'Plan a ticket page',files:'Ticket price is $12.50'}]});
 assert.equal(r.status,200);
 assert.deepEqual(r.data.checks,['A $12.50 ticket shows $12.50']);
});

test('D08 a plan request that ends with an assistant message is accepted, and the model sees the whole chat in order',async t=>{
 // Promise: /plan in ask-chat.js does not require the last message to be from the user, and sends the chat in order after the system prompt.
 const f=await fixture(t);
 const r=await f.plan({messages:chat.slice(0,2)});
 assert.equal(r.status,200);
 const [sent]=f.asked();
 assert.equal(sent.messages[0].role,'system');
 assert.deepEqual(sent.messages.slice(1,3),chat.slice(0,2));
 assert.equal(sent.messages.at(-1).role,'user');
});

test('D09 a plan request with a message over the character limit is refused before the model runs',async t=>{
 // Promise: checkChat in ask-chat.js refuses any message over MAX_CHARS (100,000) with 400.
 const f=await fixture(t);
 const r=await f.plan({messages:[{role:'user',content:'x'.repeat(100001)}]});
 assert.equal(r.status,400);
 assert.equal(f.asked().length,0);
});

test('D10 a plan request with a non-array messages field or a null message is refused before the model runs',async t=>{
 // Promise: checkChat in ask-chat.js refuses a missing or non-array messages list and any null message with 400.
 const f=await fixture(t);
 for(const messages of [undefined,'hello',[null],[{role:'user',content:'Plan it'},null]])
  assert.equal((await f.plan({messages})).status,400,JSON.stringify(messages));
 assert.equal(f.asked().length,0);
});
