import {test,a,lab,team,D,C,L,N,text,calls,safe,finish} from './codex3-lab.js'
const reviews=f=>calls(f,'reviewer').map(x=>x.agent)
const history=f=>f.studio().executions.list(f.chatId())
// A DNS failure could strand finished work behind a false billing warning.
test('K08 nested temporary DNS failure before paid review',async t=>{
 const f=await lab(t,{roles:team(C,L,D),wire:id=>id===D?{http(){throw new TypeError('fetch failed',{cause:Object.assign(Error(),{code:'EAI_AGAIN'})})}}:null})
 finish(f,await f.run())
 a.deepEqual(reviews(f),[D,N])
 a.equal(history(f).find(e=>e.agent===D).status,'failed')
})
// A second charge could follow a lost paid verdict after a restart.
test('K09 paid stream lost with no reserve, reopen then Retry',async t=>{
 const f=await lab(t,{roles:team(C,L,D),backup:false,fault:'dropped',at:'reviewer'})
 a.equal((await f.run()).status,'paused')
 await f.restart()
 a.ok((await f.retry()).refused,f.trace())
 a.deepEqual(reviews(f),[D])
})
// A free loss could prevent recovery even after the service returns.
test('K10 paid reviewer unavailable then free answer lost, reopen then Retry',async t=>{
 const f=await lab(t,{roles:team(C,L,D),sick:{[D]:'refused',[N]:'dropped'}})
 a.equal((await f.run()).status,'paused')
 // The free reviewer is asked once more by itself, and never a third time.
 a.deepEqual(reviews(f),[D,N,N])
 await f.restart()
 finish(f,await f.retry())
 a.deepEqual(reviews(f),[D,N,N,N])
})
// The app could retry a silent paid reviewer without owner consent.
test('K11 reserve ready during silent paid review',async t=>{
 const f=await lab(t,{roles:team(C,L,D),fault:'stalled',at:'reviewer'})
 const result=await f.run()
 a.equal(result.status,'paused')
 a.ok((await f.retry()).refused)
 a.deepEqual(reviews(f),[D])
})
// Stop could dispatch a replacement while the owner is closing the job.
test('K12 Stop during a free replacement after a paid loss',async t=>{
 let notify
 const started=new Promise(resolve=>notify=resolve)
 const f=await lab(t,{roles:team(C,L,D),wire:id=>id===D?{kind:'dropped',text:'x'.repeat(80)}:id===N?(notify(),{kind:'stalled'}):null})
 const run=f.run()
 await Promise.race([started,run.then(()=>{throw Error(f.trace())})])
 f.studio().stop(f.chatId())
 const r=await run
 a.ok(r.ended&&!r.locked&&['paused','stopped'].includes(r.status),r.status)
 a.deepEqual(reviews(f),[D,N])
})
// A complete-looking output at the token cap could bypass a fresh review.
test('K13 free length finish with syntactically complete approval',async t=>{
 const f=await lab(t,{roles:team(C,L,N),wire:(id,p,r)=>id===N?{kind:'cutOff',text:JSON.stringify(r)+' '.repeat(30)}:null})
 finish(f,await f.run())
 a.equal(reviews(f).at(-1),D)
})
// A crash after a stale verdict could leave the project without an independent review.
test('K14 stale Claude binding then unexplained process exit',async t=>{
 let n=0
 const f=await lab(t,{wire:(id,p,r)=>id!==L?null:++n===1?text({...r,review:{...r.review,testEvidenceHash:'1'.repeat(64)}}):{cli(child){child.finish(137)}}})
 finish(f,await f.run())
 a.deepEqual(reviews(f),[L,L,N])
})
// Losing the synthesis could freeze a repair despite completed diagnoses.
test('K15 lost remote synthesis after a failing security check',async t=>{
 const f=await lab(t,{roles:team(C,L,D),script:{tests:['failOther']},wire:(id,p)=>p.phase==='council_synthesis'&&[N,D].includes(id)?{kind:'dropped',text:'x'.repeat(60)}:null})
 const r=await f.run()
 a.ok(calls(f,'council_synthesis').some(x=>[N,D].includes(x.agent)),f.trace())
 finish(f,r)
 a.ok(r.repairs>0)
})

// A repair writer could run while a local council executable still has access.
test('K16 unconfirmed local diagnosis exit prevents correction',async t=>{
 const f=await lab(t,{script:{tests:['failOther']}})
 const workers=f.studio().workers,call=workers.call.bind(workers)
 let hit=false
 workers.call=async(id,p,...args)=>{
  if(id===C&&p.phase==='council_diagnosis'){
   hit=true
   throw Object.assign(Error('simulation'),{stopped:false,unknownOutcome:true,code:'worker_error'})
  }
  return call(id,p,...args)
 }
 const r=await f.run()
 a.ok(hit&&r.ended)
 a.equal(r.status,'paused')
 a.equal(calls(f,'builder').length,1)
 a.match(r.alert,/could not be confirmed/)
})
