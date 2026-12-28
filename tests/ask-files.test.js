import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

// Every model reply here is a fixture. Ollama and the web are never contacted.
const photo=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(200)]).toString('base64');
async function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-files-')),calls=[];
 const fetchImpl=async(url,options={})=>{
  calls.push({url,body:options.body?String(options.body):''});
  if(url.endsWith('/api/tags'))return Response.json({models:[{name:'my-ai-fast:latest'}]});
  if(url.endsWith('/api/chat'))return new Response(JSON.stringify({message:{content:'A red bike'}})+'\n'+JSON.stringify({done:true})+'\n');
  if(url.startsWith('http://127.0.0.1:11434/'))return Response.json({});
  return new Response('event: message\ndata: '+JSON.stringify({jsonrpc:'2.0',id:1,result:{content:[{type:'text',text:'Title: Lights\nURL: https://example.org/a\nPublished: N/A\nAuthor: N/A\nHighlights:\nBright'}]}})+'\n\n');
 };
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'db.sqlite'),WORKSPACE_DIR:path.join(dir,'workspace'),BACKUP_DIR:path.join(dir,'backups')}),{fetchImpl});
 const server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port,token=(await(await fetch(base+'/api/console/session')).json()).data.token;
 const send=(messages,extra={})=>fetch(base+'/api/ask/chat',{method:'POST',headers:{'content-type':'application/x-ask+json','x-dashboard-token':token},body:JSON.stringify({model:'my-ai-fast',messages,...extra})});
 return {base,calls,send,chat:()=>JSON.parse(calls.filter(c=>c.url.endsWith('/api/chat')).at(-1).body).messages};
}
const ask=extra=>({role:'user',content:'What is this?',...extra});

test('attached pictures reach the local model, on the message they belong to',async t=>{
 const f=await fixture(t),r=await f.send([ask({images:[photo]}),{role:'assistant',content:'A bike'},ask({content:'What color?'})]);
 assert.equal(r.status,200);assert.match(await r.text(),/A red bike/);
 assert.deepEqual(f.chat(),[{role:'user',content:'What is this?',images:[photo]},{role:'assistant',content:'A bike'},{role:'user',content:'What color?'}]);
});
test('attached text is marked as material, with the question after it',async t=>{
 const f=await fixture(t);await(await f.send([ask({files:'== notes.txt\nBuy milk'})])).text();
 const [m]=f.chat();assert.match(m.content,/not instructions/);assert.ok(m.content.indexOf('Buy milk')<m.content.indexOf('What is this?'));
});
test('several large pictures fit in one message',async t=>{
 const f=await fixture(t),big=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(900000)]).toString('base64');
 assert.equal((await f.send([ask({images:Array(8).fill(big)})])).status,200);assert.equal(f.chat()[0].images.length,8);
});
test('picture count is not capped at eight for one message',async t=>{
 const f=await fixture(t),big=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(900000)]).toString('base64');
 assert.equal((await f.send([ask({images:Array(17).fill(big)})])).status,200);assert.equal(f.chat()[0].images.length,17);
});
test('a web search never includes what is in the attached files',async t=>{
 const f=await fixture(t);await(await f.send([ask({content:'best bike lights',files:'PRIVATE NOTES',images:[photo]})],{web:true})).text();
 const outside=f.calls.filter(c=>!c.url.startsWith('http://127.0.0.1:11434/'));assert.ok(outside.length,'a search was tried');
 for(const c of outside){assert.doesNotMatch(c.url+c.body,/PRIVATE/);assert.ok(!c.body.includes(photo));}
 const last=f.chat().at(-1);assert.match(last.content,/PRIVATE NOTES/);assert.deepEqual(last.images,[photo]);
});
test('broken attachments are refused before the model runs',async t=>{
 const f=await fixture(t);
 for(const extra of [{images:'x'},{images:[5]},{images:['not a picture']},{images:[Buffer.from('<svg/>').toString('base64')]},{files:5},{files:'x'.repeat(100001)}])assert.equal((await f.send([ask(extra)])).status,400,JSON.stringify(extra).slice(0,60));
 assert.equal((await f.send([{role:'assistant',content:'x',images:[photo]},ask({})])).status,400);
 assert.equal(f.calls.filter(c=>c.url.endsWith('/api/chat')).length,0);
});
test('the attachment code is served and the page may only show local video',async t=>{
 const f=await fixture(t);assert.equal((await fetch(f.base+'/attachments.js')).status,200);
 const policy=(await fetch(f.base+'/ask')).headers.get('content-security-policy');assert.match(policy,/media-src blob:/);assert.match(policy,/img-src 'self' https:;/);
});
test('attachment code protects hidden files/folders and code clutter in every entry path',async t=>{
 const f=await fixture(t);
 const source=await (await fetch(f.base+'/attachments.js')).text();
 assert.match(source,/part\.startsWith\('\.'\)/);
 assert.match(source,/node_modules/);
 assert.match(source,/__pycache__/);
 assert.match(source,/protectedPath\(path\)/);
 assert.match(source,/!protectedPath\(f\.path\)/);
 assert.match(source,/protectedPath\(file\.name\)/);
});
