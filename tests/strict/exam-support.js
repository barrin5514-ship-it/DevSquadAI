import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import vm from 'node:vm'
import {createApp} from '../../src/app.js'
import {loadConfig} from '../../src/config/index.js'

export function temp(t){
 const dir=fs.mkdtempSync(fileURLToPath(new URL('./exam-',import.meta.url)))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}))
 return dir
}
// Load page exports or expose private data transformations before DOM setup.
export function page(name,expose){
 let source=fs.readFileSync(new URL('../../src/dashboard/'+name+'.js',import.meta.url),'utf8')
 const window={}
 if(expose)source=source.split(name==='ask'?' const {chatNote':' // ---- The tray')[0]+' window.inspect=()=>({'+expose+'}); })();'
 vm.runInNewContext(source,{window,TextDecoder},{filename:name+'.js'})
 return expose?window.inspect():window
}
export const user=(content,files)=>({role:'user',content,files})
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

