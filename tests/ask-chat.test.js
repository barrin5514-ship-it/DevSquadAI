import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

// Every model reply in this file is a fixture. Ollama itself is never contacted.
const LOCAL=[{name:'my-ai:latest'},{name:'my-ai-fast:latest'},{name:'other:latest'}];
const lines=(...parts)=>new Response(parts.map(p=>JSON.stringify(p)).join('\n')+'\n');
async function fixture(t,{models=LOCAL,chat}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-ask-')),calls=[];
 const fetchImpl=async(url,options)=>{
  calls.push({url,options,body:options.body?JSON.parse(options.body):null});
  assert.ok(url.startsWith('http://127.0.0.1:11434/'),'Ask may only contact local Ollama');
  if(!models)throw TypeError('fetch failed');
  if(url.endsWith('/api/tags'))return Response.json({models});
  if(url.endsWith('/api/show'))return Response.json({parameters:'num_ctx                        16384'});
  return chat(options);
 };
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'db.sqlite'),WORKSPACE_DIR:path.join(dir,'workspace'),BACKUP_DIR:path.join(dir,'backups')}),{fetchImpl});
 const server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port,token=(await(await fetch(base+'/api/console/session')).json()).data.token;
 const send=(body,options={})=>fetch(base+'/api/ask/chat',{method:'POST',headers:{'content-type':'application/json','x-dashboard-token':token},body:JSON.stringify(body),...options});
 return {base,token,calls,send,runtime};
}
const hello={model:'my-ai-fast',messages:[{role:'user',content:'Hello'}]};

test('Ask page, assets and the sidebar entry are served',async t=>{
 const f=await fixture(t),page=await fetch(f.base+'/ask');
 assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/default-src 'self'/);assert.match(await page.text(),/href="\/team">Build/);
 for(const asset of ['/ask.js','/ask-plan.js','/ask-chats.js','/ask.css'])assert.equal((await fetch(f.base+asset)).status,200);
 assert.match(await(await fetch(f.base+'/team')).text(),/action="\/ask"/);
});
test('status offers only the two local models, fast one first',async t=>{
 const f=await fixture(t),get=headers=>fetch(f.base+'/api/ask/status',{headers});
 assert.equal((await get({})).status,403);
 assert.deepEqual((await(await get({'x-dashboard-token':f.token})).json()).data,{running:true,models:[{name:'my-ai-fast',context:16384},{name:'my-ai',context:16384}],exaKey:false,pictures:false,edits:false,swaps:false});
});
test('replies stream through without hidden reasoning or project records',async t=>{
 const f=await fixture(t,{chat:()=>lines({message:{content:'',thinking:'SECRET REASONING'}},{message:{content:'Hi '}},{message:{content:'there'}},{done:true,done_reason:'stop',eval_count:50,eval_duration:1e9})});
 const response=await f.send(hello),text=await response.text();
 assert.equal(response.status,200);assert.doesNotMatch(text,/SECRET/);
 assert.deepEqual(text.trim().split('\n').map(line=>JSON.parse(line)),[{text:'Hi '},{text:'there'},{done:true,cut:false,speed:50}]);
 const sent=f.calls.at(-1).body;assert.equal(sent.think,false);assert.equal(sent.model,'my-ai-fast');assert.equal(sent.tools,undefined);
 assert.equal(f.runtime.db.prepare('SELECT count(*) n FROM projects').get().n,0);
});
test('other models, cloud models and malformed messages are refused before the model runs',async t=>{
 const f=await fixture(t,{models:[{name:'my-ai-fast:latest',remote_host:'https://ollama.com'}],chat:()=>{throw Error('must not run');}});
 assert.equal((await f.send(hello)).status,409);
 for(const body of [{...hello,model:'other'},{...hello,messages:[]},{...hello,messages:[{role:'system',content:'x'}]},{...hello,messages:[{role:'user',content:' '}]},{...hello,messages:[{role:'assistant',content:'x'}]},{...hello,messages:[null]}])assert.equal((await f.send(body)).status,400);
 assert.equal((await f.send(hello,{headers:{'content-type':'application/json'}})).status,403);
 assert.ok(!f.calls.some(c=>c.url.endsWith('/api/chat')));
});
test('a stopped Ollama gives a clear message',async t=>{
 const f=await fixture(t,{models:null}),response=await f.send(hello);
 assert.equal(response.status,503);assert.match((await response.json()).error.message,/Ollama is not running/);
 assert.deepEqual((await(await fetch(f.base+'/api/ask/status',{headers:{'x-dashboard-token':f.token}})).json()).data,{running:false,models:[],exaKey:false,pictures:false,edits:false,swaps:false});
});
test('an Ollama that is only slow is waited for longer, and is not called stopped',async t=>{
 const limits=[],real=AbortSignal.timeout;t.mock.method(AbortSignal,'timeout',ms=>{limits.push(ms);return real.call(AbortSignal,ms);});
 const f=await fixture(t,{chat:()=>{throw new DOMException('slow','TimeoutError');}}),response=await f.send(hello);
 assert.equal(response.status,503);const {message}=(await response.json()).error;
 assert.match(message,/running slowly.*busy/);assert.doesNotMatch(message,/not running/);assert.ok(Math.max(...limits)>=20000);
});
test('a reply that ends early is reported as an error',async t=>{
 const f=await fixture(t,{chat:()=>lines({message:{content:'Half'}})});
 assert.match(await(await f.send(hello)).text(),/stopped before finishing/);
});
test('Stop in the browser also stops the model',async t=>{
 let stopped;const aborted=new Promise(resolve=>{stopped=resolve;});
 const f=await fixture(t,{chat:({signal})=>new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('{"message":{"content":"Hi"}}\n'));signal.addEventListener('abort',()=>{c.error(signal.reason);stopped(true);});}}))});
 const browser=new AbortController(),response=await f.send(hello,{signal:browser.signal});
 await response.body.getReader().read();browser.abort();
 assert.equal(await Promise.race([aborted,new Promise(resolve=>{setTimeout(resolve,3000,false);})]),true);
});
test('Ask gets its planning rules only in a chat about something to build, and keeps them for the answers',async t=>{
 const f=await fixture(t,{chat:()=>lines({message:{content:'ok'}},{done:true,done_reason:'stop'})}),user=content=>({role:'user',content}),bot={role:'assistant',content:'What price?'};
 const sent=async messages=>{await(await f.send({model:'my-ai-fast',messages})).text();return f.calls.at(-1).body.messages;};
 const bookings=/real calendar date/;
 for(const [messages,wanted] of [[[user('I want to build a tip calculator')],/Write no plan yet/],[[user('Plan a booking page'),bot,user('$20')],bookings],[[user('Plan a booking page. '+'Flat repair is $20. '.repeat(8))],bookings]]){
  const [rules,...chat]=await sent(messages);assert.equal(rules.role,'system');assert.deepEqual(chat.slice(0,-1),messages.slice(0,-1));assert.ok(chat.at(-1).content.startsWith(messages.at(-1).content));
  assert.match(chat.at(-1).content,wanted);
  for(const rule of [/never both/i,/server/i,/real calendar date/i,/did not ask for/i,/no code/i])assert.match(rules.content,rule);
 }
 assert.doesNotMatch((await sent([user('Plan a tip calculator page. '+'You type the bill and pick a tip. '.repeat(5))])).at(-1).content,bookings,'booking rules only go with bookings');
 for(const text of ['Hello','What is the plan for dinner?','How tall is the Eiffel Tower?','Make my email sound nicer'])assert.deepEqual(await sent([user(text)]),[user(text)]);
});
