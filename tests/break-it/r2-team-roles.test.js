// SIMULATED. Disposable copy only.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {faultLab} from '../helpers/fault-lab.js'
process.env.TEMP=process.env.TMP=process.env.TMPDIR=process.cwd()
async function fixture(t,options={}){
 const lab=await faultLab({task:'Build a simple welcome page',...options})
 t.after(()=>lab.close())
 const s=lab.studio(),p=s.project({name:'Workshop'}).id,id=s.create(p,'',true).id
 return {lab,s,p,id,root:s.root(p).root}
}
import {assertIndependentPhase} from '../../src/services/studio-independence.js'
const roles={builder:'codex-school',tester:'deepseek',reviewer:'claude-code'}
function update(s,p,id,body){
 return s.roleManager.update(p,{version:s.roleManager.get(p).version,chatId:id,chatVersion:s.get(id).version,...body})
}
test('saving both Codex logins as Builder and Reviewer is refused up front',async t=>{
 const {s,p,id}=await fixture(t)
 assert.throws(()=>update(s,p,id,{roles:{...roles,reviewer:'codex-personal'}}),/independent|family|review/i)
})
test('switching Reviewer cannot bypass authorship through another login',async t=>{
 const {s,id,p}=await fixture(t)
 s.change(id,'paused',{authors:['codex-personal']},'fixture')
 assert.throws(()=>update(s,p,id,{roles:{builder:'claude-code',tester:'deepseek',reviewer:'codex-school'}}),/review|author|family/i)
})
test('Tester cannot test a former Builder after a mid-task swap',async t=>{
 const {s,id}=await fixture(t)
 s.event(id,'build_saved',{},'codex-personal')
 assert.throws(()=>assertIndependentPhase(s,s.get(id),'tester','codex-school'),/family/)
})
test('two rotations while stopping use the pending team',async t=>{
 const {s,p,id}=await fixture(t),original=s.get(id).state.roles
 s.change(id,'stopping',{},'fixture')
 update(s,p,id,{rotate:true})
 update(s,p,id,{rotate:true})
 assert.deepEqual(s.get(id).state.pendingRoles,{builder:original.tester,tester:original.reviewer,reviewer:original.builder})
})
test('reordering cards preserves the pending Reviewer',async t=>{
 const {s,p,id}=await fixture(t)
 s.change(id,'running',{},'fixture')
 update(s,p,id,{roles})
 update(s,p,id,{order:['tester','reviewer','builder']})
 assert.deepEqual(s.get(id).state.pendingRoles,roles)
})
test('nested card labels cannot replace role names in saved settings',async t=>{
 const {s,p,id}=await fixture(t)
 assert.throws(()=>update(s,p,id,{order:[['builder'],'reviewer','tester']}),{status:400})
})
test('signed-out Builder with unsettled writes cannot automatically hand off',async t=>{
 const {s,id}=await fixture(t)
 s.change(id,'running',{roles},'fixture')
 assert.equal(await s.failover.tryNext(s.get(id),roles.builder,'builder',{code:'auth_expired',stopped:false}),false)
})
test('disabled fallback survives a login expiry during a build',async t=>{
 const {s,id}=await fixture(t)
 s.failover.configure(id,{approvedBy:'owner',version:s.get(id).version,enabled:false,allowedWorkers:['claude-code']})
 s.change(id,'running',{roles},'fixture')
 assert.equal(await s.failover.tryNext(s.get(id),roles.builder,'builder',{code:'auth_expired',stopped:true}),false)
})
test('malformed expiration fails closed on resumed team work',async t=>{
 const {s,id}=await fixture(t)
 s.change(id,'paused',{runApproval:{mode:'team-send',expiresAt:'invalid'}},'fixture')
 assert.throws(()=>s.runScope.check(s.get(id),'resume'),/expired/)
})
test('a configured simulated API key alone is not a verified sign-in',async t=>{
 const {s,id}=await fixture(t)
 s.workers.availability=async()=>({ok:false})
 const row=(await s.failover.statusWithWorkers(id)).workers.find(w=>w.id==='deepseek')
 assert.ok(row)
 assert.notEqual(row.authentication,'signed in')
})

