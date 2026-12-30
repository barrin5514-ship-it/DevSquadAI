import {test,a,lab,team,D,C,L,N,text,calls,safe,finish} from './codex3-lab.js'
function button(f,mode='resume'){
 return {requestId:crypto.randomUUID(),expectedVersion:f.job().version,mode}
}
async function press(f,mode){
 a.ok(await f.post('retry',button(f,mode)),f.job().state.alert+' '+f.trace())
 return f.look()
}
async function paused(t,phase,kind,action){
 let trouble=true
 const f=await lab(t,{backup:false,sick:Object.fromEntries([C,L,D].map(id=>[id,p=>trouble&&p.phase===phase?kind:null]))})
 const r=await f.run()
 safe(f,r)
 a.equal(r.status,'paused',f.trace())
 const old=button(f),count=f.sent.length
 if(action==='restart'||action==='rebuild'){
  await f.restart()
  a.equal(f.job().status,'paused')
  a.equal(f.sent.length,count)
 }
 if(action==='twice'){
  const again=await press(f)
  safe(f,again)
  a.equal(again.status,'paused')
  const before=f.sent.length
  await f.post('retry',old)
  await f.look()
  a.equal(f.sent.length,before)
 }
 if(action==='team'){
  const roles=team(D,L,C)
  const data={chatId:f.chatId(),chatVersion:f.job().version,roles,version:f.studio().roleManager.get(f.job().project_id).version}
  a.ok(await f.post('roles',data))
  await f.post('retry',old)
  await f.look()
  a.equal(f.sent.length,count)
  a.deepEqual(f.job().state.roles,roles)
 }
 trouble=false
 const before=f.sent.length
 finish(f,await press(f,action==='rebuild'?'rebuild':'resume'))
 if(action==='rebuild')a.equal(f.sent[before].phase,'builder')
 else if(phase!=='builder')a.equal(calls(f,'builder').length,1)
}
async function stop(t,phase,restart){
 let release
 const roles=phase==='builder'?team(C,D,L):team()
 const f=await lab(t,{roles,wire:(id,p)=>p.phase===phase&&release?{cli(){release()}}:null})
 for(let i=0;i<2;i++){
  const entered=new Promise(resolve=>release=resolve)
  const run=i?press(f):f.run()
  await Promise.race([entered,run.then(()=>{throw Error('Did not reach '+phase+' '+f.trace())})])
  const count=f.sent.length
  a.ok(await f.post('stop'))
  const end=await run
  a.ok(end.ended&&!end.locked&&['paused','stopped'].includes(end.status),JSON.stringify(end))
  a.equal(f.sent.length,count)
  if(restart)await f.restart()
 }
 release=null
 finish(f,await press(f))
 if(phase!=='builder')a.equal(calls(f,'builder').length,1)
}

// Safety: The builder pause could leave a stale or unusable Retry action.
test('G041 Reopen after a quota pause before the first file',async t=>{
 await paused(t,'builder','usageLimit','restart')
})

// Safety: The tester pause could leave a stale or unusable Retry action.
test('G042 Restart with unusable tests and a saved smoke result',async t=>{
 await paused(t,'tester','garbled','restart')
})

// Safety: The reviewer pause could leave a stale or unusable Retry action.
test('G043 Two failed review attempts then stale Retry and fresh Retry',async t=>{
 await paused(t,'reviewer','usageLimit','twice')
})

// Safety: The tester pause could leave a stale or unusable Retry action.
test('G044 Two Tester pauses with outdated Retry from another tab',async t=>{
 await paused(t,'tester','refused','twice')
})

// Safety: The reviewer pause could leave a stale or unusable Rebuild action.
test('G045 Rebuild after reopening an unusable review',async t=>{
 await paused(t,'reviewer','reviewMissing','rebuild')
})

// Safety: The tester pause could leave a stale or unusable Rebuild action.
test('G046 Rebuild after reopening a failed Tester connection',async t=>{
 await paused(t,'tester','usageLimit','rebuild')
})

// Safety: The tester pause could leave a stale or unusable Retry action.
test('G047 Switch seats after a Tester quota pause and ignore the old button',async t=>{
 await paused(t,'tester','usageLimit','team')
})

// Safety: Stopping a builder could start another worker or leave a folder locked.
test('G048 Stop Codex twice before any write and reopen each time',async t=>{
 await stop(t,'builder',true)
})

// Safety: Stopping a tester could start another worker or leave a folder locked.
test('G049 Stop the Tester twice without repeating smoke work',async t=>{
 await stop(t,'tester',false)
})

// Safety: Stopping a reviewer could start another worker or leave a folder locked.
test('G050 Stop Claude twice at review with intervening restarts',async t=>{
 await stop(t,'reviewer',true)
})
