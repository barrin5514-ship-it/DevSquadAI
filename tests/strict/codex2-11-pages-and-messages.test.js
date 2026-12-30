import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {screen} from './page-b.js'
import {local,body,build,settle,roles,uid} from './lab-b.js'
import {PlanBuilds} from '../../src/services/plan-build.js'
const team=Object.values(roles)
const agents=f=>f.calls.map(c=>c.agent)
async function view(f,id){
 const r=await f.request('/studio/chats/'+id)
 a.ok(r.ok)
 return screen(f,r.data)
}
async function interrupted(t,phase,reply){
 const f=await local(t),call=f.s.workers.call
 let once=true
 f.s.workers.call=async(agent,p,...rest)=>{
  const good=await call(agent,p,...rest)
  if(p.phase===phase&&once){
   once=false
   if(reply)return reply
   throw {code:'connection_error',stopped:true,writeAccessEnded:true}
  }
  return good
 }
 const {chatId:id,projectId:p}=await new PlanBuilds(f.r.team).start(body())
 const d=await settle(f.s,id)
 a.equal(d.status,'paused')
 return {f,id,root:f.s.root(p).root,page:await view(f,id)}
}
async function finish(f,id,root,expected){
 const d=await settle(f.s,id)
 a.equal(d.status,'awaiting_owner',d.state.alert)
 a.deepEqual(agents(f),expected)
 const page=await view(f,id)
 a.equal(page.buttons(/keep it/i).length,1)
 await page.click(/keep it/i)
 a.equal(f.s.get(id).status,'accepted')
 a.equal(fs.readFileSync(path.join(root,'page.txt'),'utf8'),'ready')
}
// Promise: conversations.js offers Keep after independent approval and records a single decision.
test('E101 Keep on a real completed card posts once and preserves the reviewed bytes',async t=>{
 const f=await local(t),{id,root}=await build(f)
 await finish(f,id,root,team)
 a.equal(f.s.detail(id).events.filter(e=>e.kind==='owner_accepted').length,1)
})
// Safety: a retry hidden behind the wrong stage can spend a second Builder call.
test('E102 Tester pause offers a functioning stage retry through to acceptance',async t=>{
 const {f,id,root,page}=await interrupted(t,'tester')
 a.match(page.text('run-title'),/paused.*test/i)
 await page.click(/try testing again|resume testing/i)
 await finish(f,id,root,[team[0],team[1],team[1],team[2]])
})
// Safety: owner may mistake passing tests for a completed review.
test('E103 Reviewer interruption removes Keep and retry preserves the tested files',async t=>{
 const {f,id,root,page}=await interrupted(t,'reviewer')
 a.equal(page.buttons(/keep it/i).length,0)
 a.match(page.text('run-steps'),/test.*pass/i)
 await page.click(/try the review again|resume review/i)
 await finish(f,id,root,[...team,team[2]])
})
// Safety: a stopped task is recoverable without losing the original instructions.
test('E104 closed Builder failure offers a working retry with the same goal',async t=>{
 const {f,id,root}=await interrupted(t,'builder')
 f.s.stop(id)
 const page=await view(f,id)
 a.match(page.text('run-title'),/stopped/i)
 await page.click(/try building again|resume building/i)
 await finish(f,id,root,[team[0],...team])
 a.equal(f.calls[0].goal,f.calls[1].goal)
})
// Safety: the answer button must supply the actual owner choice and resume only once.
test('E105 owner selects a nonrecommended answer then reaches review',async t=>{
 const q={text:'Who can book?',why:'Limit access',choices:['Members','Everyone'],recommended:'Members',type:'single'}
 const {f,id,root,page}=await interrupted(t,'builder',{ownerQuestion:q,files:[],report:'Need a decision'})
 a.match(page.text('owner-question'),/Who can book/)
 await page.click(/^Everyone$/);await page.click(/answer owner question/i)
 await finish(f,id,root,[team[0],...team])
 a.ok(JSON.stringify(f.calls[1]).includes('Everyone'))
})
// Safety: a stale green card can offer an impossible Keep after an edit in another tab.
test('E106 live hand edits replace Keep with Check before a full reload',async t=>{
 const f=await local(t),{id,root}=await build(f),page=await view(f,id)
 fs.writeFileSync(path.join(root,'page.txt'),'manual')
 const latest=f.s.detail(id);a.ok(latest.handEdits)
 page.update(latest)
 a.equal(page.buttons(/keep it/i).length,0)
 a.ok(page.buttons(/check my changes/i).length)
})
// Safety: the owner can lose a manual change if the page submits Rebuild instead of Check.
test('E107 reload shows added and modified files and a real Check keeps both',async t=>{
 const f=await local(t),{id,root}=await build(f)
 fs.writeFileSync(path.join(root,'page.txt'),'manual');fs.writeFileSync(path.join(root,'Terms.txt'),'new')
 const page=await view(f,id)
 a.match(page.text('run-actions'),/Terms.txt/);a.match(page.text('run-actions'),/page.txt/)
 await page.click(/check my changes/i)
 const d=await settle(f.s,id)
 a.equal(d.status,'awaiting_owner',d.state.alert)
 a.deepEqual(agents(f),[...team,...team.slice(1)])
 await (await view(f,id)).click(/keep it/i)
 a.equal(f.s.get(id).status,'accepted')
 a.equal(fs.readFileSync(path.join(root,'page.txt'),'utf8'),'manual')
 a.equal(fs.readFileSync(path.join(root,'Terms.txt'),'utf8'),'new')
})
// Safety: a saved follow-up with no new run must not offer Keep for the old version.
test('E108 accepted project reopened by Save message has no obsolete acceptance button',async t=>{
 const f=await local(t),{id}=await build(f)
 f.s.accept(id);f.s.message(id,{submissionId:uid(),text:'Add a clock'})
 a.equal(f.s.get(id).status,'ready')
 const page=await view(f,id)
 a.equal(page.buttons(/keep it/i).length,0);a.deepEqual(agents(f),team)
})
// Safety: an update for a different finished session cannot enable Keep on a paused one.
test('E109 foreign completion arriving while paused leaves recovery directed to the right chat',async t=>{
 const {f,id,page}=await interrupted(t,'tester')
 const other=await build(f,body('Other'))
 page.update(other.d)
 a.equal(page.buttons(/keep it/i).length,0)
 await page.click(/try testing again|resume testing/i)
 a.equal((await settle(f.s,id)).status,'awaiting_owner')
 a.equal(f.s.get(other.id).status,'awaiting_owner')
 a.deepEqual(agents(f),[...team.slice(0,2),...team,...team.slice(1)])
})
// Safety: Stop must still work from a running page when a worker returns after the click.
test('E110 Stop during a delayed Tester response preserves only Builder revisions',async t=>{
 const f=await local(t),call=f.s.workers.call,gate=Promise.withResolvers(),entered=Promise.withResolvers()
 f.s.workers.call=async(agent,p,...rest)=>{
  const result=await call(agent,p,...rest)
  if(p.phase==='tester'){entered.resolve();await gate.promise}
  return result
 }
 const {chatId:id,projectId:p}=await new PlanBuilds(f.r.team).start(body())
 await entered.promise
 try{await (await view(f,id)).click(/^Stop$/)}finally{gate.resolve();await settle(f.s,id)}
 a.equal(f.s.get(id).status,'stopped')
 a.deepEqual(agents(f),team.slice(0,2))
 const root=f.s.root(p).root
 a.equal(fs.readFileSync(path.join(root,'page.txt'),'utf8'),'ready')
 a.ok(!fs.existsSync(path.join(root,'verification/app.test.mjs')))
 a.equal((await view(f,id)).buttons(/keep it/i).length,0)
})


