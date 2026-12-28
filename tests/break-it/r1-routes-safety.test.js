// SIMULATED. Run from the disposable repository root.
import test from 'node:test'
import assert from 'node:assert/strict'
import {faultLab} from '../helpers/fault-lab.js'
import path from 'node:path'
import fs from 'node:fs'
process.env.TMPDIR=process.env.TEMP=process.env.TMP=process.cwd()
import {once} from 'node:events'
let routes,request,projectId,studio,f,server
test.after(async()=>{
 if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})
 await f?.close()
})
test.before(async()=>{
 f=await faultLab()
 const {app}=f.runtime()
 studio=f.studio()
 projectId=studio.project({name:'Route checks'}).id
 const router=app.router.stack.find(x=>x.handle.stack?.some(y=>y.route?.path==='/session')).handle
 routes=router.stack.flatMap(x=>x.route?Object.keys(x.route.methods).map(method=>({
  method:method.toUpperCase(),url:x.route.path.replace(/:\w+/g,'missing-r1')
 })):[])
 server=app.listen(0,'127.0.0.1')
 await once(server,'listening')

 const base='http://127.0.0.1:'+server.address().port+'/api/console'
 const {data}=await (await fetch(base+'/session')).json()
 request=async(url,method='GET',body,auth=true,headers={})=>{
  const r=await fetch(base+url,{redirect:'manual',method,body,headers:{
   'content-type':'application/json',...(auth?{'x-dashboard-token':data.token}:{}),...headers}})
  const text=await r.text()
  return {status:r.status,text,privateValue:text.includes(data.token)||text.includes('simulated-not-a-key')}
 }
})
async function matrix(t,filter,run,valid){
 const selected=routes.filter(filter),bad=[]
 assert.ok(selected.length)
 for(const route of selected){
  const r=await run(route)
  if(!valid(r,route))bad.push(route.method+' '+route.url+' '+r.status)
 }
 t.diagnostic(selected.length+' routes')
 assert.deepEqual(bad,[])
}
test('all writes reject malformed JSON without echoing the fixture secret',t=>
 matrix(t,r=>r.method!=='GET',r=>request(r.url,r.method,'{"simulated-not-a-key":'),r=>r.status===400&&!r.privateValue))
test('all writes refuse missing session token on an empty object',t=>
 matrix(t,r=>r.method!=='GET',r=>request(r.url,r.method,'{}',false),
 (r,x)=>x.url==='/studio/zapier/callback'?r.status===410:r.status===403))
test('all reads reject an unrelated browser origin without returning private values',t=>
 matrix(t,r=>r.method==='GET',r=>request(r.url,'GET',undefined,false,{origin:'https://example.org'}),
 r=>r.status===403&&!r.privateValue))
test('unknown project and chat IDs on read routes get client errors',t=>
 matrix(t,r=>r.method==='GET'&&/^\/studio\/(projects|chats)\/missing-r1/.test(r.url),
 r=>request(r.url),r=>r.status>=400&&r.status<500))
test('missing file selection tells the owner what to select',async()=>{
 const r=await request('/studio/projects/'+projectId+'/file')
 assert.ok(r.status>=400&&r.status<500)
 assert.match(JSON.parse(r.text).error.message,/choose|select a file|missing|provide|specify|required/i)
})
test('invalid folder type gets a client error before folder inspection',async()=>{
 const r=await request('/studio/project-connections/inspect','POST',JSON.stringify({kind:'folder',folder:[],name:'Invalid'}))
 assert.equal(r.status,400)
})
test('an unknown chat cannot accept an owner decision',async()=>{
 const r=await request('/studio/chats/missing-r1/accept','POST','{}')
 assert.equal(r.status,404)
})
test('an empty Retry body explains what is missing',async()=>{
 const id=studio.create(projectId,'',true).id
 const r=await request('/studio/chats/'+id+'/retry','POST','{}')
 assert.equal(r.status,400)
 assert.match(JSON.parse(r.text).error.message,/retry|try again|refresh/i)
})
test('studio list with a configured simulated worker omits both private values',async()=>{
 const r=await request('/studio')
 assert.deepEqual([r.status,r.privateValue],[200,false])
})
test('wrong project ID cannot return a successful preview status',async()=>{
 const r=await request('/studio/projects/missing-r1/preview')
 assert.equal(r.status,404)
})
