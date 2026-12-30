import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createApp} from '../../src/app.js'
import {loadConfig} from '../../src/config/index.js'

// No provider transport. Only worker replies and test results are scripted.
export function simulation(t,fault){
 const dir=fs.mkdtempSync(fileURLToPath(new URL('./sim-',import.meta.url)))
 const calls=[],names=['main','failure','security'].map(name=>({name,passed:true,durationMs:1}))
 const runs=[]
 const workers={
  preflight:async()=>null,
  async call(agent,p){
   calls.push({...p,agent})
   if(p.phase==='builder')return {report:'Built.',methodEvidence:{...(!fault?{requirements:['Show booking page'],acceptanceCriteria:['Page opens'],steps:['Write the page'],blueprint:[{file:'page.txt',step:1,provides:[],purpose:'Booking page'}]}:{}),mainCheck:'main',dataBoundary:'Page only.'},files:[{path:'page.txt',content:'ready'},{path:'smoke.test.mjs',content:'// smoke'}]}
   if(p.phase==='tester')return {report:'Tested.',methodEvidence:{testPlan:'Check page',failureCheck:'failure',securityCheck:'security'},files:[{path:'verification/app.test.mjs',content:'// independent'}]}
   if(p.phase!=='reviewer')throw {code:'connection_error',stopped:true,writeAccessEnded:true}
   const review={...p.reviewBinding,decision:'approved',summary:'Reviewed.',findings:[]}
   if(fault==='reviewsOldVersion')review.artifactHash='0'.repeat(64)
   if(fault==='rejectOnce')Object.assign(review,{decision:'changes_requested',findings:['Missing heading']})
   return {report:'Reviewed.',files:[],review:fault==='reviewMissing'?null:review}
  },
  async tests(root,signal,record,o){
   const bad=!o.builderSmoke&&['failTwo','noTests','skipped'].includes(fault)
   runs.push({smoke:!!o.builderSmoke,fault:bad?fault:null})
   const list=bad&&fault==='noTests'?[]:names,failed=bad&&fault==='failTwo'?2:0
   return {executed:true,passed:!bad,count:list.length,failed,exitCode:bad?1:0,summary:bad?fault:'Passed',
    skipped:bad&&fault==='skipped'?3:0,names:list.map((n,i)=>({...n,passed:i>=failed})),failures:list.slice(0,failed).map(n=>n.name)}
  }
 }
 const r=createApp(loadConfig({DATABASE_PATH:path.join(dir,'data/db.sqlite'),WORKSPACE_DIR:path.join(dir,'projects'),BACKUP_DIR:path.join(dir,'backup')}),
  {fetchImpl:async()=>{throw Error('Offline')},messengerAutoPoll:false,studioOptions:{workers}})
 const s=r.team.studio
 t.after(async()=>{
  await s.close()
  r.team.messenger.close()
  r.team.preview.close()
  r.team.fileActions.close()
  r.db.close()
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
 })
 return {r,s,calls,dir,runs}
}


export const user=(content,files)=>({role:'user',content,...(files===undefined?{}:{files})})
export const model='my-ai-fast'
export async function ask(t,respond){
 const dir=fs.mkdtempSync(fileURLToPath(new URL('./ask-',import.meta.url)))
 const workspace=path.join(dir,'work'),calls=[]
 fs.mkdirSync(workspace)
 fs.writeFileSync(path.join(workspace,'owner.txt'),'unchanged')
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'db.sqlite'),WORKSPACE_DIR:workspace,BACKUP_DIR:path.join(dir,'backup')}),{
  messengerAutoPoll:false,fetchImpl:async(url,options)=>{
   const body=options.body&&JSON.parse(options.body)
   calls.push({url,body,redirect:options.redirect})
   if(url==='http://127.0.0.1:11434/api/tags')return Response.json({models:[{name:model+':latest'}]})
   return respond(body,url)
  }
 })
 const {db,team}=runtime
 const server=runtime.app.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(async()=>{
  server.closeAllConnections()
  await new Promise(resolve=>server.close(resolve))
  await team.studio.close()
  team.messenger.close();team.preview.close();team.fileActions.close();db.close()
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
 })
 const base='http://127.0.0.1:'+server.address().port
 const token=(await (await fetch(base+'/api/console/session')).json()).data.token
 const state=()=>[...['projects','studio_events','studio_skills'].map(table=>db.prepare('SELECT count(*) AS n FROM '+table).get().n),
  fs.readdirSync(workspace,{recursive:true}),fs.readFileSync(path.join(workspace,'owner.txt'),'utf8')]
 const before=state()
 async function send(messages,route='chat',extra={}){
  const response=await fetch(base+'/api/ask/'+route,{method:'POST',headers:{'x-dashboard-token':token,'content-type':'application/x-ask+json'},body:JSON.stringify({model,messages,...extra})})
  const raw=await response.text()
  assert.deepEqual(state(),before)
  return {ok:response.ok,raw,rows:raw.trim().split('\n').map(s=>JSON.parse(s))}
 }
 return {calls,send}
}


import assert from 'node:assert/strict'
import {once} from 'node:events'
import {PlanBuilds} from '../../src/services/plan-build.js'
export const roles={builder:'claude-code',tester:'codex-personal',reviewer:'deepseek'}
export const uid=()=>crypto.randomUUID()
export const body=(name='City shop',plan={about:'Show booking page'})=>({requestId:uid(),roles,name,plan})
export async function settle(s,id){
 await new Promise(setImmediate)
 await s.wait(id)
 return s.detail(id)
}
export async function build(f,input=body()){
 const {chatId:id,projectId:p}=await new PlanBuilds(f.r.team).start(input)
 const d=await settle(f.s,id)
 assert.equal(d.status,'awaiting_owner',d.state.alert||d.status)
 const root=f.s.root(p).root
 assert.equal(fs.readFileSync(path.join(root,'page.txt'),'utf8'),'ready')
 assert.deepEqual(f.s.db.prepare("SELECT next_content FROM studio_revisions WHERE chat_id=? AND relative_path='page.txt'").all(id).map(x=>x.next_content),['ready'])
 return {id,p,root,d}
}

export async function local(t){
 const f=simulation(t),server=f.r.app.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>new Promise(ok=>{server.close(ok);server.closeAllConnections()}))
 const origin='http://127.0.0.1:'+server.address().port,base=origin+'/api/console'
 const {data:{token}}=await (await fetch(base+'/session')).json()
 async function request(route,input,headers={}){
  const r=await fetch(base+route,{method:input===undefined?'GET':'POST',headers:{'content-type':'application/json','x-dashboard-token':token,...headers},body:input===undefined?undefined:JSON.stringify(input)})
  const raw=await r.text()
  assert.ok(!raw.includes(token),'session token disclosed')
  return {ok:r.ok,status:r.status,raw,headers:r.headers,data:JSON.parse(raw).data}
 }
 return {...f,request,origin}
}
