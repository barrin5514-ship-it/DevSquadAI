// Offline simulation. Keep disposable SQLite and project files inside the private copy.
import {test,a,lab,team,D,C,L,N,text,calls,safe,finish} from './codex3-lab.js'
process.env.TEMP=process.env.TMP=process.cwd()

import {randomUUID} from 'node:crypto'

for(const [i,agent] of [C,L].entries()){
 test(`D${i+1} replacing ${agent} must never send a build or tests back to their author for approval`,async t=>{
  const f=await lab(t,{sick:{[agent]:'usageLimit'}})
  const r=await f.run()
  a.ok(r.fired)
  finish(f,r)
  for(const c of calls(f,'tester'))a.notEqual(c.agent,D)
  for(const c of calls(f,'reviewer')){
   a.notEqual(c.agent,D)
   a.notEqual(c.agent,f.job().state.testProvenance.tester)
  }
 })
}
test('D3 a mid-build credit loss must preserve earlier modules and exclude both Builders from testing and review',async t=>{
 const f=await lab(t,{task:null,wire:(id,p)=>id===D&&p.plan?.index===3?{kind:'usageLimit'}:null})
 const r=await f.run()
 a.ok(r.fired,f.trace())
 finish(f,r,4)
 const writers=new Set(calls(f,'builder').map(c=>c.agent))
 a.equal(writers.size,2)
 for(const c of [...calls(f,'tester'),...calls(f,'reviewer')])a.ok(!writers.has(c.agent),f.trace())
})

for(const [i,phase] of ['builder','tester','reviewer'].entries()){
 test(`D${4+i} an in-flight paid ${phase} timeout must stay paused without redispatch even after restart`,async t=>{
  const roles=[team(),team(C,D,L),team(C,L,D)][i]
  const f=await lab(t,{roles,wire:(id,p)=>id===D&&p.phase===phase?{kind:'stalled'}:null})
  const r=await f.run()
  a.ok(r.ended&&r.fired&&!r.runaway)
  a.equal(r.status,'paused',f.trace())
  const hash=f.repo().fingerprint()
  await f.restart()
  const after=await f.look()
  a.equal(after.status,'paused')
  a.equal(f.repo().fingerprint(),hash)
  a.equal(calls(f,phase).length,1,f.trace())
  a.equal(f.studio().executions.list(f.chatId()).find(e=>e.agent===D&&e.phase===phase).status,'unknown')
 })
}

test('D7 endlessly failing checks must hit the stuck brake and keep saved work for Retry',async t=>{
 const f=await lab(t,{script:{tests:Array(100).fill('fail')},maxCalls:70,backup:false})
 const r=await f.run()
 safe(f,r)
 a.equal(r.status,'paused')
 a.match(r.alert,/stuck|repeat|same problem/i)
 a.ok(r.councilRounds>0)
 const hash=f.repo().fingerprint()
 await f.restart()
 a.equal(f.repo().fingerprint(),hash)
 finish(f,await f.retry())
})

for(const [i,phase] of ['council_diagnosis','council_synthesis'].entries()){
 test(`D${8+i} a credential in ${phase} must never survive in saved text or project files`,async t=>{
  const marker=randomUUID()
  const f=await lab(t,{script:{tests:['fail']},wire(id,p,r){
   if(p.phase!==phase||id!==L)return
   const v=JSON.parse(r.report)
   v[i?'plan':'fix']+=' Authorization: Bearer '+marker
   return text({...r,report:JSON.stringify(v)})
  }})
  const r=await f.run()
  a.ok(r.ended&&r.fired&&!r.runaway)
  await f.restart()
  const db=f.runtime().db
  for(const table of ['studio_chats','studio_events','studio_executions']){
   for(const row of db.prepare('SELECT * FROM '+table).iterate())
    a.equal(Object.values(row).some(v=>typeof v==='string'&&v.includes(marker)),false,table)
  }
  for(const path of f.repo().list())a.equal(f.repo().read(path,1e6).includes(marker),false)
 })
}

test('D10 after five owner retries old matching rounds must not block a fresh agreed repair',async t=>{
 let attempt=0,finalChecks=0
 // Real rounds in one chat. The external fault clears after one last failure.
 const script={get tests(){return attempt<5||finalChecks++===0?alwaysFail:[]}}
 const alwaysFail=Array(180).fill('fail')
 const f=await lab(t,{backup:false,script,maxCalls:180,waitMs:40000,
  wire:(id,p)=>id===L&&p.phase==='council_diagnosis'?text('{'):null})
 let r=await f.run()
 let before
 for(attempt=1;attempt<=5;attempt++){
  safe(f,r)
  a.equal(r.status,'paused')
  await f.restart()
  before=f.sent.length
  const j=f.job()
  f.studio().retry(j.id,{requestId:randomUUID(),expectedVersion:j.version,mode:'resume',repairCouncil:true})
  r=await f.look()
 }
 const events=f.studio().detail(f.chatId()).events
 const rounds=events.filter(e=>e.kind==='repair_council_result').map(e=>e.content)
 a.ok(rounds.length>=6)
 a.ok(rounds.every(x=>x.diagnoses.length===2&&['cause','fix','causeKey','fixKey'].every(k=>x.diagnoses[0][k]===x.diagnoses[1][k])))
 a.equal(events.filter(e=>e.kind==='retry_started').length,5)
 const last=f.sent.slice(before)
 a.ok(last.some(x=>x.phase==='council_diagnosis'))
 const ids=new Set(rounds.map(x=>x.runId))
 const prior=rounds.slice(0,-1).filter(x=>x.runId===rounds.at(-1).runId&&x.outcome==='findings_only')
 a.equal(r.status,'awaiting_owner',r.alert+' '+rounds.length+' rounds, '+ids.size+' council run IDs, '+prior.length+' prior findings_only, final correction started: '+!!rounds.at(-1).correctionRequestId)
 a.ok(last.slice(last.findLastIndex(x=>x.phase==='council_diagnosis')+1).some(x=>x.phase==='builder'&&x.problems.join(' ').includes('Return one complete valid reply.')))
 finish(f,r)
})
