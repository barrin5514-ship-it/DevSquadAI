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
 get parentElement(){return this.parent;} get isConnected(){return !!this.parent;}
 querySelectorAll(selector){return all(this).filter(n=>selector==='[data-event-id]'&&n.dataset.eventId!==undefined);}
 querySelector(selector){return all(this).find(n=>selector==='nav'?n.tagName==='nav':selector[0]==='.'&&n.className?.split(' ').includes(selector.slice(1)))||null;}
}
const all=n=>[n,...n.children.flatMap(all)];

export function screen(f,detail){const storage=new Map()
 const body=new Element('body'),main=new Element('main'),sidebar=new Element('aside'),nav=new Element('nav'),bottom=new Element('div');bottom.className='sidebar-bottom';sidebar.append(nav,bottom);body.append(main,sidebar);const nodes=new Map();
 const document={body,createElement:t=>new Element(t),createTextNode:text=>{const node=new Element("#text");node.text=text;return node;},querySelectorAll:()=>[],getElementById:id=>all(body).find(n=>n.id===id)||nodes.get(id)||null};for(const id of ['refresh','guide-button','close-guide','notice'])nodes.set(id,new Element('div'));
 const calls=[],context=vm.createContext({document,window:{history:{replaceState(){}},location:{hash:''},addEventListener(){},scrollTo(){}},crypto:{randomUUID},localStorage:{getItem(k){return storage.has(k)?storage.get(k):null;},setItem(k,v){storage.set(k,String(v));},removeItem(k){storage.delete(k);}},queueMicrotask(){},setTimeout:()=>0,clearTimeout(){},URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){}},fetch:()=>new Promise(()=>{})});
 vm.runInContext(fs.readFileSync(new URL('../../src/dashboard/dashboard.js',import.meta.url),'utf8'),context);
 const errors=[]
 Object.assign(context,{main,sidebar,detail,errors,project:{id:detail.project_id,name:'Shop',agentChangesAllowed:true},send:async(route,input)=>{
  const r=await f.request(route,input)
  calls.push({route,status:r.status})
  if(!r.ok)throw Error('Request refused '+r.status)
  return r.data
 }})
 vm.runInContext(`state.busy=false;state.studioProject=project.id;state.studioChat=detail.id;
 state.data={studio:{projects:[project],chats:[detail],workers:{}}};state.studioDetail=detail;
 api=send;notify=m=>errors.push(m);draw=()=>{};refresh=async()=>{state.studioDetail=await send('/studio/chats/'+detail.id)};
 loadStudioChat=refresh;`,context)
 vm.runInContext(fs.readFileSync(new URL('../../src/dashboard/conversations.js',import.meta.url),'utf8'),context)
 vm.runInContext('window.workspaceConversation.mount(state,main,sidebar)',context)
 const update=d=>context.window.workspaceConversation.updateActivity(d)
 update(detail)
 const buttons=re=>all(main).filter(n=>n.tagName==='button'&&!n.hidden&&!n.disabled&&re.test(n.textContent))
 async function click(re){
  const b=buttons(re)[0]
  assert.ok(b,'Missing action '+re)
  await b.onclick()
  assert.deepEqual(errors,[])
 }
 return {main,calls,buttons,click,update,text:cls=>main.querySelector('.'+cls)?.textContent||''}
}
