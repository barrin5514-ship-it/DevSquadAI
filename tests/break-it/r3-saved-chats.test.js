// Round 3: saved chats that are damaged, or open in two tabs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const KEY='devsquad.ask.chats.v1',read=name=>fs.readFileSync(new URL('../../src/dashboard/'+name,import.meta.url),'utf8');
class El{constructor(tag='div'){this.tag=tag;this.kids=[];this.attrs={};this.style={};this.dataset={};this.classList={add(){},remove(){},toggle(){}};this.own='';this.value='';this.elements=[];}
 append(...x){this.kids.push(...x.map(k=>k instanceof El?k:Object.assign(new El('#text'),{own:String(k)})));}replaceChildren(...x){this.kids=[];this.append(...x);}
 set textContent(v){this.own=String(v);this.kids=[];}get textContent(){return this.own+this.kids.map(k=>k.textContent).join(' ');}
 setAttribute(k,v){this.attrs[k]=v;}addEventListener(){}focus(){}remove(){}before(){}after(){}click(){}scrollIntoView(){}removeAttribute(){}querySelectorAll(){return [];}querySelector(){return null;}get options(){return this.kids;}get parentElement(){return this.up||=new El();}get isConnected(){return true;}}
// The real page script in one tab. Both tabs share the saved chats, as in a browser.
async function tab(storage,session=new Map()){
 const nodes=new Map(),store=map=>({getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)}),heard={};
 const document={getElementById:id=>{if(!nodes.has(id))nodes.set(id,new El());return nodes.get(id);},createElement:t=>new El(t),createTextNode:v=>Object.assign(new El('#text'),{own:v}),addEventListener(){},querySelectorAll:()=>[],querySelector:()=>new El(),body:new El(),visibilityState:'visible'};
 const idle=new Proxy({},{get:(_,k)=>k==='active'||k==='character'||k==='ready'?()=>k==='ready':k==='count'?()=>0:()=>undefined});
 const window={devSquadPlan:idle,devSquadFiles:idle,devSquadEditor:idle,devSquadVoice:idle,devSquadMic:{button:()=>new El(),join:(a,b)=>a+b},addEventListener:(k,fn)=>{heard[k]=fn;},location:{search:'',hash:''}};
 const context=vm.createContext({document,window,localStorage:store(storage),sessionStorage:store(session),location:window.location,navigator:{},crypto,Intl,Date,URL,AbortController,TextDecoder,Option:class extends El{},setTimeout,clearTimeout,requestAnimationFrame:()=>0,confirm:()=>true,console,
  addEventListener:(k,fn)=>{heard[k]=fn;},fetch:async url=>({ok:true,status:200,json:async()=>String(url).includes('session')?{data:{token:'t'}}:{data:{running:true,models:[],characters:[]}}})});
 vm.runInContext(read('ask-chats.js'),context);let problem=null;try{vm.runInContext(read('ask.js'),context);await new Promise(r=>setTimeout(r,20));}catch(error){problem=error;}
 return {problem,heard,$:id=>document.getElementById(id),list:()=>document.getElementById('chats').kids};
}
const said=(...t)=>t.flatMap(x=>[{role:'user',content:x},{role:'assistant',content:'Okay.'}]),good={id:'good',title:'Good chat',messages:said('Good chat','More')};

test('one damaged saved chat does not take the whole Ask page down',async()=>{
 for(const bad of [{id:'x',title:'No messages'},null,5,'text',{id:'y'},{id:'z',title:'T',messages:'oops'},{id:'w',title:'T',messages:[null,{role:'user'}]}]){
  const page=await tab(new Map([[KEY,JSON.stringify([bad,good])]]));
  assert.equal(page.problem,null,JSON.stringify(bad)+': '+page.problem?.message);assert.ok(page.list().some(row=>/Good chat/.test(row.textContent)),JSON.stringify(bad));
 }
});
test('broken storage still opens an empty page',async()=>{
 for(const raw of ['{','null','"x"','{}']){const page=await tab(new Map([[KEY,raw]]));assert.equal(page.problem,null,raw);}
});
test('a chat open in two tabs shows what the other tab added, so saving cannot erase it',async()=>{
 const storage=new Map([[KEY,JSON.stringify([good])]]),page=await tab(storage,new Map([['devsquad.ask.open.v1','good']]));assert.equal(page.problem,null,page.problem?.stack);
 assert.match(page.$('messages').textContent,/More/);
 storage.set(KEY,JSON.stringify([{...good,messages:[...good.messages,...said('Added in the other tab')]}]));
 assert.equal(typeof page.heard.storage,'function','the page never hears about changes from another tab');page.heard.storage({key:KEY});
 assert.match(page.$('messages').textContent,/Added in the other tab/);
});
