import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';

// Exercise the real composer handlers. No browser network or worker can run here.
class Element {
 constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.attributes={};this.style={};this.classList={add(){},remove(){},toggle(){}};this.text='';}
 append(...items){for(const n of items){n.remove?.();n.parent=this;this.children.push(n);}}
 replaceChildren(...items){for(const n of this.children)n.parent=null;this.children=[];this.append(...items);}
 insertBefore(n,before){if(!before)return this.append(n);n.remove();n.parent=this;this.children.splice(this.children.indexOf(before),0,n);}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
 set textContent(v){this.text=String(v);this.children=[];}
 get textContent(){return this.text+this.children.map(n=>n.textContent??'').join(' ');}
 setAttribute(k,v){this.attributes[k]=String(v);}
 removeAttribute(){}
 addEventListener(k,fn){this.events??={};this.events[k]=fn;}
 focus(){}
 get isConnected(){return !!this.parent;}
 querySelectorAll(selector){return all(this).filter(n=>selector==='[data-event-id]'&&n.dataset.eventId!==undefined);}
 querySelector(selector){return all(this).find(n=>selector==='nav'?n.tagName==='nav':selector[0]==='.'&&n.className?.split(' ').includes(selector.slice(1)))||null;}
}
const all=n=>[n,...n.children.flatMap(all)];
test('project-files refresh redraw preserves pending image thumbnail, filename, size and remove control',async()=>{
 const f=fixture(),attach=all(f.main).find(n=>n.id==='conversation-attachment');
 attach.files=[{name:'refresh.png',size:132000,type:'image/png'}];await attach.onchange();
 for(let cycle=0;cycle<2;cycle++){
  vm.runInContext('main.replaceChildren();window.workspaceConversation.mount(state,main,sidebar)',f.context);
  assert.match(f.main.textContent,/refresh\.png/);
  assert.match(f.main.textContent,/129 KB/);
  assert.equal(all(f.main).filter(n=>n.className==='attachment-thumb').length,1);
  assert.equal(all(f.main).filter(n=>n.className==='attachment-remove').length,1);
 }
 await all(f.main).find(n=>n.className==='attachment-remove').onclick();
 vm.runInContext('main.replaceChildren();window.workspaceConversation.mount(state,main,sidebar)',f.context);
 assert.doesNotMatch(f.main.textContent,/refresh\.png/);assert.equal(f.calls.length,0);
});
function fixture({status='ready',empty=false,events=[],hasReview=false,readOnly=false,teamAvailable=false,statePatch={},detailPatch={},storage=new Map()}={}){
 const body=new Element('body'),main=new Element('main'),sidebar=new Element('aside'),nav=new Element('nav'),bottom=new Element('div');bottom.className='sidebar-bottom';sidebar.append(nav,bottom);body.append(main,sidebar);const nodes=new Map();
 const document={body,createElement:t=>new Element(t),createTextNode:text=>{const node=new Element("#text");node.text=text;return node;},querySelectorAll:()=>[],getElementById:id=>all(body).find(n=>n.id===id)||nodes.get(id)||null};for(const id of ['refresh','guide-button','close-guide','notice'])nodes.set(id,new Element('div'));
 const calls=[],context=vm.createContext({document,window:{history:{replaceState(){}},location:{hash:''},addEventListener(){},scrollTo(){}},crypto:{randomUUID},localStorage:{getItem(k){return storage.has(k)?storage.get(k):null;},setItem(k,v){storage.set(k,String(v));},removeItem(k){storage.delete(k);}},queueMicrotask(){},setTimeout:()=>0,clearTimeout(){},URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){}},fetch:()=>new Promise(()=>{})});
 vm.runInContext(fs.readFileSync(new URL('../src/dashboard/dashboard.js',import.meta.url),'utf8'),context);context.calls=calls;context.hasReview=hasReview;context.main=main;context.sidebar=sidebar;context.inputEvents=events;
 vm.runInContext(`state.busy=false;state.studioProject='p';state.studioChat=${empty?'null':"'c'"};state.data={studio:{projects:[{id:'p',name:'Project',agentChangesAllowed:${!readOnly}}],chats:${empty?'[]':"[{id:'c',project_id:'p',status:'"+status+"',title:'Saved chat',state:{goal:'Existing goal',roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'}}}]"},workers:{model:'Configured model'}}};state.studioDetail={id:'c',events:inputEvents};api=async(route,body)=>{if(route.endsWith('/send-proposal'))return {project:'Project',projectId:'p',sessionId:route.split('/')[3],version:4,hash:'displayed-team',roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'},policy:{enabled:false,allowedWorkers:[]},issues:[]};calls.push({route,body});return {id:route.endsWith('/messages')?route.split('/')[3]:'new-chat',events:[]};};refresh=async()=>{};notify=()=>{};draw=()=>{};`,context);
 context.detailPatch=detailPatch;context.statePatch=statePatch;vm.runInContext('if(state.data.studio.chats[0])Object.assign(state.data.studio.chats[0].state,statePatch);Object.assign(state.studioDetail,detailPatch)',context);
 if(hasReview)vm.runInContext("state.data.studio.chats[0].state.review={artifactHash:'reviewed-hash'};state.studioDetail.events=[{id:1,kind:'independent_review',content:{artifactHash:'reviewed-hash',decision:'approved',summary:'Recorded review'}}];",context);
 if(teamAvailable)context.window.workspaceRoles={mount(_s,area){const panel=new Element('details');panel.open=false;area.append(panel);return panel;}};vm.runInContext(fs.readFileSync(new URL('../src/dashboard/conversations.js',import.meta.url),'utf8'),context);vm.runInContext('window.workspaceConversation.mount(state,main,sidebar)',context);
 const find=t=>all(main).find(n=>n.tagName===t),button=name=>all(main).find(n=>n.tagName==='button'&&n.textContent===name);
 return {calls,main,context,button,write(text){find('textarea').value=text;find('textarea').oninput();},submit:async name=>{await new Promise(setImmediate);return find('form').onsubmit({preventDefault(){},submitter:button(name)});}};
}
test('Send saves one message then dispatches the existing project runner once',async()=>{
 const f=fixture();f.write('Build this utility');await f.submit('Send');assert.deepEqual(f.calls.map(c=>c.route),['/studio/projects/p/run']);assert.equal(f.calls[0].body.message.text,'Build this utility');assert.equal(f.calls[0].body.chatId,'c');assert.ok(f.calls[0].body.requestId);assert.equal(f.calls[0].body.proposalHash,'displayed-team');assert.match(f.main.textContent,/paid DeepSeek usage/);
});
test('Save message persists locally without a worker request',async()=>{
 const f=fixture();f.write('Keep this local');await f.submit('Save message');assert.deepEqual(f.calls.map(c=>c.route),['/studio/chats/c/messages']);assert.equal(f.calls[0].body.text,'Keep this local');
});
test('first local message creates its project-bound session before saving, without dispatch',async()=>{
 const f=fixture({empty:true});f.write('First prompt');await f.submit('Save message');assert.deepEqual(f.calls.map(c=>c.route),['/studio/projects/p/sessions','/studio/chats/new-chat/messages']);
});
test('Send with no new text resumes existing work without inventing another owner message',async()=>{
 const f=fixture();await f.submit('Send');assert.deepEqual(f.calls.map(c=>c.route),['/studio/projects/p/run']);
});
test('reviewed states without a valid review cannot dispatch',async()=>{
 for(const status of ['awaiting_owner','accepted']){const f=fixture({status});assert.equal(f.button('Send').disabled,true);await f.submit('Send');assert.equal(f.calls.length,0);}
});
test('messages retain chronological event order and render saved agent reports without fake streaming',()=>{
 const f=fixture({events:[{id:3,kind:'worker_report',agent:'deepseek',content:{report:'Actual saved report'}},{id:1,kind:'task',content:{text:'Original owner prompt'}},{id:2,kind:'worker_started',agent:'deepseek',content:{}}]});assert.deepEqual(all(f.main).filter(n=>n.className?.startsWith('chat-message ')).map(n=>n.dataset.eventId),[1,2,3]);assert.match(f.main.textContent,/Actual saved report/);assert.doesNotMatch(f.main.textContent,/The assigned agent is working/);assert.equal(f.calls.length,0);
});
test('feedback after a valid review starts a new build in the same chat without accepting the source',async()=>{
 const f=fixture({status:'awaiting_owner',hasReview:true});assert.equal(f.button('Send').disabled,false);f.write('Please correct the edge cases');await f.submit('Send');assert.deepEqual(f.calls.map(c=>c.route),['/studio/chats/c/retry']);assert.equal(f.calls[0].body.prompt,'Please correct the edge cases');assert.equal(f.calls[0].body.mode,'new');assert.ok(!f.calls.some(c=>c.route.includes('/accept')||c.route.endsWith('/run')));assert.equal(vm.runInContext('state.data.studio.chats[0].status',f.context),'awaiting_owner');
});
test('empty Send after review cannot silently rerun the reviewed task',async()=>{
 const f=fixture({status:'awaiting_owner',hasReview:true});await f.submit('Send');assert.equal(f.calls.length,0);assert.match(f.main.textContent,/Write a message first/);
});

