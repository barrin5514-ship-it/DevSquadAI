// Simulated workers, runner and external network only.
import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {teamRun,good} from '../helpers/team-run.js'

const uuid=()=>crypto.randomUUID()
const read=(root,p)=>fs.readFileSync(path.join(root,p),'utf8')
const roles={builder:'deepseek',tester:'codex-personal',reviewer:'claude-code'}

// Every agent fails with a connection error, so the run pauses with a true
// reason and a saved checkpoint the owner can Retry.
const allDown=({phase})=>{
 throw {code:'connection_error',stopped:true,writeAccessEnded:true}
}

// Promise: project-studio.js Stop says no new turn will start, and the
// owner's files and history are preserved.
test('F031 Stop during a Builder turn ends stopped with no Tester or Reviewer call',async t=>{
 const f=await teamRun(t,{roles,worker:({phase,p,s})=>{
  if(phase==='builder'){s.stop(p.chatId);return good.builder(1)}
  return null
 }})
 a.equal(f.done.status,'stopped',f.done.state.alert)
 a.equal(f.count('builder'),1)
 a.equal(f.count('tester'),0)
 a.equal(f.count('reviewer'),0)
 a.ok(!f.s.lock(f.id))
 a.throws(()=>f.s.accept(f.id))
})

// Promise: project-studio.js Stop preserves files and history; a stopped
// failed run can be closed and its saved files stay on disk.
test('F032 Stop closes a paused failed run and keeps the saved checkpoint',async t=>{
 const f=await teamRun(t,{roles,worker:p=>p.phase==='builder'?null:allDown(p)})
 a.equal(f.done.status,'paused',f.done.state.alert)
 a.equal(read(f.root(),'page.txt'),'ready 1')
 const before=f.calls.length
 f.s.stop(f.id)
 const stopped=f.s.get(f.id)
 a.equal(stopped.status,'stopped')
 a.equal(f.calls.length,before)
 a.equal(read(f.root(),'page.txt'),'ready 1')
 a.ok(!f.s.lock(f.id))
})

// Promise: project-studio.js retry() is allowed only after a failed or
// unknown attempt, and a Retry replay with the same requestId runs once.
test('F033 Retry replay after a stopped run does not call workers twice',async t=>{
 const f=await teamRun(t,{roles,worker:allDown})
 a.equal(f.done.status,'paused',f.done.state.alert)
 f.s.stop(f.id)
 const stopped=f.s.get(f.id)
 a.equal(stopped.status,'stopped')
 const body={requestId:uuid(),expectedVersion:stopped.version}
 f.s.retry(f.id,body)
 await f.settle()
 const after=f.calls.length
 try{f.s.retry(f.id,body)}catch(e){a.ok(e.status>=400&&e.status<500)}
 await f.settle()
 a.equal(f.calls.length,after)
})

// Promise: project-studio.js retry() refuses a stale expectedVersion so a
// second tab cannot authorize a different edit.
test('F034 Retry with a stale expectedVersion is refused and changes nothing',async t=>{
 const f=await teamRun(t,{roles,worker:allDown})
 a.equal(f.done.status,'paused',f.done.state.alert)
 const before=f.calls.length
 a.throws(()=>f.s.retry(f.id,{requestId:uuid(),expectedVersion:f.done.version-1}),e=>e.status===409)
 a.equal(f.calls.length,before)
 a.equal(f.s.get(f.id).status,'paused')
})

// Promise: project-studio.js retry() refuses while the previous worker is
// still active in this process; Stop must settle first.
test('F035 Retry while the previous worker is active is refused',async t=>{
 let release
 const gate=new Promise(resolve=>{release=resolve})
 const f=await teamRun(t,{roles,wait:false,worker:async({phase})=>{
  if(phase==='builder'){await gate;return good.builder(1)}
  throw {code:'connection_error',stopped:true,writeAccessEnded:true}
 }})
 // The run is still active: the Builder is waiting on the gate.
 a.equal(f.s.get(f.id).status,'running')
 a.throws(()=>f.s.retry(f.id,{requestId:uuid(),expectedVersion:f.s.get(f.id).version}),e=>e.status===409)
 release()
 const paused=await f.settle()
 a.equal(paused.status,'paused',paused.state.alert)
 a.equal(f.count('builder'),1)
})

