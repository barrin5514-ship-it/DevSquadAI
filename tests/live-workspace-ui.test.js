import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
class N{constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.text='';}set textContent(v){this.text=v;}get textContent(){return this.text+this.children.map(x=>x.textContent).join('');}append(...items){this.children.push(...items);}prepend(x){this.children.unshift(x);}replaceChildren(){this.children=[];}setAttribute(k,v){this[k]=v;}}
const all=n=>[n,...n.children.flatMap(all)];
function setup(){const connections=[],calls=[],root=new N('section'),detail={id:'chat',status:'paused',version:11,state:{roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'}},executions:[],events:[],recovery:{needed:true,available:false,reason:'Legacy attempt has no PID. Lock retained.'}},state={view:'demo',studioChat:'chat',studioProject:'project',studioDetail:detail,data:{studio:{chats:[detail]}}};let clock=Date.parse('2026-11-09T18:00:00Z'),tick;class TestDate extends Date{static now(){return clock;}}class ES{constructor(url){this.url=url;connections.push(this);}close(){this.closed=true;}}const language={plainFailure:()=> 'Work paused',agentName:id=>({'deepseek':'DeepSeek','codex-personal':'Codex (Personal)'}[id]||id),plainEvent:e=>({'worker_lifecycle':'Worker is still working. Dev Squad is waiting for the finished reply.','worker_started':'Worker started','files_saved':'Files saved','handoff_continue':'Handoff completed'}[e.kind])};const ctx=vm.createContext({window:{workspaceConversation:language},document:{createElement:tag=>new N(tag)},EventSource:ES,api:async(route)=>{calls.push(route);return detail;},guard:fn=>fn(),refresh:async()=>{},Date:TestDate,setTimeout:()=>1,clearTimeout(){},setInterval:fn=>{tick=fn;return 2;},clearInterval(){}});vm.runInContext(fs.readFileSync(new URL('../src/dashboard/live-workspace.js',import.meta.url),'utf8'),ctx);ctx.window.workspaceLive.mount(state,root);return {ctx,root,state,detail,calls,connections,now:()=>clock,advance:ms=>{clock+=ms;tick();}};}
test('live panel deduplicates persisted events and preserves one connection across redraws',async()=>{const f=setup();await Promise.resolve();const source=f.connections[0];source.onopen();const row={id:1,kind:'worker_lifecycle',agent:'codex-personal',created_at:'now',content:{status:'completed',progress:'ACTUAL_FIXTURE_EVENT'}};source.onmessage({data:JSON.stringify(row)});source.onmessage({data:JSON.stringify(row)});assert.equal(all(f.root).filter(n=>n.tagName==='pre'&&n.textContent.includes('ACTUAL_FIXTURE_EVENT')).length,1);f.ctx.window.workspaceLive.mount(f.state,new N('section'));assert.equal(f.connections.length,1);f.state.view='projects';f.ctx.window.workspaceLive.navigation(f.state);assert.equal(source.closed,true);});

test('progress floods keep one timed line while real events appear and the next stage resets it',async()=>{
 const f=setup(),source=f.connections[0];f.detail.status='running';f.detail.request_id='run';f.detail.state.phase='builder';
 f.detail.executions.push({id:'builder-turn',request_id:'run',agent:'deepseek',phase:'builder',status:'waiting',created_at:new Date(f.now()).toISOString(),evidence:{}});
 await Promise.resolve();source.onopen();let id=0;
 const send=(kind,agent,content)=>source.onmessage({data:JSON.stringify({id:++id,kind,agent,created_at:new Date(f.now()).toISOString(),content})});
 const line=()=>all(f.root).find(n=>n.className==='live-agent');
 const before=line();
 for(let i=0;i<170;i++)send('worker_lifecycle','deepseek',{executionId:'builder-turn',lastActivityAt:new Date(f.now()).toISOString(),progress:'Waiting for the complete result',receivedCharacters:128*i});
 assert.equal(line(),before);assert.equal(all(f.root).filter(n=>n.className==='live-output-line').length,0);
 const initial=before.textContent;f.advance(4999);assert.equal(line().textContent,initial);
 f.advance(1);assert.equal(line(),before);assert.match(before.textContent,/DeepSeek.*5s/);
 send('files_saved','deepseek',{files:[{path:'app.mjs'}]});send('handoff_continue','deepseek',{nextPhase:'tester'});
 assert.match(f.root.textContent,/Files saved[\s\S]*Handoff completed/);
 f.detail.state.phase='tester';f.detail.executions.push({id:'tester-turn',request_id:'run',agent:'codex-personal',phase:'tester',status:'running',created_at:new Date(f.now()).toISOString(),evidence:{}});
 send('worker_started','codex-personal',{phase:'tester'});
 assert.equal(all(f.root).filter(n=>n.className==='live-agent').length,1);
 assert.match(line().textContent,/Codex \(Personal\).*0s/);
});
test('legacy recovery metadata no longer surfaces a lock warning or reconcile action',async()=>{const f=setup();await Promise.resolve();assert.equal(all(f.root).find(n=>n.tagName==='button'&&n.text==='Reconcile Worker'),undefined);assert.doesNotMatch(f.root.textContent,/Lock retained|folder stays locked/i);assert.ok(f.calls.every(x=>!/(run|reconcile|api-budget)/.test(x)));assert.match(f.root.textContent,/budget limits are off/);assert.ok(!f.root.textContent.includes('Save task API budget'));});

test('live completion redraws owner acceptance controls once without dispatching or accepting work',async()=>{const f=setup();await Promise.resolve();let redraws=0;f.ctx.draw=()=>redraws++;f.ctx.api=async route=>{f.calls.push(route);return {...f.detail,status:'awaiting_owner'};};f.ctx.window.workspaceLive.cleanup();f.ctx.window.workspaceLive.mount(f.state,new N('section'));await new Promise(setImmediate);assert.equal(redraws,1,JSON.stringify({calls:f.calls,text:f.root.textContent,status:f.state.data.studio.chats[0].status}));assert.equal(f.state.data.studio.chats[0].status,'awaiting_owner');f.ctx.window.workspaceLive.cleanup();f.ctx.window.workspaceLive.mount(f.state,new N('section'));await new Promise(setImmediate);assert.equal(redraws,1);assert.ok(f.calls.every(route=>!/(run|accept)/.test(route)));});

test('what the owner closes or opens in the Activity window stays that way as updates arrive',async()=>{
 const f=setup(),source=f.connections[0];await Promise.resolve();let id=0;
 const saved=new Map();f.ctx.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)};
 const send=(kind,content,root)=>source.onmessage({data:JSON.stringify({id:++id,kind,agent:'deepseek',created_at:'now',content})});
 const box=(root,name)=>all(root).find(n=>n.tagName==='details'&&n.children[0]?.textContent===name);
 send('files_saved',{files:[{path:'app.mjs'}]});send('odd_event',{summary:'x'});
 assert.equal(box(f.root,'Observed file changes').open,true,'open until the owner closes it');
 box(f.root,'Observed file changes').open=false;box(f.root,'Technical details').open=true;box(f.root,'Other technical events').open=true;
 send('files_saved',{files:[{path:'more.mjs'}]});source.onerror();source.onopen();
 assert.match(box(f.root,'Observed file changes').textContent,/more\.mjs/);assert.equal(!!box(f.root,'Observed file changes').open,false);
 assert.equal(box(f.root,'Technical details').open,true);assert.equal(box(f.root,'Other technical events').open,true);
 assert.equal(all(f.root).filter(n=>n.tagName==='details'&&n.children[0]?.textContent==='Technical details').filter(n=>n.open).length,1,'only the one that was opened');
 const next=new N('section');f.ctx.window.workspaceLive.mount(f.state,next);assert.equal(!!box(next,'Observed file changes').open,false,'and when the page is drawn again');
 const kept=box(next,'Observed file changes');kept.open=true;kept.ontoggle();assert.equal([...saved.values()][0],'open','saved at once, not at the next update');kept.open=false;kept.ontoggle();assert.equal([...saved.values()][0],'closed');
 // The choice is still there after the page is loaded again.
 const g=setup();g.ctx.localStorage=f.ctx.localStorage;await Promise.resolve();g.connections[0].onmessage({data:JSON.stringify({id:1,kind:'files_saved',agent:'deepseek',created_at:'now',content:{files:[{path:'a.mjs'}]}})});assert.equal(!!box(g.root,'Observed file changes').open,false);
 box(g.root,'Observed file changes').open=true;g.connections[0].onerror();assert.equal(box(g.root,'Observed file changes').open,true,'and it can be opened again');
});