test('mock command events never claim that the real isolated runner executed',()=>{const f=fixture({events:[{id:1,kind:'execution_started',created_at:'2026-11-04',content:{fixtureOnly:true}},{id:2,kind:'execution_finished',created_at:'2026-11-04',content:{fixtureOnly:true,exit:0,durationMs:5}}]});assert.match(f.main.textContent,/MOCK ONLY/);assert.match(f.main.textContent,/no test subprocess ran/);assert.doesNotMatch(f.main.textContent,/The isolated test runner started/);assert.equal(f.calls.length,0);});

test('read-only connected projects can save messages but cannot dispatch workers from the composer',async()=>{const f=fixture({readOnly:true});assert.equal(f.button('Send').disabled,true);f.write('Save locally; do not run');await f.submit('Send');assert.equal(f.calls.length,0);await f.submit('Save message');assert.deepEqual(f.calls.map(c=>c.route),['/studio/chats/c/messages']);assert.match(f.main.textContent,/Read-only project/);});

test('composer collapse hides the entire writing area and Team, preserves the draft and never dispatches',async()=>{const f=fixture();f.write('Keep this unsent draft');await f.button('Minimize composer').onclick();const input=all(f.main).find(n=>n.tagName==='textarea');assert.equal(input.hidden,true);assert.equal(all(f.main).find(n=>n.className==='composer-controls').hidden,true);assert.equal(all(f.main).find(n=>n.className==='conversation-team-settings').hidden,true);assert.equal(input.value,'Keep this unsent draft');assert.ok(f.button('@ Reference'));assert.ok(f.button('Team'));assert.equal(f.calls.length,0);await f.button('Expand composer').onclick();assert.equal(input.hidden,false);assert.equal(input.value,'Keep this unsent draft');assert.equal(f.calls.length,0);assert.match(f.button('Save message').title,/No agent runs/);});
test('Team opens the supported role panel rather than an unsupported model selector',async()=>{const f=fixture({teamAvailable:true});const team=f.button('Team'),panel=all(f.main).find(n=>n.tagName==='details'&&n.open===false);assert.equal(team.disabled,undefined);await team.onclick();assert.equal(panel.open,true);assert.doesNotMatch(f.main.textContent,/Individual agent selection.*not.*supported/);assert.equal(f.calls.length,0);});

