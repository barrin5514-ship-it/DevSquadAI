// Offline simulation. Keep disposable SQLite and project files inside the private copy.
import {test,a,lab,D,C,L,N,text,calls,safe,finish} from './codex3-lab.js'
process.env.TEMP=process.env.TMP=process.cwd()

import {randomUUID} from 'node:crypto'

// Unlike lab.retry(), do not heal the simulated workers when Retry is pressed.
async function retry(f){
 const s=f.studio(),j=f.job()
 s.retry(j.id,{requestId:randomUUID(),expectedVersion:j.version,mode:'resume',
  availabilityFallback:true,repairCouncil:!!s.resumeOptions(j).councilAvailable})
 return f.look()
}
function paused(f,r){
 safe(f,r)
 a.equal(r.status,'paused',f.trace())
 a.match(r.alert,/limit|usage|credit|balance|quota|payment|independent|no .*available|signed|login/i)
}
for(let n=2;n<=8;n++){
 const seat=n%2?'tester':'reviewer'
 test(`C${n-1} Retry ${n} must finish from saved work after ${seat} outages across restarts`,async t=>{
  let attempt=0
  const f=await lab(t,{maxCalls:60,wire(id,p){
   if(attempt===n||p.phase!==seat)return
   // Alternate a sign-in problem and a returning limit.
   if(attempt%2 && id!==N)return {cli(child){
    child.stderr.emit('data',Buffer.from('Not logged in. Login required.'))
    child.finish(1)
   }}
   return {kind:'usageLimit'}
  }})
  let r=await f.run()
  const original=f.repo().fingerprint()
  for(attempt=1;attempt<=n;attempt++){
   paused(f,r)
   await f.restart()
   a.equal(f.repo().fingerprint(),original)
   const before=calls(f,seat).length
   r=await retry(f)
   a.ok(calls(f,seat).length>before,'Retry did not reach '+seat+' '+r.alert)
  }
  finish(f,r)
  a.equal(calls(f,'builder').length,1)
  a.equal(f.studio().detail(f.chatId()).events.filter(e=>e.kind==='retry_started').length,n)
 })
}

// Seed only historical event pairs. Leave live permissions, failure, counters,
// execution records and checkpoint entirely under the control of the app.
function history(f){
 const s=f.studio(),id=f.chatId()
 for(let i=0;i<12;i++){
  const round={runId:randomUUID(),roundId:randomUUID(),round:1,executionId:randomUUID(),checkpointHash:f.repo().fingerprint()}
  s.event(id,'repair_council_started',round,'system')
  s.event(id,'repair_council_result',{...round,outcome:'findings_only',reason:'missing_quorum',diagnoses:[],absent:[],correctionRequestId:randomUUID()},'system')
 }
}
for(const [i,id] of [D,C,L].entries()){
 test(`C${8+i} after twelve earlier rounds and five retries a missing ${id} vote must still allow a fresh repair`,async t=>{
  let presses=0
  // Keep the three voting seats intact. A Nemotron Reviewer has no council.
  const f=await lab(t,{backup:false,maxCalls:65,script:{tests:['fail']},wire(agent,p){
   if(presses<5&&p.phase==='builder')return {kind:'usageLimit'}
   if(agent===id&&p.phase==='council_diagnosis')return text('{')
  }})
  let r=await f.run()
  paused(f,r)
  history(f)
  for(presses=1;presses<=5;presses++){
   await f.restart()
   r=await retry(f)
   if(presses<5)paused(f,r)
  }
  finish(f,r)
  a.equal(r.councilRounds,13,f.trace())
  const results=f.studio().detail(f.chatId()).events.filter(e=>e.kind==='repair_council_result')
  a.equal(results.length,13)
  const last=results.at(-1).content
  a.equal(last.round,1)
  a.deepEqual(last.absent.map(d=>d.agent),[id])
  a.ok(calls(f,'builder').at(-1).problems.join(' ').includes('Return one complete valid reply.'))
 })
}
