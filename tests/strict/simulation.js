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
   calls.push(p)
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

