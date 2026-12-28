import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

// SIMULATION: a stand-in engine is started as a real program. No real picture is drawn.
const engine=fileURLToPath(new URL('./fixtures/fake-picture-engine.mjs',import.meta.url));
const alive=pid=>{assert.ok(Number.isInteger(pid),'the engine was started');try{process.kill(pid,0);return true;}catch{return false;}};
async function until(check,ms=5000){const end=Date.now()+ms;while(Date.now()<end){if(await check())return true;await new Promise(r=>setTimeout(r,25));}return false;}
async function fixture(t,{mode='ok',installed=true,options={}}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-pictures-')),folder=path.join(dir,'engine'),ollama=[];
 if(installed)for(const file of ['python_embeded/python.exe','ComfyUI/main.py','ComfyUI/models/checkpoints/Realistic_Vision_V6.0_NV_B1_fp16.safetensors','ComfyUI/models/vae/vae-ft-mse-840000-ema-pruned.safetensors']){fs.mkdirSync(path.dirname(path.join(folder,file)),{recursive:true});fs.writeFileSync(path.join(folder,file),'');}
 const fetchImpl=async(url,request={})=>{
  ollama.push({url,body:request.body&&JSON.parse(request.body)});
  if(url.endsWith('/api/tags'))return Response.json({models:[{name:'my-ai-fast:latest'}]});
  if(url.endsWith('/api/ps'))return Response.json({models:[{name:'my-ai-fast:latest'},{name:'someone-else:latest'}]});
  if(url.endsWith('/api/show'))return Response.json({parameters:''});
  if(url.endsWith('/api/chat'))return new Response(JSON.stringify({message:{content:'Hi'}})+'\n'+JSON.stringify({done:true})+'\n');
  return Response.json({});
 };
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'data','db.sqlite'),WORKSPACE_DIR:path.join(dir,'workspace'),BACKUP_DIR:path.join(dir,'backups'),...(installed===null?{}:{PICTURE_ENGINE_FOLDER:folder})}),{fetchImpl,pictureOptions:{command:[process.execPath,engine],env:{FAKE_PICTURE_MODE:mode},pollMs:15,startMs:4000,...options}});
 const server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port,token=(await(await fetch(base+'/api/console/session')).json()).data.token,headers={'content-type':'application/json','x-dashboard-token':token};
 const calls=()=>{try{return fs.readFileSync(path.join(dir,'data','pictures','calls.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));}catch{return [];}};
 let closed=false;const close=async()=>{if(closed)return;closed=true;server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.db.close();};
 t.after(async()=>{await close();const pids=calls().filter(c=>c.started).map(c=>c.started);await until(()=>!pids.some(alive));fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});});
 const post=(route,body,extra={})=>fetch(base+'/api/ask/'+route,{method:'POST',headers,body:JSON.stringify(body),...extra});
 const make=async body=>{const response=await post('pictures',{prompt:'a red bicycle in a bright workshop',shape:'tall',...body}),raw=await response.text(),parts=response.ok?raw.trim().split('\n').map(line=>JSON.parse(line)):[];return {status:response.status,raw,parts,pictures:parts.filter(p=>p.picture).map(p=>p.picture),error:parts.find(p=>p.error)?.error||(!response.ok&&JSON.parse(raw).error.message)};};
 return {dir,base,headers,ollama,calls,close,post,make,graphs:()=>calls().filter(c=>c.prompt).map(c=>c.prompt),pids:()=>calls().filter(c=>c.started).map(c=>c.started),status:async()=>(await(await fetch(base+'/api/ask/status',{headers})).json()).data};
}

test('three different pictures are made with the second-pass recipe and can be opened',async t=>{
 const f=await fixture(t);assert.equal((await f.status()).pictures,true);
 const r=await f.make();assert.equal(r.error,false);assert.equal(r.pictures.length,3);assert.equal(r.parts.at(-1).done,true);
 for(const name of r.pictures){const shown=await fetch(f.base+'/ask/pictures/'+name);assert.equal(shown.status,200);assert.equal(shown.headers.get('content-type'),'image/png');assert.equal((await shown.arrayBuffer()).byteLength,70);}
 const graphs=f.graphs();assert.equal(new Set(graphs.map(g=>g.k.inputs.seed)).size,3);
 const g=graphs[0];assert.equal(g.m.inputs.ckpt_name,'Realistic_Vision_V6.0_NV_B1_fp16.safetensors');
 assert.deepEqual([g.e.inputs.width,g.e.inputs.height,g.up.inputs.width,g.up.inputs.height,g.k.inputs.denoise,g.k2.inputs.denoise],[616,768,928,1152,1,0.45]);
 assert.match(g.p.inputs.text,/a red bicycle in a bright workshop/);assert.deepEqual(g.out.inputs.images,['d',0]);assert.deepEqual(g.d.inputs.samples,['k2',0]);
 assert.equal(f.pids().length,1,'the engine is started once');
});
test('wide and square pictures use matching sizes',async t=>{
 const f=await fixture(t);await f.make({shape:'wide'});await f.make({shape:'square'});
 const size=g=>[g.e.inputs.width/g.e.inputs.height,g.up.inputs.width/g.up.inputs.height,...[g.e,g.up].flatMap(n=>[n.inputs.width%8,n.inputs.height%8])];
 const wide=size(f.graphs()[0]),square=size(f.graphs()[3]);
 assert.ok(wide[0]>1&&wide[1]>1);assert.deepEqual(square.slice(0,2),[1,1]);for(const s of [wide,square])assert.deepEqual(s.slice(2),[0,0,0,0]);
});
test('a drawing is not forced to look like a photo',async t=>{
 const f=await fixture(t);await f.make();await f.make({prompt:'a cartoon fox'});
 const [photo,,,drawing]=f.graphs();assert.match(photo.p.inputs.text,/photo/i);assert.match(photo.q.inputs.text,/cartoon/);
 assert.doesNotMatch(drawing.p.inputs.text,/photo/i);assert.doesNotMatch(drawing.q.inputs.text,/cartoon/);
});
test('the description is used as written, with no word rules',async t=>{
 const f=await fixture(t);assert.equal((await f.make({prompt:'a sexy red sports car'})).pictures.length,3);
 const [g]=f.graphs();assert.match(g.p.inputs.text,/a sexy red sports car/);assert.doesNotMatch(g.q.inputs.text,/nude|nsfw|sex/i);
});
test('bad requests are refused before the engine starts',async t=>{
 const f=await fixture(t);
 for(const body of [{prompt:''},{prompt:'   '},{prompt:5},{prompt:'x'.repeat(1001)},{shape:'round'}])assert.equal((await f.make(body)).status,400,JSON.stringify(body).slice(0,60));
 assert.equal((await fetch(f.base+'/api/ask/pictures',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,403);
 assert.equal(f.pids().length,0);
});
test('without the engine Ask says so and the rest still works',async t=>{
 for(const installed of [null,false]){const f=await fixture(t,{installed});assert.equal((await f.status()).pictures,false);const r=await f.make();assert.equal(r.status,409);assert.match(r.error,/not set up/i);assert.equal((await f.post('chat',{model:'my-ai-fast',messages:[{role:'user',content:'hi'}]})).status,200);}
});
test('the engine gets no secrets and runs only on this computer with the safer memory settings',async t=>{
 process.env.FAKE_SECRET_KEY='do-not-share';t.after(()=>{delete process.env.FAKE_SECRET_KEY;});
 const f=await fixture(t);await f.make();const {args,env}=f.calls()[0];
 assert.ok(!env.includes('FAKE_SECRET_KEY'));assert.equal(args[args.indexOf('--listen')+1],'127.0.0.1');
 for(const flag of ['--disable-dynamic-vram','--disable-pinned-memory','--disable-all-custom-nodes','--disable-api-nodes'])assert.ok(args.includes(flag),flag);
 for(const flag of ['--output-directory','--temp-directory','--user-directory','--input-directory'])assert.ok(args[args.indexOf(flag)+1].startsWith(path.join(f.dir,'data','pictures')),flag);
});
test('the chat model makes room for pictures, and pictures make room for chat',async t=>{
 const f=await fixture(t);await f.make();
 const unload=f.ollama.filter(c=>c.url.endsWith('/api/generate'));assert.deepEqual(unload.map(c=>c.body),[{model:'my-ai-fast',keep_alive:0}]);
 const [pid]=f.pids();assert.ok(alive(pid));await(await f.post('chat',{model:'my-ai-fast',messages:[{role:'user',content:'hi'}]})).text();
 assert.ok(!alive(pid),'the engine was closed first');assert.equal((await f.make()).pictures.length,3,'and it starts again when needed');
});
test('the engine closes by itself when it is not used',async t=>{
 const f=await fixture(t,{options:{idleMs:60}});await f.make();assert.ok(await until(()=>!alive(f.pids()[0])));
});
test('the engine closes with Dev Squad',async t=>{
 const f=await fixture(t);await f.make();await f.close();assert.ok(await until(()=>!alive(f.pids()[0])));
});
test('Stop ends the work, and a second request waits its turn',async t=>{
 const f=await fixture(t,{mode:'hang'}),stop=new AbortController(),first=f.post('pictures',{prompt:'a boat',shape:'tall'},{signal:stop.signal}).then(r=>r.text()).catch(()=>'stopped');
 assert.ok(await until(()=>f.graphs().length===1));
 const second=await f.make();assert.equal(second.status,409);assert.match(second.error,/already/i);
 stop.abort();assert.equal(await first,'stopped');assert.ok(await until(()=>f.calls().some(c=>c.interrupt)||!alive(f.pids()[0])));
 assert.ok(await until(async()=>{const c=new AbortController(),r=await f.post('pictures',{prompt:'a boat',shape:'tall'},{signal:c.signal});c.abort();return r.status===200;}),'a new request works after Stop');
});
test('a crash keeps the finished pictures, says what happened, and the next try works',async t=>{
 const f=await fixture(t,{mode:'crash'}),r=await f.make();assert.equal(r.pictures.length,1);assert.match(r.error,/stopped/i);assert.match(r.error,/memory/i);
 assert.equal((await f.make()).pictures.length,1);assert.equal(f.pids().length,2);
});
test('an engine that will not start, or never finishes, is reported',async t=>{
 assert.match((await(await fixture(t,{mode:'no-start'})).make()).error,/could not start/i);
 assert.match((await(await fixture(t,{mode:'hang',options:{pictureMs:120}})).make()).error,/too long/i);
});
test('only finished pictures can be opened, and only from this computer',async t=>{
 const f=await fixture(t),{pictures:[name]}=await f.make();
 for(const bad of ['calls.jsonl','..%2fdb.sqlite','engine.log','%2e%2e%5cdb.sqlite','00000000-0000-4000-8000-000000000000_00001_.png'])assert.equal((await fetch(f.base+'/ask/pictures/'+bad)).status,404,bad);
 assert.equal((await fetch(f.base+'/ask/pictures/'+name,{headers:{'sec-fetch-site':'cross-site'}})).status,403);
});
