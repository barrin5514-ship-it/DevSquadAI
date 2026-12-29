import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createApp} from '../../src/app.js';
import {loadConfig} from '../../src/config/index.js';
import {readExa} from '../../src/services/web-search.js';

const mcp=(text,isError=false)=>new Response('event: message\ndata: '+JSON.stringify({jsonrpc:'2.0',id:1,result:{content:[{type:'text',text}],isError}})+'\n\n');
const pages=results=>mcp(JSON.stringify({results}));
const page=(url,title='T',extra={})=>({url,title,publish_date:null,excerpts:['text'],...extra});
const reply=(...parts)=>new Response(parts.map(p=>JSON.stringify(p)).join('\n')+'\n');
const answer=()=>reply({message:{content:'It is 26.15.1 [1].'}},{done:true,done_reason:'stop'});
const EXA='Title: Node 26\nURL: https://nodejs.org/a\nPublished: 2026-12-17T00:00:00.000Z\nAuthor: N/A\nHighlights:\nNode 26.15.1 is out';
// Exa replies in the plain-text block format, not JSON.
const exaBlocks=list=>mcp(list.map(r=>`Title: ${r.title}\nURL: ${r.url}\nPublished: ${r.date||'N/A'}\nAuthor: N/A\nHighlights:\n${r.text||'text'}`).join('\n\n---\n\n'));

async function ask(t,{web={},messages=[{role:'user',content:'Latest Node.js version?'}],on=true,model=answer,env={}}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-strict-web-')),out=[],chats=[];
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
 const parts=response.ok?(await response.text()).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)):[];
 return {status:response.status,parts,out,chats,web:parts.find(p=>p.web)?.web,error:parts.find(p=>p.error)?.error,raw:JSON.stringify(parts)};
}

// Promise: web-search.js comment "Results are strangers' text, so only ordinary public web addresses are kept" / address().
test('D11 search keeps only ordinary public web addresses and drops private, numeric and credential ones',()=>{
 const ok=u=>{const r=readExa('Title: T\nURL: '+u+'\nPublished: N/A\nHighlights:\nx');return r.length===1?r[0].url:null;};
 assert.equal(ok('http://example.com/a'),'http://example.com/a');
 assert.equal(ok('HTTPS://Example.COM/path'),'https://example.com/path');
 assert.equal(ok('https://example.com./x'),'https://example.com./x');
 assert.equal(ok('https://user:pw@example.com/'),null);
 assert.equal(ok('https://user@example.com/'),null);
 assert.equal(ok('https://127.0.0.1/'),null);
 assert.equal(ok('http://10.0.0.5/'),null);
 assert.equal(ok('http://printer.local/'),null);
 assert.equal(ok('http://box.home.arpa/'),null);
 assert.equal(ok('https://intranet/'),null);
 assert.equal(ok('https://example.com/'+'a'.repeat(2001)),null);
 assert.equal(ok('file:///etc/passwd'),null);
});

// Promise: web-search.js webSearch() dedupes by URL and caps pages at PAGES=5.
test('D12 search returns at most five unique pages even when both services return more',async t=>{
 const many=(prefix,count)=>Array.from({length:count},(_,i)=>page(prefix+(i+1)));
 const r=await ask(t,{web:{web_search_exa:()=>exaBlocks(many('https://exa.example.com/p',7)),web_search:()=>pages(many('https://backup.example.com/p',7))}});
 assert.equal(r.web.sources.length,5);
 assert.deepEqual(r.web.sources.map(s=>s.url),['https://exa.example.com/p1','https://exa.example.com/p2','https://exa.example.com/p3','https://exa.example.com/p4','https://exa.example.com/p5']);
 assert.equal(r.out.length,1,'the backup is not called once Exa returns pages');
 // duplicates inside one service collapse too
 const dup=await ask(t,{web:{web_search_exa:()=>exaBlocks([page('https://a.example.com/1'),page('https://a.example.com/1','Again'),page('https://a.example.com/2')])}});
 assert.deepEqual(dup.web.sources.map(s=>s.url),['https://a.example.com/1','https://a.example.com/2']);
});

// Promise: web-search.js call() reads JSON-RPC replies carried in SSE lines; ask-chat sends the found pages to the model.
test('D13 an SSE reply whose data line is not first still feeds the answer',async t=>{
 const sse=()=>new Response('event: message\nid: 1\ndata: '+JSON.stringify({jsonrpc:'2.0',id:1,result:{content:[{type:'text',text:EXA}],isError:false}})+'\n\n');
 const r=await ask(t,{web:{web_search_exa:sse}});
 assert.equal(r.web.sources.length,1);
 assert.equal(r.web.sources[0].url,'https://nodejs.org/a');
 assert.match(r.chats.at(-1).messages.at(-1).content,/Node 26\.15\.1 is out/);
});

// Promise: ask-chat.js withFiles() comment "Attachments are added last, so a web search never sees them."
test('D14 web search never receives or sees an attached file, and the model still gets it',async t=>{
 const files='SECRET PROJECT PLAN 12345';
 const r=await ask(t,{messages:[{role:'user',content:'Summarise this document about Node',files}],web:{web_search_exa:()=>mcp(EXA)}});
 assert.ok(r.out.length>=1);
 assert.equal(r.web.query,'Summarise this document about Node');
 assert.equal(r.out[0].args.query,'Summarise this document about Node');
 assert.doesNotMatch(JSON.stringify(r.out),/SECRET PROJECT PLAN/);
 const sent=r.chats.at(-1).messages;
 assert.match(sent.at(-1).content,/SECRET PROJECT PLAN 12345/);
 assert.match(sent.at(-1).content,/Node 26\.15\.1 is out/);
});