// Promise: project-studio.js retry() requires a requestId, so a Retry that
// was incomplete cannot start paid work.
test('F036 Retry without a requestId is refused and no worker runs',async t=>{
 const f=await teamRun(t,{roles,worker:allDown})
 a.equal(f.done.status,'paused',f.done.state.alert)
 const before=f.calls.length
 a.throws(()=>f.s.retry(f.id,{expectedVersion:f.done.version}),e=>e.status===400)
 a.throws(()=>f.s.retry(f.id,{requestId:'bad id!',expectedVersion:f.done.version}),e=>e.status===400)
 a.equal(f.calls.length,before)
 a.equal(f.s.get(f.id).status,'paused')
})

// Promise: project-studio.js retry() refuses when the saved checkpoint
// changed after the failed step, so unrelated owner work is not overwritten.
test('F037 Retry is refused when the project changed after the failed step',async t=>{
 const f=await teamRun(t,{roles,worker:allDown})
 a.equal(f.done.status,'paused',f.done.state.alert)
 fs.writeFileSync(path.join(f.root(),'page.txt'),'owner edit')
 const before=f.calls.length
 a.throws(()=>f.s.retry(f.id,{requestId:uuid(),expectedVersion:f.done.version}),e=>e.status===409)
 a.equal(f.calls.length,before)
 a.equal(read(f.root(),'page.txt'),'owner edit')
 a.equal(f.s.get(f.id).status,'paused')
})

// Promise: project-studio.js retry() is allowed only after a failed or
// unknown attempt, not while work is active or awaiting the owner.
test('F038 Retry is refused while a run is active and after it is accepted',async t=>{
 let release
 const gate=new Promise(resolve=>{release=resolve})
 const f=await teamRun(t,{roles,wait:false,worker:async({phase})=>{
  if(phase==='builder'){await gate;return good.builder(1)}
  return null
 }})
 a.equal(f.s.get(f.id).status,'running')
 a.throws(()=>f.s.retry(f.id,{requestId:uuid(),expectedVersion:f.s.get(f.id).version}),e=>e.status===409)
 release()
 const done=await f.settle()
 a.equal(done.status,'awaiting_owner',done.state.alert)
 a.throws(()=>f.s.retry(f.id,{requestId:uuid(),expectedVersion:done.version}),e=>e.status===409)
 a.equal(f.count('builder'),1)
})

// Promise: project-studio.js retry() refuses a requestId that belongs to
// another session, so a stale tab cannot start work in the wrong chat.
test('F039 Retry with a requestId from another session is refused',async t=>{
 const f=await teamRun(t,{roles,worker:allDown})
 a.equal(f.done.status,'paused',f.done.state.alert)
 const second=f.s.create(f.projectId,'Another task.')
 const secondProposal=f.s.runScope.sendProposal(second.id)
 f.s.start(f.projectId,{chatId:second.id,requestId:uuid(),expectedVersion:secondProposal.version,proposalHash:secondProposal.hash})
 const secondPaused=await f.settle()
 a.equal(secondPaused.status,'paused',secondPaused.state.alert)
 const firstRetry={requestId:uuid(),expectedVersion:f.done.version}
 f.s.retry(f.id,firstRetry)
 await f.settle()
 const before=f.calls.length
 a.throws(()=>f.s.retry(second.id,{requestId:firstRetry.requestId,expectedVersion:secondPaused.version}),e=>e.status===409)
 a.equal(f.calls.length,before)
 a.equal(f.s.get(second.id).status,'paused')
})

// Promise: project-studio.js retry() validates the mode, so an unknown mode
// cannot start paid work.
test('F040 Retry with an unknown mode is refused and no worker runs',async t=>{
 const f=await teamRun(t,{roles,worker:allDown})
 a.equal(f.done.status,'paused',f.done.state.alert)
 const before=f.calls.length
 a.throws(()=>f.s.retry(f.id,{requestId:uuid(),expectedVersion:f.done.version,mode:'delete-everything'}),e=>e.status===400)
 a.equal(f.calls.length,before)
 a.equal(f.s.get(f.id).status,'paused')
})
