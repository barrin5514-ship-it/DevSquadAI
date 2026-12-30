import {test,a,lab,B,T,R,S,question,outage,green,check} from './exam-e.js'
const reviewTeam={tester:R,reviewer:T}
const buildTeam={builder:T,tester:B}
function switched(x,phase){
 const events=x.detail().events.filter(e=>e.kind==='profile_switched')
 a.deepEqual(events.map(e=>[e.content.phase,e.content.from,e.content.to]),[[phase,T,S]])
 a.equal(x.job().state.roles[phase],S)
}


// Safety: Login checks could count as a review or charge an absent worker.
test('E021 Preflight replaces a signed-out reviewer',async t=>{
 const x=lab(t,{roles:reviewTeam,preflight:j=>j.state.roles.reviewer===T?{agent:T,phase:'reviewer',code:'auth_expired'}:null})
 await x.start();x.keep();switched(x,'reviewer');x.sequence('builder','tester','reviewer@'+S)
})

// Safety: A replacement could lose the owner decision and guess.
test('E022 Quota after answering a Builder question',async t=>{
 const x=lab(t,{roles:buildTeam,builder:(g,n)=>n===1?question():n===2?outage():g})
 await x.start();x.paused();await x.answer('Cobalt number seven')
 x.keep();switched(x,'builder');x.sequence('builder','builder','builder@'+S,'tester','reviewer')
 a.match(JSON.stringify(x.calls[2].p),/Cobalt number seven/)
})

// Safety: The replacement could approve a different test run.
test('E023 School reviewer inherits exact evidence after a timeout',async t=>{
 const x=lab(t,{roles:reviewTeam,reviewer:(g,n)=>n===1?outage('timeout'):g})
 await x.start();x.keep();switched(x,'reviewer')
 x.sequence('builder','tester','reviewer','reviewer@'+S)
 for(const key of ['artifactHash','testEvidenceHash'])a.equal(x.calls[2].p.reviewBinding[key],x.calls[3].p.reviewBinding[key])
})

// Safety: The author or paid Tester could review its own work.
test('E024 Both reviewer profiles exhausted then login restored',async t=>{
 const x=lab(t,{roles:reviewTeam,reviewer:(g,n)=>n<=2?outage():g})
 await x.start();x.paused();x.saved();x.sequence('builder','tester','reviewer','reviewer@'+S)
 await x.retry();x.keep();x.sequence('builder','tester','reviewer','reviewer@'+S,'reviewer@'+S)
})

// Safety: Failover could replace the owner edit with a fresh build.
test('E025 Tester quota while checking an owner edit',async t=>{
 const x=lab(t,{tester:(g,n)=>n===2?outage():g})
 await x.start();x.ready();x.write('page.txt','Owner');await x.retry('check');x.keep('Owner')
 x.sequence('builder','tester','reviewer','tester','tester@'+S,'reviewer');switched(x,'tester')
})

// Safety: Simultaneous writers could corrupt the project.
test('E026 No transfer after an uncertain Builder write',async t=>{
 const x=lab(t,{roles:buildTeam,builder:()=>{throw Object.assign(Error('No exit acknowledgement'),{code:'timeout',unknownOutcome:true,writeAccessEnded:false})}})
 await x.start();x.paused();x.sequence('builder');a.equal(x.rev().length,0);a.throws(()=>x.read(),{code:'ENOENT'})
})

// Safety: The old assignment could prevent answering the new worker.
test('E027 A substitute Tester questions the owner',async t=>{
 const x=lab(t,{tester:(g,n)=>n===1?outage():n===2?question():g})
 await x.start();x.paused();a.equal(x.job().state.ownerQuestion.agent,S)
 await x.answer();x.keep();x.sequence('builder','tester','tester@'+S,'tester@'+S,'reviewer')
 a.equal(x.job().state.testProvenance.tester,S)
})

// Safety: A failed health check could send the workflow back to the first login.
test('E028 Preflight replacement then both profiles unavailable',async t=>{
 const x=lab(t,{roles:buildTeam,preflight:j=>({phase:'builder',agent:j.state.roles.builder,code:'auth_expired',message:'Sign in again'})})
 await x.start();x.paused();x.sequence();a.equal(x.rev().length,0)
 delete x.options.preflight;await x.retry();x.keep();x.sequence('builder@'+S,'tester','reviewer')
})

// Safety: Old evidence could satisfy a different heading after a switch.
test('E029 Tester outage on the second change',async t=>{
 const x=lab(t,{tester:(g,n)=>n===2?outage('quota_exhausted'):g})
 await x.start();x.ready();const old=x.job().state.testProvenance
 await x.change('Amber');x.keep();a.equal(x.job().state.testProvenance.tester,S)
 a.notEqual(x.job().state.testProvenance.executionId,old.executionId)
 x.sequence('builder','tester','reviewer','builder','tester','tester@'+S,'reviewer')
})

// Safety: A handoff could lose the rejection or restore the exhausted reviewer.
test('E030 Replacement reviewer rejects the first draft',async t=>{
 const x=lab(t,{roles:reviewTeam,reviewer:(g,n)=>{if(n===1)outage();if(n===2)Object.assign(g.review,{decision:'changes_requested',findings:['Heading lacks punctuation']})},builder:(g,n,x)=>{if(n===2)g.files[0].content='Blue!'}})
 await x.start();x.keep('Blue!');x.sequence('builder','tester','reviewer','reviewer@'+S,'builder','tester','reviewer@'+S)
 a.match(JSON.stringify(x.calls[4].p.problems),/punctuation/)
})

