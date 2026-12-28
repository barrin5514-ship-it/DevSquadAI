// SIMULATED search and Ollama. Only the ephemeral local HTTP listener is real.
import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import {once} from 'node:events'
import {askRoutes} from '../../src/services/ask-chat.js'
import {errorHandler} from '../../src/middleware/errors.js'
const mcp=results=>Response.json({result:{content:[{type:'text',text:JSON.stringify({results})}]}})
const page=url=>({url,title:'Fixture',excerpts:['Facts']})
async function setup(t,{search=()=>mcp([]),installed=true}={}){
 const app=express(),calls=[]
 async function fake(url,opts){
  if(url.endsWith('/api/tags'))return Response.json({models:installed?[{name:'my-ai:latest'}]:[]})
  const body=JSON.parse(opts.body)
  if(url.endsWith('/api/chat')){
   const question=body.messages.at(-1).content
   calls.push(question)
   return Response.json({done:true,message:{content:question}})
  }
  if(url.includes('exa.ai'))return new Response(null,{status:503})
  return search(body.params,opts.signal)
 }
 app.use(express.json(),askRoutes(fake),errorHandler)
 const server=app.listen(0,'127.0.0.1');await once(server,'listening')
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
 async function ask(content,web=false,signal){
  const res=await fetch('http://127.0.0.1:'+server.address().port+'/chat',{method:'POST',signal,
   headers:{'content-type':'application/json'},body:JSON.stringify({model:'my-ai',web,messages:[{role:'user',content}]})})
  const parts=(await res.text()).trim().split('\n').map(x=>JSON.parse(x))
  return {status:res.status,parts,results:parts.find(x=>x.web)?.web}
 }
 return {ask,calls}
}
test('invisible empty question never starts a search',async t=>{
 let searches=0
 const {ask}=await setup(t,{search:()=>{searches++;return mcp([])}})
 const r=await ask('\u200b',true)
 assert.deepEqual({status:r.status,searches},{status:400,searches:0})
})
test('overlong question tells the owner the actual limit',async t=>{
 const {ask}=await setup(t)
 const r=await ask('x'.repeat(100001))
 assert.equal(r.status,400);assert.match(r.parts[0].error.message,/100,?000/)
})
test('mixed scripts and line breaks reach the local model unchanged',async t=>{
 const {ask,calls}=await setup(t),q='日本語\n🌳 ¿Qué es <tree>?'
 await ask(q);assert.deepEqual(calls,[q])
})
test('unreadable backup after primary outage ends with search error and no guess',async t=>{
 const {ask,calls}=await setup(t,{search:()=>new Response('broken')})
 const r=await ask('news',true)
 assert.match(r.parts.at(-1).error,/web search/i);assert.equal(calls.length,0)
})
for(const [kind,bad] of [['sources','https://docs.internal./a'],['images','https://files.localhost./pic.png'],['videos','https://youtube.com.example.org/watch?v=abcdefghijk']]){
 test(kind+' exclude misleading addresses while keeping a valid result',async t=>{
  const {ask}=await setup(t,{search:p=>{
   if(p.name==='image_search')return mcp([bad,'https://cdn.example.org/a.png'].map(image_url=>({image_url,source_page_url:'https://example.org'})))
   if(p.arguments.search_queries[0].startsWith('site:'))return mcp([bad,'https://youtu.be/ZYXWVUTSRQP'].map(page))
   return mcp([...(kind==='sources'?[page(bad)]:[]),page('https://example.org')])
  }})
  const {results}=await ask('find '+kind+' about cats',true)
  const rows=results[kind]
  assert.deepEqual(rows.map(x=>x.id||x.image||x.url),[{sources:'https://example.org/',images:'https://cdn.example.org/a.png',videos:'ZYXWVUTSRQP'}[kind]])
 })
}
test('missing local model prevents even the first web request',async t=>{
 let searches=0
 const {ask}=await setup(t,{installed:false,search:()=>{searches++;return mcp([])}})
 const r=await ask('latest news',true)
 assert.deepEqual([r.status,searches,r.parts.length],[409,0,1])
})
test('cancel during backup search aborts search before model starts',async t=>{
 const stop=new AbortController(),started=Promise.withResolvers(),ended=Promise.withResolvers()
 const {ask,calls}=await setup(t,{search:(_,signal)=>new Promise((_,reject)=>{
  started.resolve();signal.addEventListener('abort',()=>{ended.resolve();reject(signal.reason)})
 })})
 const pending=ask('news',true,stop.signal).catch(e=>e.name)
 const timer=setTimeout(()=>{started.reject(Error('no search'));ended.resolve(false)},3000)
 t.after(()=>clearTimeout(timer))
 await started.promise;stop.abort()
 assert.equal(await pending,'AbortError');assert.notEqual(await ended.promise,false);assert.equal(calls.length,0)
})
test('overlapping questions keep separate streamed answers',async t=>{
 const {ask}=await setup(t)
 const r=await Promise.all(['red','blue'].map(q=>ask(q)))
 assert.deepEqual(r.map(x=>x.parts[0].text),['red','blue'])
})
