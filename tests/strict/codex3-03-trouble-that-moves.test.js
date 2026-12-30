import {test,a,lab,team,D,C,L,N,text,calls,safe,finish} from './codex3-lab.js'
async function story(t,roles,script,count,group=false){
 const repeated=[]
 const f=await lab(t,{task:null,roles,script,wire:(id,p)=>{
  if(p.phase==='builder'&&p.plan?.index&&p.projectContext?.paths?.includes('src/module-'+p.plan.index+'.mjs'))
   repeated.push([id,p.plan.index])
 }})
 const r=await f.run()
 finish(f,r,4)
 a.deepEqual(repeated,[],f.trace())
 a.ok(r.fired>=count,f.log.join(' '))
 a.ok(r.calls<28,f.trace())
 if(group)a.ok(r.councilRounds>0)
 const steps=calls(f,'builder').map(p=>p.step).filter(Boolean)
 a.deepEqual(steps,[...steps].sort((x,y)=>x-y),f.trace())
 a.ok(!f.job().state.authors.includes(calls(f,'reviewer').at(-1).agent),f.trace())
}

// Safety: Saved modules could be repeated or abandoned when second module loses json then the tester omits file text.
test('G021 Second module loses JSON then the Tester omits file text',async t=>{
 await story(t,team(),{builder:[null,'garbled'],tester:['fileTextMissing']},2,false)
})

// Safety: Saved modules could be repeated or abandoned when third module loses its author then stale review heals.
test('G022 Third module loses its author then stale review heals',async t=>{
 await story(t,team(C,D,L),{builder:[null,null,'usageLimit'],reviewer:['reviewsOldVersion']},2,false)
})

// Safety: Saved modules could be repeated or abandoned when claude recovers from missing files before deepseek truncates tests.
test('G023 Claude recovers from missing files before DeepSeek truncates tests',async t=>{
 await story(t,team(L,D,C),{builder:[null,'noFiles'],tester:['cutOff']},2,false)
})

// Safety: Saved modules could be repeated or abandoned when fourth module outage followed by missing verdict.
test('G024 Fourth module outage followed by missing verdict',async t=>{
 await story(t,team(D,L,C),{builder:[null,null,null,'refused'],reviewer:['reviewMissing']},2,false)
})

// Safety: Saved modules could be repeated or abandoned when two separate module replies break and a third seat loses the review.
test('G025 Two separate module replies break and a third seat loses the review',async t=>{
 await story(t,team(C,L,D),{builder:[null,'garbled',null,null,'filesMissing'],reviewer:['dropped']},3,false)
})

// Safety: Saved modules could be repeated or abandoned when tester and reviewer both heal after the last builder correction.
test('G026 Tester and Reviewer both heal after the last Builder correction',async t=>{
 await story(t,team(L,C,D),{builder:[null,null,null,'fileTextMissing'],tester:['garbled'],reviewer:['reviewMissing']},3,false)
})

// Safety: Saved modules could be repeated or abandoned when a free builder heals before the paid tester loses its stream.
test('G027 A free Builder heals before the paid Tester loses its stream',async t=>{
 await story(t,team(N,D,C),{builder:[null,null,'filesMissing'],tester:['dropped']},2,false)
})

// Safety: Saved modules could be repeated or abandoned when recovered tester then one malformed diagnosis.
test('G028 Recovered Tester then one malformed diagnosis',async t=>{
 await story(t,team(),{tester:['garbled'],tests:['fail'],council:['garbled']},3,true)
})

// Safety: Saved modules could be repeated or abandoned when late builder correction then a dissenter during security repair.
test('G029 Late Builder correction then a dissenter during security repair',async t=>{
 await story(t,team(C,L,D),{builder:[null,null,'noFiles'],tests:['failOther'],council:[null,'disagree']},3,true)
})

// Safety: Saved modules could be repeated or abandoned when diagnosis missing its label then the reviewer sends a stale verdict.
test('G030 Diagnosis missing its label then the Reviewer sends a stale verdict',async t=>{
 await story(t,team(L,D,C),{tests:['failTwo'],council:[null,null,'noConfidence'],reviewer:['reviewsOldVersion']},3,true)
})