test('active chat accepts a typed message without starting another worker and exposes Stop',async()=>{const f=fixture({status:'running'});const input=all(f.main).find(n=>n.tagName==='textarea');assert.equal(input.disabled,false);assert.equal(f.button('Stop').hidden,false);f.write('Save this for next time');await f.submit('Send');assert.deepEqual(f.calls.map(c=>c.route),['/studio/chats/c/messages']);});
test('live activity updates chat without replacing the draft and surfaces idle alert',()=>{const f=fixture({status:'running'});f.write('My unsent draft');const input=all(f.main).find(n=>n.tagName==='textarea');f.context.value={id:'c',status:'paused',state:{phase:'tester',alert:'No worker output for three minutes. Work is paused.'},events:[],executions:[{agent:'codex-school',evidence:{lastActivityAt:new Date().toISOString()}}]};vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);assert.equal(input.value,'My unsent draft');assert.match(f.main.textContent,/three minutes/);assert.equal(f.button('Stop').hidden,true);});

test('Stop remains usable even while another dashboard save is busy',async()=>{const f=fixture({status:'running'});vm.runInContext('state.busy=true;loadStudioChat=async()=>{}',f.context);await f.button('Stop').onclick();assert.equal(f.calls[0].route,'/studio/chats/c/stop');});

test('collapsed running composer keeps the same working Stop button in its slim bar',async()=>{const f=fixture({status:'running',teamAvailable:true});f.write('Preserved draft');const stop=f.button('Stop');await f.button('Team').onclick();await f.button('Minimize composer').onclick();assert.equal(stop.parent.className,'composer-collapse-bar');assert.equal(stop.hidden,false);assert.equal(all(f.main).find(n=>n.className==='conversation-team-settings').hidden,true);vm.runInContext('loadStudioChat=async()=>{}',f.context);await stop.onclick();assert.equal(f.calls[0].route,'/studio/chats/c/stop');await f.button('Expand composer').onclick();assert.equal(stop.parent.className,'composer-controls');assert.equal(all(f.main).find(n=>n.tagName==='textarea').value,'Preserved draft');});

test('the selected workspace uses its composer Stop instead of a duplicate floating Stop bar; other jobs stay stoppable',()=>{const f=fixture({status:'running'});vm.runInContext("state.view='demo';state.data.studio.chats.push({id:'other',title:'Other active job',status:'running',state:{currentAgent:'deepseek'}});main.replaceChildren();studioStops(main);",f.context);assert.equal(all(f.main).filter(n=>n.tagName==='button'&&n.textContent==='Stop').length,1);assert.match(f.main.textContent,/Other active job/);assert.doesNotMatch(f.main.textContent,/Saved chat/);});

