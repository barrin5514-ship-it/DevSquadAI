// Written by Codex in a separate copy on 2026-12-27, then moved here. All workers are SIMULATED.
﻿import {test} from 'node:test';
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
test('SIMULATED HTML and code are literal even in long messages',()=>{
 const text='<em>code</em> const n = 42; '+ 'x'.repeat(99000)+' tail';
 const f=fixture({events:[{id:1,kind:'message',content:{text}}]});
 assert.ok(f.main.textContent.includes(text));
 assert.ok(!all(f.main).some(n=>n.tagName==='em'||n.innerHTML?.includes('<em>')));
});
test('SIMULATED failed Send retains draft and submission ID',async()=>{
 const f=fixture(),text='Keep this draft after connection loss';
 f.write(text);
 await new Promise(setImmediate);
 vm.runInContext("api=async(route,body)=>{calls.push({route,body});throw Error('Offline')}",f.context);
 await f.submit('Send');
 assert.equal(all(f.main).find(n=>n.tagName==='textarea').value,text);
 await f.submit('Send');
 assert.equal(f.calls.length,2);
 assert.ok(f.calls[0].body.requestId);
 assert.equal(f.calls[1].body.requestId,f.calls[0].body.requestId);
});
test('SIMULATED another tab saving must not erase a newer draft',async()=>{
 const storage=new Map(),a=fixture({storage}),b=fixture({storage});
 a.write('first tab');b.write('unsaved text from tab two');
 assert.equal(all(fixture({storage}).main).find(n=>n.tagName==='textarea').value,'unsaved text from tab two'); await a.submit('Save message');
 assert.equal(a.calls.length,1);
 const reopened=fixture({storage});
 assert.equal(all(reopened.main).find(n=>n.tagName==='textarea').value,'unsaved text from tab two');
});

