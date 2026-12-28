import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';
import * as privacy from '../src/services/studio-privacy.js';

// Search services and the model are fixtures here. Nothing leaves this computer.
const mcp=(text,isError=false)=>new Response('event: message\ndata: '+JSON.stringify({jsonrpc:'2.0',id:1,result:{content:[{type:'text',text}],isError}})+'\n\n');
const EXA='Title: Node 26\nURL: https://nodejs.org/a\nPublished: 2026-12-17T00:00:00.000Z\nAuthor: N/A\nHighlights:\nNode 26.15.1 is out\n\n---\n\nmore of page one\n\n---\n\nTitle: Bad\nURL: javascript:alert(1)\nPublished: N/A\nAuthor: N/A\nHighlights:\nx\n\n---\n\nTitle: Inside\nURL: http://192.168.1.1/admin\nPublished: N/A\nAuthor: N/A\nHighlights:\nx';
const pages=results=>mcp(JSON.stringify({results}));
const page=(url,title='T')=>({url,title,publish_date:null,excerpts:['text']});
const reply=(...parts)=>new Response(parts.map(p=>JSON.stringify(p)).join('\n')+'\n');
const answer=()=>reply({message:{content:'It is 26.15.1 [1].'}},{done:true,done_reason:'stop'});

async function ask(t,{web={},messages=[{role:'user',content:'Latest Node.js version?'}],on=true,model=answer,env={}}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-askweb-')),out=[],chats=[];
 const fetchImpl=async(url,options)=>{
  if(url.startsWith('http://127.0.0.1:11434/')){
   if(url.endsWith('/api/tags'))return Response.json({models:[{name:'my-ai-fast:latest'}]});
   if(url.endsWith('/api/show'))return Response.json({parameters:''});
   const body=JSON.parse(options.body);chats.push(body);return body.stream?model():Response.json({message:{content:web.query||'better query'}});
  }
  const body=JSON.parse(options.body),call={host:new URL(url).host,tool:body.params.name,args:body.params.arguments,headers:options.headers};out.push(call);
  const handler=web[call.tool==='web_search'&&call.args.search_queries[0].startsWith('site:youtube.com')?'videos':call.tool];
  if(!handler)throw TypeError('fetch failed');
  return handler(call);
 };
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'db.sqlite'),WORKSPACE_DIR:path.join(dir,'workspace'),BACKUP_DIR:path.join(dir,'backups'),...env}),{fetchImpl});
 const server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port,token=(await(await fetch(base+'/api/console/session')).json()).data.token;
 const response=await fetch(base+'/api/ask/chat',{method:'POST',headers:{'content-type':'application/json','x-dashboard-token':token},body:JSON.stringify({model:'my-ai-fast',messages,...(on===null?{}:{web:on})})});
 const parts=response.ok?(await response.text()).trim().split('\n').map(line=>JSON.parse(line)):[];
 return {status:response.status,parts,out,chats,web:parts.find(p=>p.web)?.web,error:parts.find(p=>p.error)?.error,base,runtime,raw:JSON.stringify(parts),state:await(await fetch(base+'/api/ask/status',{headers:{'x-dashboard-token':token}})).json()};
}