test('technical activity collapses without losing chronological persisted event identities',()=>{const f=fixture({events:[{id:1,kind:'message',content:{text:'Owner task'}},{id:2,kind:'error',content:{alert:'Old saved diagnosis'}},{id:3,kind:'worker_report',content:{report:'Recorded reply'},agent:'codex-personal'}]});const rows=all(f.main).filter(n=>n.dataset.eventId!==undefined);assert.deepEqual(rows.map(n=>n.dataset.eventId),[1,2,3]);const folded=all(f.main).find(n=>n.className==='chat-event');assert.ok(folded);assert.notEqual(folded.open,true);assert.match(folded.textContent,/Old saved diagnosis/);assert.equal(f.calls.length,0);});
test('message code is formatted as inert text without introducing HTML nodes',()=>{const f=fixture({events:[{id:1,kind:'worker_report',agent:'codex-personal',content:{report:'Recorded code\n'+String.fromCharCode(96).repeat(3)+'js\n<script>alert(1)</script>\n'+String.fromCharCode(96).repeat(3)}}]});const code=all(f.main).find(n=>n.tagName==='code');assert.match(code.textContent,/<script>/);assert.equal(all(f.main).some(n=>n.tagName==='script'),false);assert.equal(f.calls.length,0);});
test('released unknown outcomes stay dismissible even when a superseded Tester failure exists',()=>{const f=fixture({status:'paused',events:[{id:1,kind:'error',content:{alert:'Original error preserved'}}]});f.context.value={id:'c',status:'paused',recovery:{needed:true},state:{phase:'tester',roles:{tester:'codex-school'},failure:{phase:'tester',agent:'codex-school',code:'timeout'},alert:'Worker outcome is unknown; no verified checkpoint was accepted.'},events:[],executions:[]};vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);assert.doesNotMatch(f.main.textContent,/folder stays locked/i);assert.ok(f.button('Dismiss warning'));f.context.value={id:'c',status:'ready',state:{executionMode:'builder-only',builderOnlyAgent:'codex-personal',failure:{phase:'tester',agent:'codex-school',code:'auth_expired'},alert:'Old Tester failure'},events:[],executions:[]};vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);assert.equal(all(f.main).find(n=>n.className==='chat-notice').hidden,true);assert.match(f.main.textContent,/Original error preserved/);assert.equal(f.calls.length,0);});
test('Attach accepts a real image over 4 KiB with a thumbnail and rejects an oversized image clearly',async()=>{const f=fixture(),input=all(f.main).find(n=>n.type==='file');assert.ok(input);assert.match(input.accept,/image\/\*/);assert.match(input.accept,/video\/\*/);assert.match(input.accept,/\*\/\*/);input.files=[{name:'screenshot.png',size:12000,type:'image/png'}];await input.onchange();assert.match(f.main.textContent,/screenshot\.png/);assert.match(f.main.textContent,/12 KB/);const g=fixture(),huge=all(g.main).find(n=>n.type==='file');huge.files=[{name:'huge.png',size:25*1024*1024+1,type:'image/png'}];await huge.onchange();assert.match(g.main.textContent,/Images must be 25 MiB or smaller/);});
test('pasting an image and dropping an image add the same composer attachment without swallowing text paste',async()=>{const f=fixture(),input=all(f.main).find(n=>n.tagName==='textarea'),file={name:'pasted.png',size:9000,type:'image/png'};let prevented=false;input.events.paste({clipboardData:{items:[{kind:'file',type:'image/png',getAsFile:()=>file}]},preventDefault(){prevented=true;}});await new Promise(setImmediate);assert.equal(prevented,true);assert.match(f.main.textContent,/pasted\.png/);prevented=false;input.events.paste({clipboardData:{items:[{kind:'string',type:'text/plain'}]},preventDefault(){prevented=true;}});assert.equal(prevented,false);const g=fixture(),form=all(g.main).find(n=>n.tagName==='form'),dropped={name:'dropped.png',size:8000,type:'image/png'};prevented=false;form.events.drop({dataTransfer:{files:[dropped]},preventDefault(){prevented=true;}});await new Promise(setImmediate);assert.equal(prevented,true);assert.match(g.main.textContent,/dropped\.png/);});
test('an owner question is visible in the workspace with answer choices',()=>{const f=fixture({status:'paused',statePatch:{ownerQuestion:{id:'q1',text:'Which accent?',why:'Two approved options',choices:['Amber','Blue']}}});assert.match(f.main.textContent,/Owner decision needed/);assert.ok(all(f.main).some(n=>n.tagName==='button'&&n.text==='Answer owner question'));assert.equal(f.button('Blue').text,'Blue');});
test('an owner question disables the generic Send so a selected answer cannot start a duplicate run',()=>{const f=fixture({status:'paused',statePatch:{ownerQuestion:{id:'q1',text:'Should Reset be included?',why:'Confirm before editing.',choices:['Yes','No']}}});assert.equal(f.button('Send').disabled,true);assert.notEqual(f.button('Answer owner question').disabled,true);});
test('composer drafts persist per project and conversation across a remount and retain multiline text',()=>{
 const storage=new Map(),text='Line one\n\n```js\nconst answer = 42;\n```\nUnicode ✅ — end',first=fixture({storage}),input=all(first.main).find(n=>n.id==='conversation-message');assert.ok(input);input.value=text;input.oninput();assert.ok([...storage.keys()].some(k=>k.includes(':p:c')));
 const reopened=fixture({storage}),restored=all(reopened.main).find(n=>n.id==='conversation-message');assert.equal(restored.value,text);assert.match([...storage.keys()].join(' '),/devsquad\.composer-draft/);
});test('a failed submission preserves the draft and its complete long text',async()=>{
 const storage=new Map(),f=fixture({storage}),input=all(f.main).find(n=>n.id==='conversation-message'),text='Keep this assignment\n'+'x'.repeat(5000);input.value=text;input.oninput();f.context.api=async()=>{throw Error('simulated network interruption');};await f.submit('Send');assert.equal(input.value,text);const key=[...storage.keys()].find(k=>k.endsWith(':p:c'));assert.ok(key);assert.ok(JSON.parse(storage.get(key)).text.endsWith('x'.repeat(100)));
});test('a successful saved message clears only that composer draft',async()=>{
 const storage=new Map(),f=fixture({storage}),input=all(f.main).find(n=>n.id==='conversation-message');input.value='Clear after save';input.oninput();assert.ok([...storage.keys()].some(k=>k.endsWith(':p:c')));await f.submit('Save message');assert.equal([...storage.keys()].some(k=>k.endsWith(':p:c')),false);
});test('independent review states visibly whether the Reviewer ran or only inspected tests',()=>{const f=fixture({hasReview:true});assert.match(f.main.textContent,/Reviewer did not run tests/);assert.ok(all(f.main).some(n=>n.className==='review-evidence-label'));assert.equal(f.calls.length,0);});
test('expired Builder-only approval keeps Send disabled without dispatch',()=>{const f=fixture({statePatch:{executionMode:'builder-only',builderOnlyAgent:'codex-personal',runApproval:{expiresAt:'2000-01-01T00:00:00Z'}}});assert.equal(f.button('Send').disabled,true);assert.equal(f.calls.length,0);});

