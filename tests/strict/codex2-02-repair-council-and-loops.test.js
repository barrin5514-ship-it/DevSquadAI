import {test,a,lab,B,T,R,S,question,outage,green,check} from './exam-e.js'
const trip=['builder','tester','reviewer'],votes=['council_diagnosis@'+T,'council_diagnosis@'+B],meeting=[...votes,'council_synthesis@'+B]
function reject(g,...findings){return {...g,review:{...g.review,decision:'changes_requested',findings}}}
const council=(t,o={})=>lab(t,{roles:{builder:R,reviewer:B},council:true,
 builder:(g,n)=>{if(n===1)g.files[0].content='Red'},
 reviewer:(g,n)=>n===1?reject(g,'Wrong heading colour'):g,...o})
const results=x=>x.detail().events.filter(e=>e.kind==='repair_council_result').map(e=>e.content)
function noRepair(x){x.saved('Red');a.equal(x.rev().length,1);a.throws(()=>x.s.accept(x.id))}


// Safety: A stopped vote could still pay for synthesis.
test('E011 Stop inside second diagnosis',async t=>{
 const x=council(t,{council_diagnosis:(g,n,x)=>{if(n===2)x.s.stop(x.id)}})
 await x.start();noRepair(x);a.equal(x.job().status,'stopped');x.sequence(...trip,...votes)
})

// Safety: A late plan could restart the paid Builder.
test('E012 Stop as synthesis returns agreement',async t=>{
 const x=council(t,{council_synthesis:(g,n,x)=>{x.s.stop(x.id)}})
 await x.start();noRepair(x);a.equal(x.job().status,'stopped');x.sequence(...trip,...meeting)
})

// Safety: A stale diagnosis could overwrite a hand edit.
test('E013 Owner changes heading while votes arrive',async t=>{
 const x=council(t,{council_diagnosis:(g,n,x)=>{if(n===2)x.write('page.txt','Owner')}})
 await x.start();x.paused();a.equal(x.read(),'Owner');a.equal(x.rev().at(-1).next_content,'Red')
 a.ok(x.calls.length>=5&&x.calls.length<=6);x.sequence(...trip,...meeting.slice(0,x.calls.length-3))
})

// Safety: A plan for obsolete evidence could launch a paid correction.
test('E014 Test file changes during synthesis',async t=>{
 const x=council(t,{council_synthesis:(g,n,x)=>{x.write(check,'// newly edited')}})
 await x.start();x.paused();noRepair(x);a.equal(x.read(check),'// newly edited');x.sequence(...trip,...meeting)
})

// Safety: An unconfirmed worker could overlap a paid repair.
test('E015 Unknown diagnosis outcome',async t=>{
 const x=council(t,{council_diagnosis:(g,n)=>{if(n===2)throw Object.assign(Error('Stream lost'),{code:'connection_error',unknownOutcome:true})}})
 await x.start();x.paused();noRepair(x);x.sequence(...trip,...votes)
})

// Safety: A missing vote could be recorded as approval or waste another meeting.
test('E016 Prose instead of synthesis followed by a valid correction',async t=>{
 const x=council(t,{council_synthesis:()=>({report:'I think blue would work.',files:[]})})
 await x.start();x.keep();x.sequence(...trip,...meeting,...trip)
 a.equal(results(x).length,1);a.notEqual(results(x)[0].outcome,'agreed')
})

// Safety: A second fault could be hidden by the first approval.
test('E017 Agreed repair breaks an independent check',async t=>{
 let runs=0
 const x=council(t,{runner:(g,o)=>{if(!o.builderSmoke&&++runs===2)return {...g,passed:false,failed:1,exitCode:1,summary:'security failed',failures:['security: unsafe heading'],names:g.names.map(v=>({...v,passed:v.name!=='security'}))}},
 builder:(g,n)=>{g.files[0].content=['Red','Blue<script>','Blue'][n-1]}})
 await x.start();x.keep();a.equal(runs,3)
 x.sequence(...trip,...meeting,'builder','tester',...meeting,...trip)
 a.deepEqual(x.rev().map(r=>r.next_content),['Red','Blue<script>','Blue'])
})

// Safety: Unrelated new findings could reset the repair brake forever.
test('E018 One unchanged finding buried among shifting symptoms',async t=>{
 const x=lab(t,{reviewer:(g,n)=>n<=5?reject(g,'Heading missing','Trace '+n):g})
 await x.start();x.paused();x.saved();x.sequence(...Array(4).fill(trip).flat())
 delete x.options.reviewer;await x.retry();x.keep()
})

// Safety: Rephrasing a defect could fund endless identical plans.
test('E019 Same diagnosis behind four different verdicts',async t=>{
 const x=council(t,{reviewer:(g,n)=>n<=4?reject(g,['Red heading','Wrong colour','Expected blue','Still crimson'][n-1]):g})
 await x.start();x.paused();x.saved()
 a.equal(results(x).at(-1).outcome,'repeated_cause')
 x.sequence(...Array(4).fill([...trip,...meeting]).flat())
})

// Safety: Answering could rerun the council or lose its plan.
test('E020 Question in the agreed correction',async t=>{
 const x=council(t,{builder:(g,n)=>{if(n===1)g.files[0].content='Red';if(n===2)return question()}})
 await x.start();x.paused();noRepair(x);await x.answer();x.keep()
 x.sequence(...trip,...meeting,'builder',...trip)
 a.equal(results(x).length,1);a.match(JSON.stringify(x.calls[7].p),/Use blue/i)
})

