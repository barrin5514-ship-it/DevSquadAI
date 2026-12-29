// Simulated workers, runner and external network only.
import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {roles} from '../helpers/finished-build.js'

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

import {simulation} from './simulation.js'
import {PlanBuilds} from '../../src/services/plan-build.js'
function setup(t){
 const f=simulation(t),b=new PlanBuilds(f.r.team)
 const plan={about:'A booking page.',users:'Cyclists',must:['Repair fee £25'],checks:['Reject full days'],answers:[{question:'Colour?',answer:'Amber'},{question:'Font?'}]}
 const body={requestId:uuid(),name:'Bike bookings',roles,plan}
 return {...f,b,body,send:(extra={})=>b.start({...body,...extra})}
}
async function built(t){
 const f=setup(t),{projectId:p,chatId:id}=await f.send()
 await new Promise(setImmediate)
 await f.s.wait(id)
 const root=f.s.root(p).root
 a.equal(f.s.get(id).project_id,p)
 a.equal(read(root,'page.txt'),'ready')
 a.equal(revisions(f.s,id,'page.txt').at(-1).next_content,'ready')
 return {...f,p,id,root}
}

// Promise: plan-build.js sends the entire confirmed plan.
test('C31 confirmed answers and undecided choices reach Builder',async t=>{
 const {s,id,calls}=await built(t)
 for(const value of ['Cyclists','Repair fee £25','Reject full days','Colour? Amber','Font?']){
  a.ok(calls[0].goal.includes(value))
  a.ok(JSON.stringify(s.detail(id)).includes(value))
 }
 a.deepEqual(s.get(id).state.roles,roles)
})

// Promise: plan-build.js joins a second press.
test('C32 simultaneous Build presses join one project',async t=>{
 const {s,send}=setup(t)
 const [x,y]=await Promise.all([send(),send()])
 a.deepEqual(x,y)
 await new Promise(setImmediate)
 await s.wait(x.chatId)
 a.deepEqual(s.list().projects.map(p=>p.id),[x.projectId])
 a.equal(revisions(s,x.chatId,'page.txt').length,1)
 a.equal(read(s.root(x.projectId).root,'page.txt'),'ready')
})

// Safety: Build replay could overwrite unreviewed files.
test('C33 lost answer replay after later owner edit',async t=>{
 const {s,p,id,root,send,calls}=await built(t)
 fs.writeFileSync(path.join(root,'page.txt'),'owner')
 const count=calls.length
 a.deepEqual(await send(),{projectId:p,chatId:id})
 a.equal(s.list().projects.length,1)
 a.equal(calls.length,count)
 a.equal(read(root,'page.txt'),'owner')
})

// Safety: failed validation could leave a project or consume the request ID.
test('C34 UTF-8 overflow leaves no orphan and corrected press works',async t=>{
 const {send,dir,s}=setup(t),tree=()=>fs.readdirSync(path.join(dir,'projects'),{recursive:true})
 const before=tree()
 await a.rejects(async()=>send({plan:{about:'🚲'.repeat(5100)}}),e=>e.status>=400&&e.status<500)
 a.deepEqual(tree(),before)
 a.equal(s.list().projects.length,0)
 a.equal(s.db.prepare('SELECT count(*) n FROM plan_builds').get().n,0)
 const x=await send()
 await new Promise(setImmediate)
 await s.wait(x.chatId)
 a.equal(read(s.root(x.projectId).root,'page.txt'),'ready')
 a.equal(s.list().projects.length,1)
})

// Safety: failed validation could leave a project or consume the request ID.
test('C35 malformed checks leaves no orphan and corrected press works',async t=>{
 const {send,dir,s}=setup(t),tree=()=>fs.readdirSync(path.join(dir,'projects'),{recursive:true})
 const before=tree()
 await a.rejects(async()=>send({plan:{about:'Calendar',checks:'must run'}}),e=>e.status>=400&&e.status<500)
 a.deepEqual(tree(),before)
 a.equal(s.list().projects.length,0)
 a.equal(s.db.prepare('SELECT count(*) n FROM plan_builds').get().n,0)
 const x=await send()
 await new Promise(setImmediate)
 await s.wait(x.chatId)
 a.equal(read(s.root(x.projectId).root,'page.txt'),'ready')
 a.equal(s.list().projects.length,1)
})

// Safety: failed validation could leave a project or consume the request ID.
test('C36 self-review assignment leaves no orphan and corrected press works',async t=>{
 const {send,dir,s}=setup(t),tree=()=>fs.readdirSync(path.join(dir,'projects'),{recursive:true})
 const before=tree()
 await a.rejects(async()=>send({roles:{...roles,reviewer:roles.builder}}),e=>e.status>=400&&e.status<500)
 a.deepEqual(tree(),before)
 a.equal(s.list().projects.length,0)
 a.equal(s.db.prepare('SELECT count(*) n FROM plan_builds').get().n,0)
 const x=await send()
 await new Promise(setImmediate)
 await s.wait(x.chatId)
 a.equal(read(s.root(x.projectId).root,'page.txt'),'ready')
 a.equal(s.list().projects.length,1)
})

// Promise: studio-retry-delete.test.js preserves history and workspace.
test('C37 confirmed deletion hides project and preserves edits',async t=>{
 const {s,p,id,root}=await built(t)
 fs.writeFileSync(path.join(root,'page.txt'),'owner')
 s.deleteProject(p,{approvedBy:'owner',confirm:true})
 a.ok(!s.list().projects.some(x=>x.id===p))
 a.equal(revisions(s,id,'page.txt').at(-1).next_content,'ready')
 a.equal(read(root,'page.txt'),'owner')
 a.throws(()=>s.session(p,{}))
})

// Safety: a cancelled delete could hide the project.
test('C38 unconfirmed deletion leaves project usable',async t=>{
 const {s,p,id,root}=await built(t)
 a.throws(()=>s.deleteProject(p,{approvedBy:'owner',confirm:false}))
 a.ok(s.list().projects.some(x=>x.id===p))
 a.equal(s.get(id).project_id,p)
 a.equal(read(root,'page.txt'),'ready')
})

// Safety: older tab could silently change assignments.
test('C39 stale order cannot replace saved settings',async t=>{
 const {s,p,root}=await built(t),m=s.roleManager,v=m.get(p).version
 const order=['tester','reviewer','builder']
 m.update(p,{version:v,order})
 a.throws(()=>m.update(p,{version:v,rotate:true}))
 a.deepEqual(m.get(p).order,order)
 a.deepEqual(m.get(p).roles,roles)
 a.equal(read(root,'page.txt'),'ready')
})

// Safety: a new team could alter another project.
test('C40 separate projects isolate role changes and files',async t=>{
 const {s,p,id,root}=await built(t),other=s.project({name:'Second shop'}).id
 const m=s.roleManager
 m.update(other,{version:m.get(other).version,rotate:true})
 a.deepEqual(m.get(p).roles,roles)
 a.deepEqual(s.get(id).state.roles,roles)
 a.equal(read(root,'page.txt'),'ready')
 a.ok(!fs.existsSync(path.join(s.root(other).root,'page.txt')))
})
