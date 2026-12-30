// Simulated workers, runner and external network only.
import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {teamRun,good} from '../helpers/team-run.js'

const roles={builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'}
const read=(root,p)=>fs.readFileSync(path.join(root,p),'utf8')
const builderCalls=calls=>calls.filter(c=>c.phase==='builder').length
const testerCalls=calls=>calls.filter(c=>c.phase==='tester').length
const kinds=f=>f.done.events.map(e=>e.kind)

// Promise: project-studio.js "A step is saved whole or not at all" and the
// Builder gets exact findings about the saved work (returnToBuilder).
test('F021 a Builder reply with prose instead of files is not saved and the Builder is asked again',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase,n})=>{
  if(phase==='builder'&&agent==='deepseek'&&n===1)return {report:'I will build the booking page now. It will have a form and a list.',files:[]}
  return null
 }})
 a.equal(f.done.status,'awaiting_owner',f.done.state.alert)
 a.equal(read(f.root(),'page.txt'),'ready 2')
 a.equal(read(f.root(),'verification/app.test.mjs'),'// independent')
 a.equal(builderCalls(f.calls),2)
 a.equal(testerCalls(f.calls),1)
 a.ok(kinds(f).includes('worker_report'))
 a.ok(kinds(f).includes('files_saved'))
})

// Promise: project-studio.js "The Builder made a failing check easier and
// changed nothing else. That is not saved." and the owner is told what happened.
test('F022 a Builder that only weakens a failing check is refused and the app is fixed instead',async t=>{
 const before="import assert from 'node:assert/strict';\nassert.equal(page, 'ready');\n"
 const after=before.replace("'ready'","'ready and fixed'")
 const f=await teamRun(t,{roles,
  worker:({agent,phase,n})=>{
   if(phase!=='builder'||agent!=='deepseek')return null
   const r=good.builder(n)
   if(n===1){r.files=[{path:'page.txt',content:'ready'},{path:'smoke.test.mjs',content:before}];return r}
   if(n===2){r.report='Fixed the check.';r.files=[{path:'smoke.test.mjs',content:after}];return r}
   r.report='Fixed the app.';r.files=[{path:'page.txt',content:'ready and fixed'}];return r
  },
  tests:(o,root)=>{
   if(!o.builderSmoke)return null
   // The check only passes once the app itself says 'ready and fixed'.
   if(read(root,'page.txt')!=='ready and fixed')return {executed:true,passed:false,count:3,failed:1,exitCode:1,summary:'1 failed',names:[{name:'main check',passed:false},{name:'failure check',passed:true},{name:'security check',passed:true}],failures:['main check']}
   return null
  }
 })
 a.equal(f.done.status,'awaiting_owner',f.done.state.alert)
 a.equal(read(f.root(),'smoke.test.mjs'),before)
 a.equal(read(f.root(),'page.txt'),'ready and fixed')
 a.equal(builderCalls(f.calls),3)
 a.ok(kinds(f).includes('check_change_refused'))
})

// Promise: project-studio.js "A busy service refused the request before doing
// any work, so the same step can safely be sent again after the wait it asked for."
test('F023 a rate limit in the middle of a step is waited out and the same step continues',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase,n})=>{
  if(phase==='builder'&&agent==='deepseek'&&n===1)throw Object.assign(Error('Too many requests'),{code:'rate_limit',httpStatus:429,retryAt:Date.now()+50,stopped:true})
  return null
 }})
 a.equal(f.done.status,'awaiting_owner',f.done.state.alert)
 a.equal(read(f.root(),'page.txt'),'ready 2')
 a.equal(builderCalls(f.calls),2)
 a.equal(testerCalls(f.calls),1)
 a.ok(kinds(f).includes('rate_limit_wait'))
 a.ok(kinds(f).includes('rate_limit_wait_over'))
})

// Promise: project-studio.js "One more turn for the same Tester or Reviewer
// when its answer left out something required. It happens once per Builder version."
test('F024 a Tester that returns no files is asked once more and then the build continues',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase,n})=>{
  if(phase==='tester'&&agent==='codex-personal'&&n===1)return {report:'I tested it and it looks fine.',files:[]}
  return null
 }})
 a.equal(f.done.status,'awaiting_owner',f.done.state.alert)
 a.equal(read(f.root(),'verification/app.test.mjs'),'// independent')
 a.equal(testerCalls(f.calls),2)
 a.equal(builderCalls(f.calls),1)
 a.ok(kinds(f).includes('asked_again'))
})