test('a requested Stop is shown as status rather than a new paused-error banner',()=>{const f=fixture({status:'running'});f.context.value={id:'c',status:'stopping',state:{phase:'builder',alert:'Stopping the current worker. No new turn will start.'},events:[],executions:[]};vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);assert.equal(all(f.main).find(n=>n.className==='chat-notice').hidden,true);assert.equal(f.button('Stop').hidden,false);assert.equal(f.button('Stop').disabled,true);assert.equal(f.calls.length,0);});

test('compact status distinguishes approval required, expired approval and pending independent review',()=>{const f=fixture();f.context.samples=[{status:'ready',state:{executionMode:'builder-only'}},{status:'ready',state:{executionMode:'builder-only',runApproval:{expiresAt:'2000-01-01'}}},{status:'paused',state:{builderCompleted:true}},{status:'running',state:{}}];const labels=vm.runInContext('samples.map(window.workspaceConversation.statusLabel)',f.context);assert.deepEqual(Array.from(labels),['Awaiting approval','Approval expired','Review pending','Working']);assert.equal(f.calls.length,0);});

test('expired bounded team approval disables recovery with its reason rather than presenting Resume as routine',()=>{const f=fixture({status:'paused',statePatch:{runApproval:{expiresAt:'2000-01-01',requestId:'old',maxCalls:3,perRole:1}},detailPatch:{resume:{available:true,phase:'tester',reason:'Saved Tester step'},executions:[]}});assert.equal(f.button('Resume testing').disabled,true);assert.match(f.button('Resume testing').title,/expired/);assert.match(f.main.textContent,/No worker can resume/);assert.equal(f.calls.length,0);});

test('historical lock wording and a stale recovery flag never create a lock banner',()=>{
 const f=fixture({status:'paused'});
 f.context.value={id:'c',status:'paused',recovery:{needed:true},state:{executionMode:'team',phase:'tester',roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'},failure:{phase:'tester',agent:'codex-personal',code:'incomplete'},alert:'Worker outcome is unknown; the folder remains locked until it is reconciled.',writeAccess:{status:'released',unknownOutcome:true}},events:[],executions:[]};
 vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);
 const notice=f.main.querySelector('.chat-notice');assert.equal(notice.hidden,false);assert.doesNotMatch(notice.textContent,/folder stays locked/i);assert.match(notice.textContent,/no verified checkpoint/i);assert.ok(f.button('Dismiss warning'));
});
test('a stopped task with a stale recovery flag no longer shows a folder-lock warning',()=>{const f=fixture({status:'stopped'});f.context.value={id:'c',status:'stopped',recovery:{needed:true},state:{phase:'builder',alert:null},events:[],executions:[]};vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);assert.equal(all(f.main).find(n=>n.className==='chat-notice').hidden,true);assert.doesNotMatch(f.main.textContent,/folder stays locked/i);assert.equal(f.calls.length,0);});

test('a new project without a selected session or detail renders the composer safely',()=>{const f=fixture({empty:true});assert.doesNotThrow(()=>vm.runInContext('state.studioDetail=null;main.replaceChildren();window.workspaceConversation.mount(state,main,sidebar)',f.context));assert.ok(all(f.main).some(n=>n.tagName==='textarea'));assert.equal(f.calls.length,0);});

test('bounded team Send uses its saved approval request identity rather than minting another',async()=>{const f=fixture({statePatch:{runApproval:{requestId:'approved-team-request',expiresAt:'2099-01-01'}}});await f.submit('Send');assert.equal(f.calls.at(-1).route,'/studio/projects/p/run');assert.equal(f.calls.at(-1).body.requestId,'approved-team-request');});
test('displayed team proposal requires no second consent control and binds an empty Send to the saved task',async()=>{
 const f=fixture();await new Promise(setImmediate);
 assert.equal(f.calls.length,0);assert.match(f.main.textContent,/fallback off/);
 assert.equal(f.main.querySelector('.team-run-approval'),null);
 await f.submit('Send');assert.equal(f.calls.length,1);assert.equal(f.calls[0].body.proposalHash,'displayed-team');assert.equal(f.calls[0].body.expectedVersion,4);assert.equal(f.calls[0].body.message,undefined);
});

test('Send of a new tiny task after a failed attempt dispatches it through same-chat continuation, not the old Run ID',async()=>{
 const f=fixture({status:'paused',statePatch:{runApproval:{requestId:'old-request'}},detailPatch:{resume:{available:true,phase:'builder',reason:'Known failure'}}});
 vm.runInContext("api=async(route,body)=>{calls.push({route,body});return {id:'c',version:9};}",f.context);
 f.write('Build a tiny page with one button that changes its background color.');
 await f.submit('Send');
 assert.equal(f.calls.length,2);
 assert.equal(f.calls[0].route,'/studio/chats/c/messages');
 assert.equal(f.calls[1].route,'/studio/chats/c/retry');
 assert.equal(f.calls[1].body.prompt,f.calls[0].body.text);
 assert.equal(f.calls[1].body.expectedVersion,9);
 assert.notEqual(f.calls[1].body.requestId,'old-request');
 assert.equal(f.calls[1].body.mode,'resume');
 assert.ok(f.calls.every(c=>!c.route.endsWith('/run')&&!c.route.endsWith('/sessions')));
});

