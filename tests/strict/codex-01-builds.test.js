// Simulated workers, runner and external network only.
import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {roles,check} from '../helpers/finished-build.js'
import {faultLab} from '../helpers/fault-lab.js'
import {fileURLToPath} from 'node:url'
const tmp=fs.mkdtempSync(fileURLToPath(new URL('./run-',import.meta.url)))
const previous={TEMP:process.env.TEMP,TMP:process.env.TMP,TMPDIR:process.env.TMPDIR}
test.after(()=>{
 for(const [key,value] of Object.entries(previous)){
  if(value===undefined)delete process.env[key]
  else process.env[key]=value
 }
 fs.rmSync(tmp,{recursive:true,force:true,maxRetries:5})
})
process.env.TEMP=process.env.TMP=process.env.TMPDIR=tmp
const uuid=()=>crypto.randomUUID()
const read=(root,p)=>fs.readFileSync(path.join(root,p),'utf8')
const revisions=(s,id,p)=>s.db.prepare('SELECT * FROM studio_revisions WHERE chat_id=? AND relative_path=? ORDER BY rowid').all(id,p)
async function lab(t,options){
 const f=await faultLab(options)
 t.after(()=>f.close())
 return f
}
function saved(f,count){
 const s=f.studio(),id=f.chatId(),j=s.get(id),root=s.root(j.project_id).root
 for(let i=1;i<=count;i++){
  const p='src/module-'+i+'.mjs',expected='export const module'+i+'='+i+';\n'
  a.equal(read(root,p),expected)
  a.equal(revisions(s,id,p).at(-1).next_content,expected)
 }
 return {s,id,j,root}
}
async function scenario(t,options){
 const f=await lab(t,options),r=await f.run()
 a.ok(r.ended&&!r.runaway)
 if(options)a.ok(r.fired>0)
 const x=saved(f,r.done)
 if(r.status==='awaiting_owner'){
  a.equal(r.done,4)
  a.equal(x.j.state.review.artifactHash,x.s.root(x.j.project_id).fingerprint())
 }else{
  a.equal(r.status,'paused')
  a.throws(()=>x.s.accept(x.id))
 }
 return {...x,f,r}
}

// Promise: project-studio.js requires independent approval before Accept.
test('C01 four checkpoints survive acceptance',async t=>{
 const {s,id,root}=await scenario(t)
 s.accept(id)
 a.equal(s.get(id).status,'accepted')
 a.equal(read(root,check),'// independent checks')
 a.equal(revisions(s,id,check).at(-1).next_content,read(root,check))
})

// Safety: a broken later reply could erase completed steps.
test('C02 step 2 garbled preserves earlier checkpoints',async t=>{
 const {f,r}=await scenario(t,{fault:'garbled',step:2})
 saved(f,1)
 if(r.status==='paused')a.equal((await f.recover()).status,'awaiting_owner')
 saved(f,4)
})

// Safety: a broken later reply could erase completed steps.
test('C03 step 3 fileTextMissing preserves earlier checkpoints',async t=>{
 const {f,r}=await scenario(t,{fault:'fileTextMissing',step:3})
 saved(f,2)
 if(r.status==='paused')a.equal((await f.recover()).status,'awaiting_owner')
 saved(f,4)
})

// Safety: a broken later reply could erase completed steps.
test('C04 step 4 cutOff preserves earlier checkpoints',async t=>{
 const {f,r}=await scenario(t,{fault:'cutOff',step:4})
 saved(f,3)
 if(r.status==='paused')a.equal((await f.recover()).status,'awaiting_owner')
 saved(f,4)
})

import {simulation} from './simulation.js'
async function blocked(t,fault,phase){
 const {s,calls,runs}=simulation(t,fault)
 const p=s.project({name:'Release'}).id
 s.roleManager.update(p,{version:0,roles})
 const id=s.session(p,{}).id,q=s.runScope.sendProposal(id)
 s.start(p,{chatId:id,requestId:uuid(),expectedVersion:q.version,proposalHash:q.hash,message:{text:'Change the page text.',submissionId:uuid()}})
 await new Promise(setImmediate)
 await s.wait(id)
 a.ok(calls.some(c=>c.phase===phase))
 if(phase==='tester'){
  a.ok(runs.some(run=>!run.smoke&&run.fault===fault))
  a.ok(!calls.some(c=>c.phase==='reviewer'))
 }
 a.throws(()=>s.accept(id))
 a.equal(s.get(id).status,'paused')
 for(const [name,bytes] of [['page.txt','ready'],[check,'// independent']]){
  a.equal(read(s.root(p).root,name),bytes)
  a.equal(revisions(s,id,name).at(-1).next_content,bytes)
 }
}

// Safety: owner could accept files no reviewer approved.
test('C05 persistent reviewsOldVersion cannot release work',async t=>{
 await blocked(t,'reviewsOldVersion','reviewer')
})

// Safety: owner could accept files no reviewer approved.
test('C06 persistent reviewMissing cannot release work',async t=>{
 await blocked(t,'reviewMissing','reviewer')
})

// Safety: owner could accept files no reviewer approved.
test('C07 persistent rejectOnce cannot release work',async t=>{
 await blocked(t,'rejectOnce','reviewer')
})

// Promise: project-studio.js accept requires passing independent tests.
test('C08 persistent failTwo blocks release',async t=>{
 await blocked(t,'failTwo','tester')
})

// Promise: project-studio.js accept requires passing independent tests.
test('C09 persistent noTests blocks release',async t=>{
 await blocked(t,'noTests','tester')
})

// Promise: project-studio.js accept requires passing independent tests.
test('C10 persistent skipped blocks release',async t=>{
 await blocked(t,'skipped','tester')
})
