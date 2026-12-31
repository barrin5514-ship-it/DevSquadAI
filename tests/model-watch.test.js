import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter,once} from 'node:events';
import {DemoCliTransport} from '../src/services/demo-cli-transport.js';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';
import {newest,modelName,reportedModel} from '../src/services/model-watch.js';

const day=86400,list=[['anthropic/claude-opus-5.5',1],['anthropic/claude-opus-5.6',5],['anthropic/claude-opus-5.6:batch',5],['anthropic/claude-sonnet-9',9],['~anthropic/claude-opus-latest',9],['openai/gpt-6.3-astra',4],['openai/gpt-6.2-astra',3],['nvidia/nemotron-3.5-super-vl:free',3],['nvidia/nemotron-4-super-vl',8],['deepseek/deepseek-v4.1-flash',3],['deepseek/deepseek-v4.1-flash-1214',6],['deepseek/deepseek-v4-pro',2],['evil/<img src=x>',99]].map(([id,created])=>({id,created:created*day}));
const reply=(value,ok=true)=>({ok,status:ok?200:500,text:async()=>JSON.stringify(value)});
async function fixture(t,{offline=false,clock}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'model-watch-')),calls=[],state={offline},codex=path.join(dir,'codex');fs.mkdirSync(codex);
 fs.writeFileSync(path.join(codex,'models_cache.json'),JSON.stringify({fetched_at:'2026-12-31T00:00:00Z',identity:'PRIVATE',models:[{slug:'gpt-6.2-astra',visibility:'list',priority:3},{slug:'hidden',visibility:'hide',priority:0},{slug:'gpt-6.3-astra',visibility:'list',priority:1}]}));
 const fetchImpl=async(url,options)=>{calls.push({url:String(url),options});if(state.offline)throw Error('offline');return reply(String(url).includes('openrouter')?{data:list}:{version:'2.1.358'});};
 const r=createApp(loadConfig({DATABASE_PATH:path.join(dir,'db.sqlite'),WORKSPACE_DIR:path.join(dir,'projects'),BACKUP_DIR:path.join(dir,'backups'),DEEPSEEK_API_KEY:'fixture-private-key-123456'}),{studioOptions:{schedule(){}},modelOptions:{fetchImpl,codexHome:()=>codex,claudeVersion:async()=>'2.1.353',...(clock?{clock}:{})}}),server=r.app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(done=>server.close(done));await r.team.studio.close();r.team.messenger.close();r.db.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 const hub='http://127.0.0.1:'+server.address().port,token=(await(await fetch(hub+'/api/console/session')).json()).data.token;
 const get=async()=>(await(await fetch(hub+'/api/console/studio/models')).json()).data,check=async()=>{const x=await fetch(hub+'/api/console/studio/models/check',{method:'POST',headers:{'content-type':'application/json','x-dashboard-token':token},body:'{}'});return {status:x.status,...await x.json()};};
 const ran=(agent,model)=>{const s=r.team.studio,p=s.project({name:'P'+Math.random()}),c=s.create(p.id,'task');r.db.prepare('INSERT INTO studio_executions (id,chat_id,request_id,agent,phase,root_hash,checkpoint_hash,status,evidence,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),c.id,'r',agent,'reviewer','h','h','completed',JSON.stringify({model}),new Date().toISOString(),new Date().toISOString());};
 return {r,dir,hub,calls,state,get,check,ran};
}
const row=(value,id)=>value.rows.find(r=>r.id===id);

test('a newer model is found only within the same kind',()=>{
 assert.equal(newest('claude-opus-5-5',list)?.id,'claude-opus-5.6');assert.equal(newest('claude-opus-5-5-20261001',list)?.id,'claude-opus-5.6');assert.equal(newest('claude-opus-5-6',list),null);assert.equal(newest('claude-sonnet-9',list),null);
 assert.equal(newest('gpt-6.2-astra',list)?.id,'gpt-6.3-astra');assert.equal(newest('gpt-6.3-astra',list),null);
 assert.equal(newest('nvidia/nemotron-3.5-super-vl:free',list),null,'a paid model is not offered as the free one');
 for(const odd of [null,'','mystery-1',{},'<b>'])assert.equal(newest(odd,list),null);
});
test('model names read like names',()=>{
 assert.equal(modelName('claude-opus-5-5-20261001'),'Claude Opus 5.5');assert.equal(modelName('gpt-6.3-astra'),'GPT-6.3 Astra');assert.equal(modelName('deepseek-flash'),'DeepSeek Flash');assert.equal(modelName('deepseek-v4.1-flash-1214'),'DeepSeek V4.1 Flash 1214');assert.equal(modelName('nvidia/nemotron-3.5-super-vl:free'),'Nemotron 3.5 Super VL (free)');
});
test('the model Claude Code reports is picked out of its answer',()=>{
 const lines=(...x)=>x.map(v=>JSON.stringify(v)).join('\n');
 assert.equal(reportedModel(lines({type:'system',subtype:'init',model:'claude-opus-5-5'},{type:'result',modelUsage:{'claude-haiku-5-5':{outputTokens:9}}})),'claude-opus-5-5');
 assert.equal(reportedModel(lines({type:'result',modelUsage:{'claude-haiku-5-5':{outputTokens:4},'claude-opus-5-5':{outputTokens:900}}})),'claude-opus-5-5');
 assert.equal(reportedModel(lines({type:'result',result:'{"model":"claude-opus-9"}'})),null);assert.equal(reportedModel('not json'),null);assert.equal(reportedModel(lines({type:'system',subtype:'init',model:'<script>'})),null);
});
test('each AI shows its exact model and whether a newer one is out',async t=>{
 const f=await fixture(t);f.ran('claude-code','claude-opus-5-5');const v=await f.get();
 assert.equal(row(v,'claude-code').name,'Claude Opus 5.5');assert.equal(row(v,'claude-code').source,'last_run');assert.equal(row(v,'claude-code').newer.name,'Claude Opus 5.6');assert.deepEqual(row(v,'claude-code').update,{installed:'2.1.353',latest:'2.1.358'});
 assert.equal(row(v,'codex-personal').model,'gpt-6.3-astra');assert.equal(row(v,'codex-personal').newer,null);
 assert.equal(row(v,'deepseek').model,'deepseek-flash');assert.equal(row(v,'deepseek').follows,'DeepSeek V4.1 Flash 1214');assert.equal(row(v,'deepseek').newer,null);
 assert.equal(row(v,'nemotron').name,'Nemotron 3.5 Super VL (free)');assert.ok(v.checkedAt);
});
test('an AI that has not reported a model says unknown instead of guessing',async t=>{
 const f=await fixture(t),v=await f.get();assert.equal(row(v,'claude-code').model,null);assert.equal(row(v,'claude-code').newer,null);
});
test('the list is looked up once a day, survives a failed check, and can be checked by hand',async t=>{
 let time=Date.parse('2026-12-31T12:00:00Z');const f=await fixture(t,{clock:()=>time});f.ran('claude-code','claude-opus-5-5');
 await Promise.all([f.get(),f.get()]);const once=f.calls.length;assert.equal(once,2);await f.get();assert.equal(f.calls.length,once);
 f.state.offline=true;time+=25*3600000;const v=await f.get();assert.ok(f.calls.length>once);assert.equal(v.problem,true);assert.equal(row(v,'claude-code').newer.name,'Claude Opus 5.6');const tries=f.calls.length;await f.get();assert.equal(f.calls.length,tries,'a failed check is not repeated on every visit');
 f.state.offline=false;const done=await f.check();assert.equal(done.status,200);assert.equal(done.data.problem,false);
});
test('looking up models sends nothing private and returns nothing private',async t=>{
 const f=await fixture(t),v=await f.get(),sent=JSON.stringify(f.calls);assert.doesNotMatch(sent,/fixture-private|authorization|cookie|PRIVATE/i);assert.ok(f.calls.every(c=>/^https:\/\/(openrouter\.ai|registry\.npmjs\.org)\//.test(c.url)));assert.doesNotMatch(JSON.stringify(v),/PRIVATE|fixture-private|<img/);
 assert.equal((await fetch(f.hub+'/api/console/studio/models/check',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,403);
});
test('a damaged saved list or an odd answer does not break the page',async t=>{
 const f=await fixture(t);fs.writeFileSync(path.join(f.dir,'model-list.json'),'{"broken');assert.equal(row(await f.get(),'codex-personal').model,'gpt-6.3-astra');
});
test('a finished Claude Code turn passes its model on to the saved run',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'model-turn-')),exe=path.join(root,'native.exe');fs.writeFileSync(exe,'mock only');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const raw=JSON.stringify({type:'result',subtype:'success',is_error:false,result:JSON.stringify({report:'Fixture',files:[]}),usage:{input_tokens:1,output_tokens:2},modelUsage:{'claude-opus-5-5':{outputTokens:2}}}),events=[];
 const spawnImpl=()=>{const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.stdin=new EventEmitter();child.stdin.end=()=>queueMicrotask(()=>{child.stdout.emit('data',Buffer.from(raw));child.emit('close',0);});return child;};
 await new DemoCliTransport({executables:{claude:exe},spawnImpl,authCheck:()=>true}).run('claude',{},root,{onEvent:e=>events.push(e)}).catch(()=>{});assert.ok(events.some(e=>e.model==='claude-opus-5-5'));
});