test('completed DeepSeek reply failure explains the JSON error and offers same-chat Builder retry on the paused card',async()=>{
 const f=fixture({status:'paused',events:[{id:1,kind:'workspace_write_acquired',content:{writeAccess:{status:'held'}}}]});
 f.context.value={id:'c',status:'paused',version:12,request_id:'demo-request',state:{phase:'builder',roles:{builder:'deepseek'},runApproval:{mode:'team-send'},writeAccess:{status:'released'},failure:{phase:'builder',agent:'deepseek',code:'worker_error'},alert:'DeepSeek final answer is not valid JSON.'},resume:{available:true,phase:'builder'},events:[],executions:[{request_id:'demo-request',agent:'deepseek',phase:'builder',status:'failed',evidence:{deepseekResponse:{failedCheck:'answer_json',completionObserved:true}}}]};
 vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);
 const notice=f.main.querySelector('.chat-notice');
 assert.equal(notice.hidden,false);
 assert.match(notice.textContent,/DeepSeek returned an invalid JSON reply/);
 assert.match(f.main.textContent,/Write access active for this step/);
 const retry=notice.children.find(n=>n.tagName==='button'&&n.textContent==='Try building again');
 assert.ok(retry);
 assert.equal(f.calls.length,0);
 await retry.onclick();
 assert.deepEqual(f.calls.map(c=>c.route),['/studio/chats/c/retry']);
 assert.equal(f.calls[0].body.expectedVersion,12);
 assert.equal(f.calls[0].body.mode,'resume');
 f.context.value.request_id='different-request';
 vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);
 assert.doesNotMatch(notice.textContent,/invalid JSON reply|Try building again/);
});

test('the bottom of a paused chat offers current stage retry after the latest edit was saved without dispatch',async()=>{
 const events=[{id:1,kind:'message',content:{text:'Original prompt'}},{id:2,kind:'run_requested',content:{}},{id:3,kind:'message',content:{text:'Edited prompt'}}];
 const f=fixture({status:'paused',events});
 f.context.value={id:'c',status:'paused',version:17,state:{phase:'builder',roles:{builder:'deepseek'},runApproval:{mode:'team-send'}},resume:{available:true,phase:'builder'},events};
 vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);
 const bottom=f.main.querySelector('.chat-live-activity');
 const retry=bottom.children.find(n=>n.tagName==='button'&&n.textContent==='Try building again');
 assert.ok(retry);
 assert.equal(f.calls.length,0);
 await retry.onclick();
 assert.deepEqual(f.calls.map(c=>c.route),['/studio/chats/c/retry']);
 assert.equal(f.calls[0].body.expectedVersion,17);
 assert.equal(f.calls[0].body.mode,'resume');
 assert.equal(f.calls[0].body.sourceEventId,undefined);
 f.context.value.resume={available:false,reason:'The project changed after the failed step.'};
 vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);
 assert.match(bottom.textContent,/project changed/);
 assert.ok(!bottom.children.some(n=>n.tagName==='button'));
});

test('live events explain actions and setbacks before technical detail',()=>{
 const f=fixture();
 const plain=f.context.window.workspaceConversation.plainEvent;
 const line=(kind,content={},agent='codex-personal')=>plain({kind,agent,content});
 assert.match(line('worker_started',{activePhase:'tester'}),/Codex.*preparing independent tests/i);
 assert.match(line('worker_report',{phase:'tester'}),/tests have not run/i);
 assert.match(line('execution_started',{verificationRole:'builder'}),/Builder main workflow check/);
 assert.match(line('handoff_local',{phase:'builder',nextPhase:'tester'}),/saved files.*tester/i);
 assert.match(line('test_results',{tests:{executed:true,passed:false}}),/tests ran.*failed/i);
 assert.match(line('runner_missing'),/could not run.*no pass/i);
 assert.match(line('repair_council_started'),/asking.*agents.*why/i);
 assert.match(line('repair_council_result',{outcome:'advice_only'}),/advice.*nothing was applied/i);
 assert.match(line('correction_started',{corrections:4,findings:['Caption is hidden']}),/^Correction 4 — still working on Caption is hidden\./);
 assert.match(line('correction_limit'),/earlier attempt.*findings.*saved/i);
 assert.match(line('error',{failure:{agent:'codex-school',phase:'tester',code:'provider_unavailable'}}),/School.*could not.*retry/i);
 assert.match(line('error',{failure:{phase:'tester',code:'rate_limit',fallbackDecision:{reason:'no_eligible_worker'}}}),/No available independent worker.*tester/i);
 assert.match(line('error',{failure:{agent:'deepseek',phase:'builder',code:'body_limit'},writeAccess:{unknownOutcome:true}}),/could not confirm.*completion/i);
 assert.match(line('error',{failure:{agent:'deepseek',phase:'builder',code:'worker_error',message:'DeepSeek final answer is not valid JSON.'}}),/reply.*could not read.*no project files/i);
});

test('a paused pre-council run explains the blocker and makes council Retry an explicit choice',async()=>{
 const f=fixture({status:'paused'}),events=[];
 const state={phase:'tester',roles:{tester:'codex-personal'},alert:'Work paused',runApproval:{mode:'team-send'},failure:{agent:'codex-personal',phase:'tester',code:'worker_error',message:'The selected project context is incomplete; reduce the approved task scope before dispatch.'}};
 f.context.value={id:'c',status:'paused',version:17,state,resume:{available:false,councilAvailable:true,phase:'tester',reason:'The saved project files exceed the worker input limit.'},events};
 vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);
 const bottom=f.main.querySelector('.chat-live-activity'),enable=()=>bottom.children.find(n=>n.tagName==='button'&&n.textContent==='Enable council and retry');
 assert.match(f.main.querySelector('.chat-notice').textContent,/Paused: The saved files are too large/);
 assert.match(bottom.textContent,/not set to use the repair council/);
 assert.ok(enable().disabled);assert.equal(f.calls.length,0);
 f.context.value.resume.available=true;
 vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);
 assert.ok(!enable().disabled);await enable().onclick();
 assert.equal(f.calls[0].body.repairCouncil,true);assert.equal(f.calls[0].body.expectedVersion,17);
});