// Promise: project-studio.js "There is no cap on corrections for new problems.
// This counts how often each one has come back ... even when other problems appear in between."
test('F025 the same problem in other words is counted and the build pauses with a true reason',async t=>{
 const wordings=['Missing heading','The heading is missing','Heading not found','No heading present']
 let seen=0
 const f=await teamRun(t,{roles,
  worker:({agent,phase,n})=>{
   if(phase!=='builder'||agent!=='deepseek')return null
   const r=good.builder(n)
   r.files=[{path:'page.txt',content:'ready '+n},{path:'smoke.test.mjs',content:'// smoke'}]
   return r
  },
  tests:(o)=>{
   if(o.builderSmoke)return null
   const wording=wordings[Math.min(seen++,wordings.length-1)]
   return {executed:true,passed:false,count:3,failed:1,exitCode:1,summary:'1 failed',names:[{name:'main check',passed:true},{name:'failure check',passed:true},{name:wording,passed:false}],failures:[wording]}
  }
 })
 a.equal(f.done.status,'paused')
 a.ok(f.done.state.alert&&/STUCK/.test(f.done.state.alert))
 a.ok(builderCalls(f.calls)<=5)
 a.equal(read(f.root(),'page.txt'),'ready '+builderCalls(f.calls))
 a.ok(f.done.resume.available)
})

// Promise: project-studio.js "A better available worker is used before giving up"
// and "a build never goes in circles".
test('F026 a Tester that keeps returning nothing is replaced by an available worker',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase})=>{
  if(phase==='tester'&&agent==='codex-personal')return {report:'Nothing to report.',files:[]}
  return null
 }})
 a.equal(f.done.status,'awaiting_owner',f.done.state.alert)
 a.equal(read(f.root(),'verification/app.test.mjs'),'// independent')
 const testers=f.calls.filter(c=>c.phase==='tester').map(c=>c.agent)
 a.ok(testers.length>=2)
 a.ok(new Set(testers).size>=2)
 a.equal(builderCalls(f.calls),1)
})

// Promise: project-studio.js "finished work is never redone or lost" and
// "nobody reviews their own work".
test('F027 a Reviewer that asks for changes without a finding does not restart the Builder',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase,n,p})=>{
  if(phase!=='reviewer'||agent!=='claude-code')return null
  if(n===1)return {report:'Reviewed.',files:[],review:{...p.reviewBinding,decision:'changes_requested',summary:'Please improve it.',findings:[]}}
  return null
 }})
 a.equal(f.done.status,'awaiting_owner',f.done.state.alert)
 a.equal(read(f.root(),'page.txt'),'ready 1')
 a.equal(builderCalls(f.calls),1)
 a.equal(testerCalls(f.calls),1)
 a.ok(kinds(f).includes('asked_again'))
})

// Promise: project-studio.js "Stop always works" and "what the page says is what happened".
test('F028 Stop during a slow Builder reply stops the run and keeps the saved files',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase,p,s})=>{
  if(phase==='builder'&&agent==='deepseek')s.stop(p.chatId)
  return null
 }})
 a.equal(f.done.status,'stopped')
 a.ok(/Stopped/.test(f.done.state.alert))
 a.ok(!fs.existsSync(path.join(f.root(),'page.txt')))
})

// Promise: project-studio.js "a build never goes in circles; it ends finished,
// or paused with a true reason and a working way on".
test('F029 a Builder that keeps asking for more files is stopped and the owner can retry',async t=>{
 let n=0
 const f=await teamRun(t,{roles,worker:({agent,phase})=>{
  if(phase!=='builder'||agent!=='deepseek')return null
  n++
  if(n<=3)return {report:'I need more files first.',files:[]}
  return null
 }})
 a.equal(f.done.status,'awaiting_owner',f.done.state.alert)
 a.equal(read(f.root(),'page.txt'),'ready 1')
 a.equal(read(f.root(),'verification/app.test.mjs'),'// independent')
 const perAgent={}
 for(const c of f.calls.filter(c=>c.phase==='builder'))perAgent[c.agent]=(perAgent[c.agent]||0)+1
 a.ok(Math.max(...Object.values(perAgent))<=3,'no worker is asked more than three times for the same step')
 a.notEqual(f.done.state.roles.builder,'deepseek')
})

// Promise: project-studio.js "The owner is never asked the same thing twice"
// and "what the page says is what happened".
test('F030 a good reply after two bad ones finishes the build and the owner sees the truth',async t=>{
 const f=await teamRun(t,{roles,worker:({agent,phase,n})=>{
  if(phase==='builder'&&agent==='deepseek'&&n<=2)return {report:'Still working.',files:[]}
  return null
 }})
 a.equal(f.done.status,'awaiting_owner',f.done.state.alert)
 a.equal(read(f.root(),'page.txt'),'ready 3')
 a.equal(read(f.root(),'verification/app.test.mjs'),'// independent')
 a.equal(builderCalls(f.calls),3)
 a.equal(testerCalls(f.calls),1)
 a.ok(/ready for your inspection/.test(f.done.state.alert))
 a.equal(f.done.state.review.decision,'approved')
})