// Promise: web-search.js result() slices a page's text to PAGE_CHARS=2400 before the model reads it.
test('D15 very long page text is cut to 2400 characters before reaching the model',async t=>{
 const long='x'.repeat(5000)+'TAILMARK';
 const r=await ask(t,{web:{web_search_exa:()=>exaBlocks([page('https://long.example.com/a','Long',{text:long})])}});
 const sent=r.chats.at(-1).messages.at(-1).content;
 assert.ok(sent.includes('x'.repeat(2400)),'the first 2400 characters are kept');
 assert.ok(!sent.includes('x'.repeat(2401)),'no more than 2400 characters of page text');
 assert.ok(!sent.includes('TAILMARK'));
});

// Promise: web-search.js request regex /\b(?:images?|pictures?|photos?|pics?)\b/i decides whether to look for pictures.
test('D16 picture searches run only for picture wording and never for plain questions',async t=>{
 const run=async content=>{
  const r=await ask(t,{messages:[{role:'user',content}],web:{web_search_exa:()=>mcp(EXA),image_search:()=>pages([{title:'P',image_url:'https://img.example.com/1.jpg',source_page_url:'https://site.example.com/p'}])}});
  return r.out.some(c=>c.tool==='image_search');
 };
 assert.equal(await run('Latest Node.js version?'),false);
 assert.equal(await run('Show me pictures of red pandas'),true);
 assert.equal(await run('photos of Mars'),true);
 assert.equal(await run('a pic of a red panda'),true);
});

// Promise: web-search.js request regex /\bvideos?\b(?!\s+(?:games?|cards?|edit))|\byoutube\b/i says whether to look for videos.
test('D17 videos are searched only for real video wording, not video games, cards or editing',async t=>{
 const run=async content=>{
  const r=await ask(t,{messages:[{role:'user',content}],web:{web_search_exa:()=>mcp(EXA),videos:()=>pages([page('https://www.youtube.com/watch?v=sGdu4fkrQ9M','T - YouTube')])}});
  return r.out.some(c=>c.tool==='web_search'&&c.args.search_queries[0].startsWith('site:youtube.com'));
 };
 assert.equal(await run('best video games of 2026'),false);
 assert.equal(await run('simple video cards for a PC'),false);
 assert.equal(await run('video editing tips'),false);
 assert.equal(await run('a video about bike tires'),true);
 assert.equal(await run('youtube on bike tires'),true);
});

// Promise: ask-chat.js sends a {done:true,...} line and the search note when every page source fails but media is found.
test('D18 with no pages found but pictures found, the answer still completes with a note about missing pages',async t=>{
 const r=await ask(t,{messages:[{role:'user',content:'Show me pictures of red pandas'}],web:{web_search_exa:()=>mcp('limit',true),web_search:()=>mcp('limit',true),image_search:()=>pages([{title:'Red panda',image_url:'https://img.example.com/1.jpg',source_page_url:'https://site.example.com/p'}])}});
 assert.equal(r.web.sources.length,0);
 assert.equal(r.web.images.length,1);
 assert.match(r.web.note,/No pages/i);
 assert.ok(r.parts.some(p=>p.done));
 assert.ok(!r.error);
});

// Promise: ask-chat.js catch sends "The web search did not work..." when headers are already sent, and search() says a search failed.
test('D19 when every search source fails after work starts, the stream reports the web search failure',async t=>{
 const r=await ask(t,{web:{web_search_exa:()=>mcp('limit',true),web_search:()=>mcp('limit',true)}});
 assert.equal(r.status,200);
 assert.match(r.error,/The web search did not work/);
 assert.ok(r.parts.some(p=>p.status==='Searching the web…'));
 assert.equal(r.chats.length,0);
});

// Safety: the owner would lose the text of saved pages if a date or excerpt were read wrong from Exa's blocks.
test('D20 Exa blocks read the date and every question about odd input',()=>{
 // a block with no URL is dropped; a block with no highlights keeps its title and empty text; bad dates are dropped
 const mixed='Title: No URL here\nPublished: 2026-01-01\nHighlights:\nx\n\n---\n\nTitle: No highlights\nURL: https://example.com/3\nPublished: N/A';
 const m=readExa(mixed);
 assert.equal(m.length,1);
 assert.equal(m[0].url,'https://example.com/3');
 assert.equal(m[0].date,'');
 assert.equal(m[0].text,'');
 // a date is read from the start of the Published field, and a title is trimmed to 200 characters
 const dated='Title: '+('T'.repeat(300))+'\nURL: https://example.com/4\nPublished: 2026-01-02T10:00:00.000Z\nHighlights:\nBody';
 const d=readExa(dated);
 assert.equal(d.length,1);
 assert.equal(d[0].date,'2026-01-02');
 assert.equal(d[0].title.length,200);
 assert.equal(d[0].text,'Body');
 // a block whose URL is unsafe is dropped even when it has a title and highlights
 const unsafe='Title: Bad\nURL: javascript:alert(1)\nPublished: 2026-01-01\nHighlights:\nx\n\n---\n\nTitle: Good\nURL: https://example.com/5\nPublished: 2026-01-01\nHighlights:\ny';
 const u=readExa(unsafe);
 assert.equal(u.length,1);
 assert.equal(u[0].url,'https://example.com/5');
});