test('a council disagreement explains the failed Tester, saved Builder checkpoint, and safe retry',async()=>{
 const f=fixture({status:'paused'});
 f.context.value={id:'c',status:'paused',version:22,state:{phase:'tester',roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'},runApproval:{mode:'team-send',council:{voters:['deepseek','codex-personal','claude-code']}},failure:{agent:'codex-personal',phase:'tester',code:'worker_error',message:'Codex (Personal) stopped while testing: workspace routing discovery timed out.'},alert:'The squad could not agree on a fix. Your findings and checkpoint are saved.',teamCheckpointHash:'checkpoint-22',writeAccess:{status:'released',verifiedCheckpoint:true}},resume:{available:true,phase:'tester',checkpointHash:'checkpoint-22',reason:'Resume the saved Tester step.'},events:[{id:9,kind:'repair_council_result',content:{outcome:'disagreement',summary:'The squad met but could not agree on a fix it could apply.'}}]};
 vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);
 assert.match(f.main.textContent,/Failed stage: Tester/);
 assert.match(f.main.textContent,/Recorded reason: Codex \(Personal\) stopped while testing: workspace routing discovery timed out\./);
 assert.match(f.main.textContent,/Repair council: no fix applied/);
 assert.match(f.main.textContent,/Builder checkpoint: saved and verified/);
 const retry=f.button('Try testing again');assert.ok(retry);await retry.onclick();
 assert.equal(f.calls[0].route,'/studio/chats/c/retry');assert.equal(f.calls[0].body.mode,'resume');assert.equal(f.calls[0].body.expectedVersion,22);
 vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);
 assert.match(f.main.textContent,/Failed stage: Tester/);assert.ok(f.button('Try testing again'));
});

