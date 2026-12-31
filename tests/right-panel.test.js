import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';
import {requestChanges} from '../src/services/workspace-inspection.js';
import {hashText} from '../src/services/project-files.js';

// A small page stand-in: enough to draw the panel and press its tabs.
let focused=null;
class Node {
 constructor(tag='div'){this.tag=tag;this.tagName=tag.toUpperCase();this.children=[];this.attrs={};this.dataset={};this.className='';this.hidden=false;this.scrollTop=0;this.style={setProperty:(k,v)=>this.attrs[k]=v};const own=new Set();this.own=own;this.classList={add:k=>own.add(k),remove:k=>own.delete(k),contains:k=>own.has(k),toggle:(k,on)=>on?own.add(k):own.delete(k)};this.events=new Map();if(tag==='details')this.open=false;}
 append(...items){for(const n of items){n.remove?.();n.parent=this;this.children.push(n);}}
 prepend(n){n.remove();n.parent=this;this.children.unshift(n);}
 insertBefore(n,before){if(!before)return this.append(n);n.remove();n.parent=this;this.children.splice(this.children.indexOf(before),0,n);}
 remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;}}
 replaceChildren(...items){for(const c of [...this.children])c.remove();this.append(...items);}
 setAttribute(k,v){this.attrs[k]=String(v);} getAttribute(k){return this.attrs[k]??null;}
 addEventListener(k,fn){this.events.set(k,fn);} removeEventListener(k){this.events.delete(k);} setPointerCapture(){}
 focus(){focused=this;} scrollIntoView(){} getBoundingClientRect(){return {width:500};}
 get parentElement(){return this.parent;} get firstChild(){return this.children[0];} get lastChild(){return this.children.at(-1);} get clientWidth(){return this.wide||1200;}
 get textContent(){return (this.text||'')+this.children.map(c=>c.textContent).join(' ');} set textContent(v){this.text=String(v);for(const c of [...this.children])c.remove();}
 querySelector(s){return all(this).slice(1).find(n=>s[0]==='.'&&String(n.className).split(' ').includes(s.slice(1)))||null;}
 querySelectorAll(s){return all(this).slice(1).filter(n=>s[0]==='.'&&String(n.className).split(' ').includes(s.slice(1)));}
}
const all=n=>[n,...n.children.flatMap(all)],KEY='devsquad.workspace.layout.v1',source=name=>fs.readFileSync(new URL('../src/dashboard/'+name,import.meta.url),'utf8');
function page(saved='{}',{narrow=false}={}){
 focused=null;
 const body=new Node('body'),sidebar=new Node('aside'),bottom=new Node(),root=new Node(),menu=new Node(),layoutButton=new Node(),label=new Node();
 sidebar.className='sidebar';bottom.className='sidebar-bottom';sidebar.append(bottom);root.id='content';menu.id='layout-options';layoutButton.id='workspace-layout';label.id='page-label';body.append(sidebar,root,menu,layoutButton,label);
 const storage=new Map([[KEY,saved]]),document={body,createElement:t=>new Node(t),querySelector:s=>body.querySelector(s),getElementById:id=>all(body).find(n=>n.id===id)||null,addEventListener(){},get activeElement(){return focused;}};
 const mounted=[],window={matchMedia:()=>({matches:narrow}),addEventListener(){},workspaceConversation:{mount(){},restoreScroll(){},newSession(){},statusLabel:s=>s},workspacePreview:{mount(){mounted.push('preview');},visible(on){mounted.push('visible:'+on);},cleanup(){}}};
 const context=vm.createContext({document,window,localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)}});
 vm.runInContext(source('workspace-shell.js'),context);
 const draw=(chat={id:'c',project_id:'p',title:'Bike shop',status:'awaiting_owner',version:1,state:{phase:'reviewer',roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'}}},extra=[])=>{
  const heading=new Node(),composer=new Node(),grid=new Node();heading.className='page-heading';composer.className='panel';grid.className='grid';window.workspaceShell.remember();root.replaceChildren(heading,composer,...extra,grid);
  window.workspaceShell.render({view:'demo',studioProject:'p',studioChat:chat?.id||null,data:{studio:{projects:[{id:'p',name:'Shop'}],chats:chat?[chat]:[]}}});
 };
 return {window,body,root,storage,mounted,draw,layout:()=>JSON.parse(storage.get(KEY)),tab:n=>document.getElementById('panel-tab-'+n),panel:n=>document.getElementById('panel-'+n),byId:id=>document.getElementById(id),named:n=>all(body).find(x=>x.attrs['aria-label']===n)};
}
const NAMES=['preview','changes','files','team','activity'],open=f=>NAMES.filter(n=>!f.panel(n).hidden);

test('the right panel shows five tabs and one screen at a time',()=>{
 const f=page();f.draw();
 assert.deepEqual(NAMES.map(n=>f.tab(n).textContent),['Preview','Changes','Files','Team','Activity']);
 for(const n of NAMES){f.tab(n).onclick();assert.deepEqual(open(f),[n]);assert.deepEqual(NAMES.filter(x=>f.tab(x).attrs['aria-selected']==='true'),[n]);assert.deepEqual(NAMES.filter(x=>f.tab(x).tabIndex===0),[n]);assert.equal(f.layout().tab,n);assert.equal(f.panel(n).attrs['aria-labelledby'],'panel-tab-'+n);}
});
test('arrow, Home and End keys move between the tabs and carry the focus',()=>{
 const f=page();f.draw();const press=(from,key)=>{let stopped=false;f.tab(from).onkeydown({key,preventDefault(){stopped=true;}});return stopped;};
 f.tab('team').onclick();assert.ok(press('team','ArrowRight'));assert.deepEqual(open(f),['activity']);assert.equal(focused.id,'panel-tab-activity');
 press('activity','ArrowRight');assert.deepEqual(open(f),['preview']);press('preview','ArrowLeft');assert.deepEqual(open(f),['activity']);press('activity','Home');assert.deepEqual(open(f),['preview']);press('preview','End');assert.deepEqual(open(f),['activity']);
 assert.equal(press('activity','a'),false);assert.deepEqual(open(f),['activity']);
});
test('every older shortcut into the panel opens the right tab, even when the panel was closed',()=>{
 for(const [id,want] of [['chat-preview-tools','preview'],['chat-development-tools','changes'],['chat-file-tools','files'],['chat-team-tools','team'],['chat-execution-tools','team'],['chat-session-tools','team'],['chat-output-tools','activity'],['chat-recovery-tools','activity']]){
  const f=page('{"developmentClosed":true}');f.draw();f.window.workspaceShell.showTools(id);assert.deepEqual(open(f),[want],id);assert.equal(f.body.own.has('development-closed'),false,id);
 }
});
test('the running preview is shown only while its tab is open',()=>{
 const f=page();f.draw();f.tab('preview').onclick();assert.equal(f.mounted.at(-1),'visible:true');assert.equal(f.body.own.has('preview-closed'),false);f.tab('files').onclick();assert.equal(f.mounted.at(-1),'visible:false');assert.equal(f.body.own.has('preview-closed'),true);
});
test('the chosen tab and width come back, and a damaged saved layout falls back safely',()=>{
 const f=page('{"tab":"files","panel":620}');f.draw();assert.deepEqual(open(f),['files']);assert.equal(f.body.attrs['--workspace-panel'],'620px');
 for(const bad of ['{"tab":"nope","panel":999999}','{"tab":7,"panel":"wide"}','null','not json']){const g=page(bad);g.draw();assert.deepEqual(open(g),['team'],bad);assert.ok(parseInt(g.body.attrs['--workspace-panel'])<=1000,bad);}
 const older=page('{"previewClosed":false}');older.draw();assert.deepEqual(open(older),['preview']);
});
test('the panel can be resized by keyboard and pointer and always leaves room for the chat',()=>{
 const f=page('{"panel":440}');f.draw();const bar=f.named('Resize the panel');bar.onkeydown({key:'ArrowLeft',preventDefault(){}});assert.ok(f.layout().panel>440);
 bar.onkeydown({key:'End',preventDefault(){}});assert.equal(f.layout().panel,820);
 bar.onpointerdown({button:0,clientX:700,pointerId:1});bar.events.get('pointermove')({clientX:600});assert.equal(f.layout().panel,600);bar.events.get('pointerup')();assert.equal(bar.events.size,0);
});
test('Preview focus opens the preview instead of hiding it',()=>{
 const f=page();f.draw();f.window.workspaceShell.usePreset('preview');assert.deepEqual(open(f),['preview']);assert.equal(f.body.own.has('development-closed'),false);assert.equal(f.body.own.has('preview-closed'),false);
});
test('Stop buttons for other running work stay visible on every tab',()=>{
 const f=page(),stop=new Node('button');stop.className='studio-stopbar';stop.textContent='Stop other chat';f.draw(undefined,[stop]);
 const kept=all(f.root).find(n=>n.textContent==='Stop other chat'&&n.tag==='button');assert.ok(kept);
 for(const n of NAMES){f.tab(n).onclick();for(let at=kept;at;at=at.parent)assert.equal(at.hidden,false,n);}
});
test('the Team tab follows the saved run and never calls waiting work done',()=>{
 const f=page(),roles={builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'},job=(status,phase)=>({id:'c',project_id:'p',title:'t',version:2,status,state:{phase,roles}});
 const shown=()=>Object.fromEntries(f.byId('chat-team-tools').querySelectorAll('.agent-standing').concat(all(f.byId('chat-team-tools')).filter(n=>n.dataset.role)).map(n=>[n.dataset.role,n.textContent]));
 f.draw(job('running','builder'));assert.deepEqual(shown(),{builder:'Building',tester:'Up next',reviewer:'Up next'});
 f.window.workspaceShell.updateRun(job('running','reviewer'));assert.deepEqual(shown(),{builder:'Done',tester:'Done',reviewer:'Reviewing'});
 f.window.workspaceShell.updateRun(job('paused','tester'));assert.deepEqual(shown(),{builder:'Done',tester:'Paused',reviewer:'Waiting'});
 f.window.workspaceShell.updateAssignments('p','c',{...roles,tester:'nemotron'},false);assert.deepEqual(shown(),{builder:'Done',tester:'Paused',reviewer:'Waiting'});
 f.window.workspaceShell.updateRun(job('awaiting_owner','reviewer'));assert.deepEqual(shown(),{builder:'Done',tester:'Done',reviewer:'Done'});
 f.window.workspaceShell.updateRun({...job('running','builder'),id:'another'});assert.equal(shown().builder,'Done');
 f.draw(job('ready','builder'));assert.deepEqual(shown(),{builder:'Ready',tester:'Ready',reviewer:'Ready'});
});
test('redrawing the page keeps the reader where they were',()=>{
 const f=page();f.draw();f.tab('files').onclick();f.panel('files').scrollTop=240;f.tab('files').focus();f.draw();assert.deepEqual(open(f),['files']);assert.equal(f.panel('files').scrollTop,240);assert.equal(focused.id,'panel-tab-files');
});

test('the page notes the reader\'s place before it clears itself',()=>{const text=source('dashboard.js'),at=text.indexOf('workspaceShell?.remember?.()');assert.ok(at>0&&at<text.indexOf('root.replaceChildren()',at-60));});

function changesPage(api){
 const document={createElement:t=>new Node(t),createTextNode:t=>{const n=new Node('#text');n.text=t;return n;}},window={},context=vm.createContext({document,window,api,el:(t,c,x)=>{const n=new Node(t);n.className=c||'';if(x!==undefined)n.textContent=x;return n;},add:(n,...c)=>{n.append(...c);return n;},p:t=>new Node('p')});
 vm.runInContext(source('code-view.js'),context);vm.runInContext(source('panel-changes.js'),context);return window.workspaceChanges;
}
const mount=(changes,chat={id:'c',version:1})=>{const host=new Node();changes.mount({studioChat:chat?.id||null,data:{studio:{chats:chat?[chat]:[]}}},host);return host;},settle=()=>new Promise(setImmediate);
test('the Changes tab counts exact added and removed lines, even deep in a long file',()=>{
 const {compare}=changesPage(async()=>({})),long=Array.from({length:3000},(_,i)=>'line '+i),edited=[...long];edited[1500]='changed';edited.splice(2000,0,'extra');
 let r=compare(long.join('\n'),edited.join('\n'));assert.deepEqual([r.added,r.removed],[2,1]);assert.ok(r.rows.some(x=>x.kind==='added'&&x.text==='changed'&&x.line===1501));
 r=compare('a\nb\nc\n','a\nB\nc\n');assert.deepEqual([r.added,r.removed],[1,1]);r=compare(null,'a\nb\n');assert.deepEqual([r.added,r.removed],[2,0]);r=compare('same','same');assert.deepEqual([r.added,r.removed],[0,0]);
});
test('the Changes tab says so when loading, empty, failed and when no chat is open',async()=>{
 assert.match(mount(changesPage(async()=>({files:[]})),null).textContent,/Open a chat/);
 let host=mount(changesPage(async()=>({files:[]})));assert.match(host.textContent,/Loading changes/);await settle();assert.match(host.textContent,/No files have changed yet/);
 let fail=true;host=mount(changesPage(async()=>{if(fail)throw Error('The connection was lost.');return {files:[{path:'a.js',status:'added',before:null,after:'x'}],latestRequest:true};}));await settle();assert.match(host.textContent,/connection was lost/);
 fail=false;all(host).find(n=>n.textContent==='Try again').onclick();await settle();assert.match(host.textContent,/1 file changed/);assert.match(host.textContent,/latest request/);
});
test('project code is only ever shown as text',async()=>{
 const host=mount(changesPage(async()=>({files:[{path:'<img src=x>.html',status:'added',before:null,after:'<script>alert(1)</script>'}]})));await settle();
 assert.ok(!all(host).some(n=>['script','img'].includes(n.tag)));assert.match(host.textContent.replaceAll(' ',''),/<script>alert/);assert.doesNotMatch(source('panel-changes.js'),/innerHTML|insertAdjacentHTML/);
});

test('the Team tab names each model, flags a newer one and asks the server only when needed',async()=>{
 const {document,host,make}=(()=>{const body=new Node('body'),tab=new Node('button');tab.id='panel-tab-team';body.append(tab);return {document:{createElement:t=>new Node(t),getElementById:id=>all(body).find(n=>n.id===id)||null},host:body,make:ids=>{const box=new Node();for(const id of ids){const line=new Node('small');line.className='agent-model';line.dataset.agent=id;box.append(line);}body.append(box);return box;}};})();
 let calls=[],fail=false;const window={},api=async(route,body)=>{calls.push([route,!!body]);if(fail)throw Error('The connection was lost.');return {checkedAt:'2026-12-31T12:00:00Z',problem:false,rows:[{id:'claude-code',model:'claude-opus-5-5',name:'Claude Opus 5.5',source:'last_run',newer:{id:'claude-opus-5.6',name:'Claude Opus 5.6'},update:{installed:'2.1.353',latest:'2.1.358'}},{id:'deepseek',model:'deepseek-flash',name:'DeepSeek Flash',source:'setting',follows:'DeepSeek V4.1 Flash 1214',newer:null},{id:'codex-personal',model:null,newer:null}]};};
 vm.runInContext(source('panel-models.js'),vm.createContext({document,window,api}));const tab=document.getElementById('panel-tab-team');
 let box=make(['deepseek','codex-personal','claude-code']);window.workspaceModels.show(box);assert.match(box.textContent,/Checking the model/);await settle();
 assert.match(box.textContent,/DeepSeek Flash · now DeepSeek V4\.1 Flash 1214/);assert.match(box.textContent,/Claude Opus 5\.5/);assert.match(box.textContent,/Claude Opus 5\.6 is out\. Update Claude Code from 2\.1\.353 to 2\.1\.358: open PowerShell and run & "\$HOME\\\.local\\bin\\claude\.exe" update/);assert.match(box.textContent,/Model not reported yet/);assert.ok(tab.own.has('has-news'));
 window.workspaceModels.show(make(['deepseek']));assert.equal(calls.length,1);assert.equal(tab.own.has('has-news'),false);
 window.workspaceModels.show(box=make(['claude-code']),{ended:true});await settle();assert.equal(calls.length,2);
 fail=true;all(box).find(n=>n.textContent==='Check again').onclick();await settle();assert.deepEqual(calls.at(-1),['/studio/models/check',true]);assert.match(box.textContent,/connection was lost/);assert.match(box.textContent,/Claude Opus 5\.5/);
});

function server(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'right-panel-')),r=createApp(loadConfig({DATABASE_PATH:path.join(dir,'db.sqlite'),WORKSPACE_DIR:path.join(dir,'projects'),BACKUP_DIR:path.join(dir,'backups'),DEEPSEEK_API_KEY:'fixture-private-key-123456'}),{fetchImpl:async()=>{throw Error('No network');},studioOptions:{schedule(){}}}),studio=r.team.studio;
 t.after(async()=>{await studio.close();r.team.messenger.close();r.db.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 const project=studio.project({name:'Panel fixture'}),chat=studio.create(project.id,'Build it');let clock=0;
 const stamp=()=>new Date(Date.UTC(2026,0,1,0,0,clock++)).toISOString();
 const save=(file,before,after)=>r.db.prepare('INSERT INTO studio_revisions VALUES (?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),chat.id,file,before,after,before===null?null:hashText(before),hashText(after),stamp());
 const retry=mode=>r.db.prepare("INSERT INTO studio_events (chat_id,agent,kind,content,created_at) VALUES (?,'dev-squad','retry_started',?,?)").run(chat.id,JSON.stringify({mode}),stamp());
 return {r,studio,project,chat,save,retry};
}
test('Changes joins many saves of one file and starts again only for a new request',t=>{
 const f=server(t);f.save('a.js',null,'one');f.save('a.js','one','two');f.save('b.js','same','other');f.save('b.js','other','same');
 let v=requestChanges(f.studio,f.chat.id);assert.deepEqual(v.files,[{path:'a.js',status:'added',before:null,after:'two'}]);assert.equal(v.latestRequest,false);
 f.retry('resume');assert.equal(requestChanges(f.studio,f.chat.id).files.length,1);
 f.retry('new');f.save('a.js','two','three');v=requestChanges(f.studio,f.chat.id);assert.deepEqual(v.files,[{path:'a.js',status:'modified',before:'two',after:'three'}]);assert.equal(v.latestRequest,true);
});
test('Changes never returns secrets or oversized files, and still lists the others',t=>{
 const f=server(t);f.save('key.js',null,'const k="fixture-private-key-123456";');f.save('big.js',null,'x'.repeat(400000));f.save('ok.js',null,'fine');
 const v=requestChanges(f.studio,f.chat.id);assert.doesNotMatch(JSON.stringify(v),/fixture-private-key/);assert.deepEqual(v.files.map(x=>[x.path,!!x.hidden]),[['key.js',true],['big.js',true],['ok.js',false]]);assert.throws(()=>requestChanges(f.studio,'missing'));
});