test('nothing is sent to the internet unless web search is on',async t=>{
 for(const on of [null,false])assert.equal((await ask(t,{on})).out.length,0);
 assert.equal((await ask(t,{on:'yes'})).status,400);
});
test('the model answers from the pages found and the real links are returned',async t=>{
 const r=await ask(t,{web:{web_search_exa:()=>mcp(EXA)}});
 assert.deepEqual(r.web.sources,[{title:'Node 26',url:'https://nodejs.org/a',date:'2026-12-17'}]);
 assert.equal(r.web.query,'Latest Node.js version?');assert.ok(r.parts.some(p=>p.text?.includes('26.15.1')));
 const sent=r.chats.at(-1).messages;assert.equal(sent[0].role,'system');
 assert.match(sent.at(-1).content,/26\.15\.1 is out[\s\S]*more of page one[\s\S]*Latest Node\.js version\?/);
 assert.equal(r.out.length,1);assert.equal(r.chats.at(-1).tools,undefined);
});
test('the backup service is used when the first is at its free limit',async t=>{
 const r=await ask(t,{web:{web_search_exa:()=>mcp("You've hit Exa's free MCP rate limit.",true),web_search:()=>pages([page('https://example.org/b')])}});
 assert.equal(r.web.sources[0].url,'https://example.org/b');assert.deepEqual(r.out.map(c=>c.host),['mcp.exa.ai','mcp.parallel.ai']);
});
test('when every search fails it says so and the model never guesses',async t=>{
 const limit=()=>mcp('free rate limit',true);
 const full=await ask(t,{web:{web_search_exa:limit,web_search:limit}});
 assert.match(full.error,/free limit/);assert.equal(full.chats.length,0);
 const off=await ask(t);assert.match(off.error,/web search did not work/i);assert.equal(off.chats.length,0);
});
test('pictures come back with their pages when asked for, and unsafe addresses are dropped',async t=>{
 const image=(image_url,source_page_url='https://site.org/p')=>({title:'Red panda',image_url,source_page_url});
 const r=await ask(t,{messages:[{role:'user',content:'Show me pictures of red pandas'}],web:{web_search_exa:()=>mcp(EXA),image_search:()=>pages([image('https://img.org/1.jpg'),image('https://img.org/1.jpg'),image('http://img.org/2.jpg'),image('https://127.0.0.1/3.jpg'),image('data:image/png;base64,x')])}});
 assert.deepEqual(r.web.images,[{title:'Red panda',image:'https://img.org/1.jpg',url:'https://site.org/p'}]);
 assert.equal(r.out.find(c=>c.tool==='image_search').args.search_queries[0],'pictures of red pandas');
 assert.match(r.chats.at(-1).messages.at(-1).content,/pictures? (?:is|are) shown/i);
});
test('YouTube videos come back when asked for',async t=>{
 const r=await ask(t,{messages:[{role:'user',content:'Find me a video on changing a bike tire'}],web:{web_search_exa:()=>mcp(EXA),videos:()=>pages([page('https://www.youtube.com/watch?v=sGdu4fkrQ9M','Tyre - YouTube'),page('https://www.youtube.com/@channel'),page('https://youtu.be/c8g5LXUQwW8','Two'),page('https://evil.org/watch?v=sGdu4fkrQ9M')])}});
 assert.deepEqual(r.web.videos,[{title:'Tyre',id:'sGdu4fkrQ9M'},{title:'Two',id:'c8g5LXUQwW8'}]);
});
test('missing pictures are reported and the page answer still arrives',async t=>{
 const r=await ask(t,{messages:[{role:'user',content:'photos of Mars'}],web:{web_search_exa:()=>mcp(EXA)}});
 assert.deepEqual(r.web.images,[]);assert.match(r.web.note,/pictures/i);assert.ok(r.parts.some(p=>p.done));
});
test('a follow-up question is searched with what the chat was about',async t=>{
 const messages=[{role:'user',content:'Who won the 2026 F1 title?'},{role:'assistant',content:'Antonelli.'},{role:'user',content:'How old is he?'}];
 const r=await ask(t,{messages,web:{query:'"Kimi Antonelli age"\nextra',web_search_exa:()=>mcp(EXA)}});
 assert.equal(r.web.query,'Kimi Antonelli age');assert.equal(r.out[0].args.query,'Kimi Antonelli age');
 assert.match(r.chats.at(-1).messages.at(-1).content,/How old is he\?/);
});
test('searches carry no personal or project details',async t=>{
 const r=await ask(t,{web:{web_search_exa:()=>mcp('limit',true),web_search:()=>pages([page('https://example.org/b')])}});
 assert.equal(r.out.length,2);assert.ok(r.out.every(c=>!('session_id' in c.args)),'the service counts free searches by session, so none is made up');
 for(const c of r.out)assert.deepEqual(Object.keys(c.headers).sort(),['accept','content-type','user-agent']);
 assert.doesNotMatch(JSON.stringify(r.out),/devsquad|brandon/i);
});
test('the Ask page may load secure pictures but still runs only its own code',async t=>{
 const r=await ask(t,{on:false}),policy=(await fetch(r.base+'/ask')).headers.get('content-security-policy');
 assert.match(policy,/default-src 'self'/);assert.match(policy,/img-src 'self' https:/);assert.doesNotMatch(policy,/script-src|frame-src|connect-src|unsafe/);
});
const KEY='exa-test-key-123456',withKey={EXA_API_KEY:' '+KEY+' '};
test('the owner Exa key goes to Exa only and is never shown',async t=>{
 const r=await ask(t,{env:withKey,messages:[{role:'user',content:'pictures of Mars'}],web:{web_search_exa:()=>mcp(EXA)}});
 assert.deepEqual(r.out.map(c=>c.host).sort(),['mcp.exa.ai','mcp.parallel.ai']);
 for(const c of r.out)assert.equal(c.headers['x-api-key'],c.host==='mcp.exa.ai'?KEY:undefined);
 assert.equal(r.state.data.exaKey,true);assert.doesNotMatch(r.raw+JSON.stringify(r.state)+JSON.stringify(r.chats),/exa-test-key/);
 assert.ok(privacy.workspaceCredentialValues(r.runtime.team).includes(KEY),'the key is blanked out of saved text');
});
test('without a key nothing changes',async t=>{
 const r=await ask(t,{env:{EXA_API_KEY:'  '},web:{web_search_exa:()=>mcp(EXA)}});
 assert.equal(r.state.data.exaKey,false);assert.ok(!('x-api-key' in r.out[0].headers));
});
for(const [name,code,expected] of [['a wrong key',401,/key was not accepted/],['used-up credit',402,/credit is used up/]])test(name+' is explained while the backup still answers',async t=>{
 const refuse=()=>mcp('web_search_exa error ('+code+'): refused '+KEY,true),backup=()=>pages([page('https://example.org/b')]);
 const r=await ask(t,{env:withKey,web:{web_search_exa:refuse,web_search:backup}});
 assert.equal(r.web.sources[0].url,'https://example.org/b');assert.match(r.web.note,expected);
 const none=await ask(t,{env:withKey,web:{web_search_exa:refuse}});
 assert.match(none.error,expected);assert.doesNotMatch(r.raw+none.raw,/exa-test-key/);assert.equal(none.chats.length,0);
});
test('a key with stray characters is refused at startup without repeating it',()=>{
 assert.throws(()=>loadConfig({DATABASE_PATH:'a/db',WORKSPACE_DIR:'b',BACKUP_DIR:'c',EXA_API_KEY:'bad key'}),error=>/EXA_API_KEY/.test(error.message)&&!/bad key/.test(error.message));
});
