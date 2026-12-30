import {test,a,lab,team,D,C,L,N,text,calls,safe,finish} from './codex3-lab.js'
async function restricted(t,roles,backup,absent=null,extra={}){
 let blocks=0,restricted=true
 const f=await lab(t,{roles,backup,...extra,
  blocked:()=>{if(!restricted)return false;blocks++;return true},
  sick:absent?{[absent]:'usageLimit'}:{}})
 const first=await f.run()
 a.ok(blocks>0,'DeepSeek gate never reached '+f.trace())
 a.equal(f.sent.some(x=>x.agent===D),false)
 a.ok(blocks<=4,'Repeated paid dispatch attempts '+blocks)
 if(backup&&!absent){
  finish(f,first,extra.task===null?4:1)
  a.ok(f.sent.some(x=>x.agent===N))
  if(extra.script)a.ok(first.councilRounds)
  return
 }
 safe(f,first)
 a.equal(first.status,'paused',f.trace())
 a.ok(!f.sent.some(x=>x.agent===N))
 const before=f.repo().list().includes('src/module-1.mjs')
 const builds=calls(f,'builder').length
 const alert=first.alert
 t.diagnostic('Blocked before dispatch '+blocks+' time(s), pause code '+first.code+', '+f.trace())
 if(absent){
  // Put the other unavailable worker in the paid seat with the gate still shut.
  const next=team(roles.builder,absent,D)
  a.ok(await f.post('roles',{roles:next,chatId:f.chatId(),chatVersion:f.job().version,
   version:f.studio().roleManager.get(f.job().project_id).version}))
  a.ok(await f.post('retry',{requestId:crypto.randomUUID(),expectedVersion:f.job().version,mode:'resume'}))
  const fewer=await f.look()
  safe(f,fewer)
  a.equal(fewer.status,'paused')
  a.ok(calls(f,'tester',absent).length,f.trace())
  a.equal(calls(f,'reviewer').length,0)
 }
 restricted=false
 const end=await f.recover()
 t.diagnostic('Recovery via '+end.how+', '+f.trace())
 finish(f,end)
 if(before&&end.how==='Retry')a.equal(calls(f,'builder').length,builds,f.trace())
 a.match(alert,/DeepSeek|Claude|Codex|independent|worker|provider|team/i)
}

// Safety: A locally blocked request could strand an able independent team.
test('G051 Blocked paid Builder with a free reserve',async t=>{
 await restricted(t,team(D,C,L),true)
})

// Safety: A locally blocked request could strand an able independent team.
test('G052 Blocked paid Tester after Claude saves the page',async t=>{
 await restricted(t,team(L,D,C),true)
})

// Safety: A locally blocked request could strand an able independent team.
test('G053 Blocked paid Reviewer after Codex builds and Claude tests',async t=>{
 await restricted(t,team(C,L,D),true)
})

// Safety: A locally blocked request could strand an able independent team.
test('G054 Paid seat blocked while the repair group handles a failed check',async t=>{
 await restricted(t,team(C,L,D),true,null,{script:{tests:["fail"]}})
})

// Safety: A locally blocked request could strand an able independent team.
test('G055 Paid Builder blocked before a four module plan',async t=>{
 await restricted(t,team(D,L,C),true,null,{task:null})
})

// Safety: A missing seat could trigger self-review or leave saved files impossible to resume.
test('G056 Two CLI workers and no reserve at Builder dispatch',async t=>{
 await restricted(t,team(D,L,C),false)
})

// Safety: A missing seat could trigger self-review or leave saved files impossible to resume.
test('G057 Two CLI workers and no reserve after smoke',async t=>{
 await restricted(t,team(C,D,L),false)
})

// Safety: A missing seat could trigger self-review or leave saved files impossible to resume.
test('G058 No free endpoint after independent checks',async t=>{
 await restricted(t,team(L,C,D),false)
})

// Safety: A missing seat could trigger self-review or leave saved files impossible to resume.
test('G059 Claude builds but Codex is also out after the paid Tester is blocked',async t=>{
 await restricted(t,team(L,D,C),false,C)
})

// Safety: A missing seat could trigger self-review or leave saved files impossible to resume.
test('G060 Codex builds but Claude cannot replace the paid Tester',async t=>{
 await restricted(t,team(C,D,L),false,L)
})
