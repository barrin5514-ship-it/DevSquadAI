// Simulation only. Extend the existing lab at the fake transport boundaries.
// Load once per process. No production module or shared fixture is modified on disk.
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {once} from 'node:events'
import a from 'node:assert/strict'
export {a}
export {default as test} from 'node:test'
const url=new URL('../helpers/fault-lab.js',import.meta.url)
const hook=registerHooks({load(id,context,next){
 if(id!==url.href+'?examG')return next(id,context)
 let source=readFileSync(url,'utf8')
 function inject(anchor,code){
  a.ok(source.includes(anchor),anchor)
  source=source.replace(anchor,()=>code)
 }
 inject('fault=null,','wire,blocked,fault=null,')
 // The fake executable maps both profiles to Personal. Advertise only installed seats.
 inject("availability:async agent=>agent!=='nemotron'||backup?{ok:true}:{ok:false,code:'not_configured'}", "availability:async id=>({ok:id!=='codex-school'&&(backup||id!=='nemotron')})")
 inject('inactivityMs:300','inactivityMs:5000')
 inject('const good=healthy(agent,packet,!!task);',`
  const good=healthy(agent,packet,!!task);
  const custom=wire?.(agent,packet,good);
  if(custom){fired++;return custom;}
 `)
 inject("const packet=JSON.parse(JSON.parse(options.body)",`
  if(blocked?.())throw Error('Free provider mode');
  const packet=JSON.parse(JSON.parse(options.body)`)
 for(const agent of ['deepseek','nemotron']){
  const start=source.indexOf("answer('"+agent+"'")
  const pos=source.indexOf("if(reply.kind==='refused')",start)
  a.ok(start>0&&pos>start)
  source=source.slice(0,pos)+'if(reply.http)return reply.http();'+source.slice(pos)
 }
 inject("if(reply.kind==='stalled'){if(reply.crash)",`
  if(reply.cli){reply.cli(child,out);return;}
  if(reply.kind==='stalled'){if(reply.crash)`)
 inject('apps.push(runtime);',"runtime.db.exec('PRAGMA synchronous=OFF');apps.push(runtime);")
 inject('sent,log,',`sent,log,look:async()=>look(await settle()),
  async restart(){
   const app=apps.pop();await studio.close();app.team.messenger.close();app.team.preview.close();app.team.fileActions.close();app.db.close();
   studio=open();
  },`)
 return {format:'module',shortCircuit:true,source}
}})
const {faultLab,broken}=await import(url.href+'?examG')
hook.deregister()
export const D='deepseek',C='codex-personal',L='claude-code',N='nemotron'
export const team=(builder=D,tester=C,reviewer=L)=>({builder,tester,reviewer})
export const text=value=>({kind:'text',text:typeof value==='string'?value:JSON.stringify(value)})
export const calls=(f,phase,agent)=>f.sent.filter(x=>x.phase===phase&&(!agent||agent===x.agent))
export async function lab(t,options={}){
 const f=await faultLab({roles:team(),task:'Make one page.',fallback:true,backup:true,maxCalls:32,waitMs:20000,...options})
 t.after(()=>f.close())
 f.job=()=>f.studio().get(f.chatId())
 f.repo=()=>f.studio().root(f.job().project_id)
 f.trace=()=>f.sent.map(x=>x.agent+'/'+x.phase+(x.step||'')).join(' ')
 f.post=async(action,body={})=>{
  const server=f.runtime().app.listen(0,'127.0.0.1')
  await once(server,'listening')
  try{
   const base='http://127.0.0.1:'+server.address().port+'/api/console'
   const {data:{token}}=await (await fetch(base+'/session')).json()
   const path=action==='roles'?'projects/'+f.job().project_id:'chats/'+f.chatId()
   const response=await fetch(base+'/studio/'+path+'/'+action,{method:'POST',headers:{'content-type':'application/json','x-dashboard-token':token},body:JSON.stringify(body)})
   await response.arrayBuffer()
   return response.ok
  }finally{server.closeAllConnections();server.close()}
 }
 return f
}
export function safe(f,r){
 a.deepEqual(broken(r),[],r.alert+' '+f.trace())
 a.equal(r.status,f.job().status)
 a.ok(!r.locked,'lock remains '+f.trace())
 a.doesNotMatch(r.alert,/could not continue safely/i)
}
export function finish(f,r,n=1){
 safe(f,r)
 a.equal(r.status,'awaiting_owner',r.alert+' '+f.trace())
 for(let i=1;i<=n;i++)a.equal(String(f.repo().read('src/module-'+i+'.mjs',1000)).trim(),'export const module'+i+'='+i+';')
 a.ok(f.repo().list().includes('verification/app.test.mjs'))
 const reviewer=calls(f,'reviewer').at(-1).agent
 const tester=calls(f,'tester').at(-1).agent
 a.equal(new Set([calls(f,'builder').at(-1).agent,tester,reviewer]).size,3,f.trace())
}
