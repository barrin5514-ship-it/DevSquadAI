// SIMULATED DOM adapted from tests/conversation-ui.test.js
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
function fixture({status='ready',empty=false,events=[],hasReview=false,readOnly=false,teamAvailable=false,statePatch={},detailPatch={},storage=new Map()}={}){
 const body=new Element('body'),main=new Element('main'),sidebar=new Element('aside'),nav=new Element('nav'),bottom=new Element('div');bottom.className='sidebar-bottom';sidebar.append(nav,bottom);body.append(main,sidebar);const nodes=new Map();
 const document={body,createElement:t=>new Element(t),createTextNode:text=>{const node=new Element("#text");node.text=text;return node;},querySelectorAll:()=>[],getElementById:id=>all(body).find(n=>n.id===id)||nodes.get(id)||null};for(const id of ['refresh','guide-button','close-guide','notice'])nodes.set(id,new Element('div'));
 const calls=[],context=vm.createContext({document,window:{history:{replaceState(){}},location:{hash:''},addEventListener(){},scrollTo(){}},crypto:{randomUUID},localStorage:{getItem(k){return storage.has(k)?storage.get(k):null;},setItem(k,v){storage.set(k,String(v));},removeItem(k){storage.delete(k);}},queueMicrotask(){},setTimeout:()=>0,clearTimeout(){},URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){}},fetch:()=>new Promise(()=>{})});
 vm.runInContext(fs.readFileSync(new URL('../../src/dashboard/dashboard.js',import.meta.url),'utf8'),context);context.calls=calls;context.hasReview=hasReview;context.main=main;context.sidebar=sidebar;context.inputEvents=events;
 vm.runInContext(`state.busy=false;state.studioProject='p';state.studioChat=${empty?'null':"'c'"};state.data={studio:{projects:[{id:'p',name:'Project',agentChangesAllowed:${!readOnly}}],chats:${empty?'[]':"[{id:'c',project_id:'p',status:'"+status+"',title:'Saved chat',state:{goal:'Existing goal',roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'}}}]"},workers:{model:'Configured model'}}};state.studioDetail={id:'c',events:inputEvents};api=async(route,body)=>{if(route.endsWith('/send-proposal'))return {project:'Project',projectId:'p',sessionId:route.split('/')[3],version:4,hash:'displayed-team',roles:{builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'},policy:{enabled:false,allowedWorkers:[]},issues:[]};calls.push({route,body});return {id:route.endsWith('/messages')?route.split('/')[3]:'new-chat',events:[]};};refresh=async()=>{};notify=()=>{};draw=()=>{};`,context);
 context.detailPatch=detailPatch;context.statePatch=statePatch;vm.runInContext('if(state.data.studio.chats[0])Object.assign(state.data.studio.chats[0].state,statePatch);Object.assign(state.studioDetail,detailPatch)',context);
 if(hasReview)vm.runInContext("state.data.studio.chats[0].state.review={artifactHash:'reviewed-hash'};state.studioDetail.events=[{id:1,kind:'independent_review',content:{artifactHash:'reviewed-hash',decision:'approved',summary:'Recorded review'}}];",context);
 if(teamAvailable)context.window.workspaceRoles={mount(_s,area){const panel=new Element('details');panel.open=false;area.append(panel);return panel;}};vm.runInContext(fs.readFileSync(new URL('../../src/dashboard/conversations.js',import.meta.url),'utf8'),context);vm.runInContext('window.workspaceConversation.mount(state,main,sidebar)',context);
 const find=t=>all(main).find(n=>n.tagName===t),button=name=>all(main).find(n=>n.tagName==='button'&&n.textContent===name);
 return {calls,main,context,button,write(text){find('textarea').value=text;find('textarea').oninput();},submit:async name=>{await new Promise(setImmediate);return find('form').onsubmit({preventDefault(){},submitter:button(name)});}};
}

const event=(id,kind,content={})=>({id,kind,content,agent:'deepseek',created_at:new Date(1700000000000+id*1000).toISOString()})
const start=(id,phase)=>event(id,'worker_started',{phase})
const build=start(1,'builder'),check=start(2,'tester'),review=start(3,'reviewer')
const ready=event(4,'ready_for_owner')
const show=(events,status='running',statePatch={})=>fixture({events,status,statePatch})
const live=(f,events,status='running')=>f.context.window.workspaceConversation.updateActivity({id:'c',state:{},status,events})
const title=f=>f.main.querySelector('.run-title').textContent
test('duplicate events in one live update appear once in details',()=>{
 const f=show([build]);live(f,[build,check,check])
 assert.equal(all(f.main).filter(n=>String(n.dataset.eventId)==='2').length,1)
})
test('late Tester event does not rewind the newer review',()=>{
 const f=show([build,review]);live(f,[build,check,review])
 assert.equal(title(f),'Getting a second opinion')
})
test('a second delivery of the same live snapshot keeps step order',()=>{
 const f=show([build]);for(let i=0;i<2;i++)live(f,[build,check,review])
 assert.deepEqual(all(f.main).filter(n=>n.dataset.eventId).map(n=>+n.dataset.eventId),[1,2,3])
})
test('Stop after a late update removes the moving bar',()=>{
 const f=show([build]);live(f,[build,check],'stopped')
 assert.equal(f.main.querySelector('.run-bar'),null)
})
test('accepted reload keeps Finished without another Keep it',()=>{
 const f=show([build,check,review,ready],'accepted')
 assert.deepEqual([title(f),!!f.button('Keep it')],['Finished',false])
})
test('follow-up build removes prior finish controls',()=>{
 const f=show([build,review,ready],'awaiting_owner')
 assert.ok(f.button('Keep it'))
 live(f,[event(5,'message',{text:'Add a clock'}),start(6,'builder')])
 assert.equal(!!f.button('Keep it'),false)
})
test('HTML in queued text stays literal',()=>{
 const text='<b>plain & simple</b>',f=show([build,event(2,'message_queued',{text})])
 assert.ok(f.main.querySelector('.from-owner').textContent.includes(text))
})
test('long owner message retains its final instruction after reload',()=>{
 const text='界'.repeat(3900)+' END',f=show([event(1,'message',{text}),check])
 assert.ok(f.main.querySelector('.from-owner').textContent.includes(text))
})
test('builder-only clock has one step even after files are saved',()=>{
 const f=show([build,event(2,'files_saved',{files:[{path:'a.txt'}]})],'running',{executionMode:'builder-only'})
 assert.match(f.main.querySelector('.run-clock').textContent,/Step 1 of 1/)
})
test('a stopped retest cannot display a previous passing result as current',()=>{
 const f=show([build,check,event(3,'test_results',{tests:{executed:true,passed:true}}),start(4,'tester')],'stopped')
 assert.doesNotMatch(f.main.querySelector('.run-body').textContent,/tests passed/i)
})
