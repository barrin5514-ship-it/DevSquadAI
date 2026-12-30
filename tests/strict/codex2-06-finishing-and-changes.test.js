import {test,a,lab,B,T,R,S,question,outage,green,check} from './exam-e.js'
const trip=['builder','tester','reviewer']
async function first(t,o={}){
 const x=lab(t,o);await x.start();x.ready()
 return x
}
function undo(x,revision=x.rev().at(-1)){
 x.s.rollback(x.id,{revisionId:revision.id,confirm:true})
 a.equal(x.job().state.lastRollback.revisionId,revision.id)
 a.throws(()=>x.s.accept(x.id))
}
function history(x,...values){a.deepEqual(x.rev().map(r=>r.next_content),values)}


// Safety: An old review could be shown for the latest request.
test('E051 Keep the second change after reopening',async t=>{
 const x=await first(t);await x.change('Green');x.ready();const approval=x.job().state.review
 await x.restart();await x.change('Gold');x.keep()
 a.notEqual(x.job().state.review.artifactHash,approval.artifactHash)
 history(x,'Blue','Green','Gold');x.sequence(...trip,...trip,...trip)
 a.match(x.calls[6].p.goal,/Gold/)
})

// Safety: Rolling back two similar versions could lose the first change.
test('E052 Undo only the second change and check the first',async t=>{
 const x=await first(t);await x.change('Aqua');await x.change('Teal');x.ready()
 undo(x);a.equal(x.read(),'Aqua');x.value='Aqua';await x.retry('check');x.keep()
 history(x,'Blue','Aqua','Teal','Aqua');x.sequence(...trip,...trip,...trip,'tester','reviewer')
})

// Safety: An old tab could undo a newer approved change with identical text.
test('E053 An old Undo after the same bytes return',async t=>{
 const x=await first(t);await x.change('Gold');const old=x.rev().at(-1)
 await x.change('Pink');await x.change('Gold');x.ready()
 try{x.s.rollback(x.id,{revisionId:old.id,confirm:true})}catch(error){a.ok(error.message)}
 a.equal(x.read(),'Gold','Old Undo replaced the latest Gold with Blue')
 x.keep();history(x,'Blue','Gold','Pink','Gold');x.sequence(...trip,...trip,...trip,...trip)
})

// Safety: Undo history could restore the discarded request over a new one.
test('E054 Undo then request a different change',async t=>{
 const x=await first(t);await x.change('Teal');undo(x)
 await x.change('Coral');x.keep()
 a.equal(x.rev().at(-1).previous_content,'Blue');x.sequence(...trip,...trip,...trip)
})

// Safety: A stale question could survive a replacement request.
test('E055 Rebuild from a paused change with a new prompt',async t=>{
 const x=await first(t,{builder:(g,n)=>n===2?question():g})
 await x.change('Amber');x.paused();x.saved('Blue');const q=x.job().state.ownerQuestion
 x.value='Pearl';await x.retry('rebuild',{prompt:'Change the heading to Pearl.'})
 x.ready();a.ok(!x.detail().state.ownerQuestion,'Superseded question is still current')
 a.throws(()=>x.s.answerQuestion(x.id,{questionId:q.id,answer:'Amber'}))
 x.keep();x.sequence(...trip,'builder',...trip);history(x,'Blue','Pearl')
})

// Safety: Rebuild could reuse a stopped test result.
test('E056 Stop a change during testing then rebuild',async t=>{
 const x=await first(t,{tester:(g,n,x)=>{if(n===2)x.s.stop(x.id)}})
 await x.change('Silver');a.equal(x.job().status,'stopped');x.saved()
 await x.restart();await x.retry('rebuild');x.keep()
 a.match(x.calls[5].p.goal,/Silver/);x.sequence(...trip,'builder','tester',...trip)
 a.equal(x.rev()[0].next_content,'Blue')
 a.equal(x.rev().at(-1).next_content,'Silver')
 a.equal(x.read(check),'// independent 3 Silver')
 a.equal(x.runs.filter(o=>!o.builderSmoke).length,2)
})

// Safety: A delayed duplicate could overwrite the final heading.
test('E057 Replaying the first change after the second completes',async t=>{
 const x=await first(t);const requestId=crypto.randomUUID()
 await x.change('Orange',{requestId});await x.change('Violet')
 await x.retry('new',{requestId,prompt:'Change the heading to Orange.'})
 x.keep();history(x,'Blue','Orange','Violet');x.sequence(...trip,...trip,...trip)
})

// Safety: An approval could omit newly added owner files.
test('E058 Keep after a late unrelated file edit and recheck',async t=>{
 const x=await first(t);await x.change('Rose');x.ready();x.write('Rates.txt','12\r\n')
 a.throws(()=>x.s.accept(x.id));await x.retry('check');x.keep()
 a.equal(x.read('Rates.txt'),'12\r\n');a.equal(x.rev('Rates.txt').at(-1).next_content,'12\r\n')
 x.sequence(...trip,...trip,'tester','reviewer')
})

// Safety: Answering could resurrect discarded work.
test('E059 Undo a change while the next change is waiting for input',async t=>{
 const x=await first(t,{builder:(g,n)=>n===3?question():g})
 await x.change('Rose');await x.change('Sky');x.paused();undo(x);a.equal(x.read(),'Blue')
 await a.rejects(x.answer());await x.retry('rebuild',{prompt:'Change heading to Sky.'})
 x.keep();x.sequence(...trip,...trip,'builder',...trip);a.equal(x.rev().at(-1).previous_content,'Blue')
})

// Safety: Actions from another tab could reopen accepted work.
test('E060 A kept change survives delayed Undo and rebuild presses',async t=>{
 const x=await first(t);await x.change('Mint');const rev=x.rev().at(-1)
 x.keep();await x.restart()
 a.throws(()=>x.s.rollback(x.id,{revisionId:rev.id,confirm:true}))
 await a.rejects(x.retry('rebuild'));await a.rejects(x.change('Gray'))
 a.equal(x.job().status,'accepted');x.saved('Mint');history(x,'Blue','Mint');x.sequence(...trip,...trip)
})