test('an unknown worker outcome never exposes a retry action even after local process exit',()=>{
 const f=fixture({status:'paused'});
 f.context.value={id:'c',status:'paused',version:23,state:{phase:'tester',roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'},runApproval:{mode:'team-send'},failure:{agent:'codex-personal',phase:'tester',code:'timeout',unknownOutcome:true},alert:'Worker outcome is unknown. No verified checkpoint was accepted.',writeAccess:{status:'released',unknownOutcome:true}},resume:{available:false,phase:'tester',reason:'Worker outcome is unknown; verify the previous worker before retrying.'},events:[]};
 vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);
 assert.doesNotMatch(f.main.textContent,/Retry Tester stage/);assert.match(f.main.textContent,/Worker outcome is unknown/);assert.equal(f.calls.length,0);
});
test('a repeating problem is named on the pause banner',()=>{
 const f=fixture({status:'paused'});
 f.context.value={id:'c',status:'paused',version:3,state:{phase:'tester',roles:{tester:'codex-personal'},alert:'STUCK: the same problem came back after 3 repairs. Work is paused and your files are saved.'},events:[],executions:[]};
 vm.runInContext('window.workspaceConversation.updateActivity(value)',f.context);
 assert.match(f.main.querySelector('.chat-notice').children[0].textContent,/^Stuck: the same problem came back after 3 repairs/);
});

// The progress card: one run is told as a few steps, with every saved event kept underneath.
const at=seconds=>new Date(Date.UTC(2026,0,1,0,0,seconds)).toISOString();
const run=(...rows)=>rows.map(([kind,content={},agent],i)=>({id:i+1,kind,content,agent,created_at:at(i*10)}));
const began=phase=>['worker_started',{activePhase:phase},{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'}[phase]];
const saved=['files_saved',{files:[{path:'index.html'},{path:'app.js'}]},'deepseek'];
const passed=['test_results',{tests:{executed:true,passed:true,summary:'ok'}},'codex-personal'],failed=['test_results',{tests:{executed:true,passed:false,summary:'no'}},'codex-personal'];
const approved=['independent_review',{decision:'approved',summary:'fine'},'claude-code'];
const cardsOf=f=>all(f.main).filter(n=>n.className?.split(' ')[0]==='run-card');
const stepsOf=card=>all(card).filter(n=>n.className==='run-step').map(n=>n.dataset.status);
const shown=node=>node.className==='run-details'?'':(node.text||'')+' '+node.children.map(shown).join(' ');

test('a running build shows its steps, and technical records stay folded but complete',()=>{
 const events=run(['message',{text:'Build it'}],['run_requested'],began('builder'),['writer_lease'],['api_usage'],saved,began('tester'));
 const f=fixture({status:'running',events}),[card]=cardsOf(f);
 assert.deepEqual(stepsOf(card),['done','active','waiting']);
 assert.match(shown(card),/Step 2 of 3/);assert.match(shown(card),/DeepSeek saved 2 files/);assert.doesNotMatch(shown(card),/writer.lease|api usage/i);
 const details=all(card).find(n=>n.className==='run-details');assert.notEqual(details.open,true);assert.match(details.textContent,/technical details \(6\)/i);
 assert.deepEqual(all(f.main).filter(n=>n.dataset.eventId!==undefined).map(n=>n.dataset.eventId),[1,2,3,4,5,6,7]);
 assert.ok(all(card).some(n=>n.className==='run-bar'));
});
test('a failed test is shown as a fix in progress and never as a pass',()=>{
 const events=run(['message',{text:'Build it'}],began('builder'),saved,began('tester'),failed,['correction_started',{corrections:1}],began('builder'));
 const f=fixture({status:'running',events}),[card]=cardsOf(f);
 assert.deepEqual(stepsOf(card),['active','waiting','waiting']);assert.match(shown(card),/Fixing a problem/);assert.match(shown(card),/Will test the fix/);assert.doesNotMatch(shown(card),/tests passed/i);
});
test('finished work offers a look, a change and keeping it, and only Keep it accepts',async()=>{
 const events=run(['message',{text:'Build it'}],began('builder'),saved,began('tester'),passed,began('reviewer'),approved,['ready_for_owner']);
 const f=fixture({status:'awaiting_owner',events}),[card]=cardsOf(f);
 assert.deepEqual(stepsOf(card),['done','done','done']);assert.match(shown(card),/ready/i);assert.match(shown(card),/tests passed/i);assert.ok(!all(card).some(n=>n.className==='run-bar'));
 const opened=[];f.context.window.workspacePreview={open(){opened.push('open');}};f.context.window.workspaceShell={showTools(id){opened.push(id);}};
 await f.button('See my page').onclick();assert.deepEqual(opened,['chat-preview-tools','open']);
 await f.button('Ask for a change').onclick();assert.equal(f.calls.length,0);
 await f.button('Keep it').onclick();assert.deepEqual(f.calls.map(c=>c.route),['/studio/chats/c/accept']);
});
test('files changed after approval offer a check instead of a Keep it that would be refused',async()=>{
 const events=run(['message',{text:'Build it'}],began('builder'),saved,began('tester'),passed,began('reviewer'),approved,['ready_for_owner']);
 const f=fixture({status:'awaiting_owner',events,detailPatch:{version:7,handEdits:{complete:true,files:[{path:'sw.js',change:'modified'},{path:'new.js',change:'added'}]}}});
 assert.equal(f.button('Keep it'),undefined);assert.match(f.main.textContent,/2 files changed/);assert.match(f.main.textContent,/sw\.js/);assert.match(f.main.textContent,/not rebuilt/);assert.equal(f.calls.length,0);
 await f.button('Check my changes').onclick();
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].route,'/studio/chats/c/retry');assert.equal(f.calls[0].body.mode,'check');assert.equal(f.calls[0].body.expectedVersion,7);
});
test('finished work without a page offers its files instead',()=>{
 const f=fixture({status:'awaiting_owner',events:run(['message',{text:'x'}],began('builder'),['files_saved',{files:[{path:'add.mjs'}]},'deepseek'],['ready_for_owner'])});
 assert.equal(f.button('See my page'),undefined);assert.ok(f.button('See the files'));
});
test('a paused run says where it stopped, shows no moving bar and does not claim success',()=>{
 const f=fixture({status:'paused',events:run(['message',{text:'x'}],began('builder'),saved,began('tester'),['error',{alert:'stopped'}])}),[card]=cardsOf(f);
 assert.deepEqual(stepsOf(card),['done','paused','waiting']);assert.match(shown(card),/Paused while testing/);assert.ok(!all(card).some(n=>n.className==='run-bar'));assert.equal(f.button('Keep it'),undefined);
});
test('a retry of the last step says the earlier steps were already done, and older attempts shrink',()=>{
 const f=fixture({status:'running',events:run(['message',{text:'Build it'}],began('builder'),saved,['error',{}],['retry_started',{text:'Build it'}],began('reviewer'))}),cards=cardsOf(f);
 assert.equal(cards.length,2);assert.deepEqual(stepsOf(cards[0]),[]);assert.match(shown(cards[0]),/Stopped while building/);
 assert.deepEqual(stepsOf(cards[1]),['earlier','earlier','active']);assert.match(shown(cards[1]),/Already done/);
 assert.match(f.main.textContent,/You tried again/);
});
test('live events move the card forward without redrawing the page or losing the draft',()=>{
 const events=run(['message',{text:'x'}],began('builder'));const f=fixture({status:'running',events});f.write('My draft');
 f.context.value={id:'c',status:'running',state:{phase:'tester'},events:[...events,...run(['a'],['b'],saved,began('tester')).slice(2)],executions:[]};
 vm.runInContext('window.workspaceConversation.updateActivity(value);window.workspaceConversation.updateActivity(value)',f.context);
 const [card]=cardsOf(f);assert.deepEqual(stepsOf(card),['done','active','waiting']);assert.match(all(card).find(n=>n.className==='run-details').textContent,/\(3\)/);
 assert.equal(all(f.main).find(n=>n.tagName==='textarea').value,'My draft');
});
test('a saved message without a run gets no progress card steps, and a question to the owner stays visible',()=>{
 const f=fixture({events:run(['message',{text:'Fix it'}],['method_clarification',{question:'What should change?'}])});
 assert.equal(cardsOf(f).filter(c=>stepsOf(c).length).length,0);assert.match(shown(f.main),/What should change\?/);
});
test('status words are plain',()=>{
 const f=fixture();f.context.samples=['awaiting_owner','running','accepted','paused'].map(status=>({status,state:{}}));
 assert.deepEqual([...vm.runInContext('samples.map(window.workspaceConversation.statusLabel)',f.context)],['Ready for you','Working','Finished','Paused']);
});
