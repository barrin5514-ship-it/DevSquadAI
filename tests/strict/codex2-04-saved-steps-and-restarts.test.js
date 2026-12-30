import {test,a,lab,B,T,R,S,question,outage,green,check} from './exam-e.js'
function planned(t,interrupt,other={}){
 return lab(t,{goal:'Build a complete new full-stack shop web app with a database, staff sign-in, server API and order reports. Use plain Node, no packages.',
 builder(g,n,x,p){
 const i=p.plan?.index||1
 const reply=interrupt?.(i,n,x)
 if(reply)return reply
 if(i===1)Object.assign(g.methodEvidence,{requirements:['Heading and two reports'],acceptanceCriteria:['Reports open'],steps:['Heading','Sales report','Orders report'],blueprint:['page.txt','Sales.txt','Orders.txt'].map((file,k)=>({file,step:k+1,provides:[],purpose:'Shop text'}))})
 else {g.methodEvidence=null;g.files=[{path:i===2?'Sales.txt':'Orders.txt',content:'Report '+i+'\r\n'}]}
 },...other})
}
function complete(x,indices){
 x.keep()
 a.deepEqual(x.calls.filter(c=>c.phase==='builder').map(c=>c.p.plan?.index||1),indices)
 a.equal(x.job().state.plan.complete,true)
 for(const [file,i] of [['Sales.txt',2],['Orders.txt',3]]){
 a.equal(x.read(file),'Report '+i+'\r\n');a.equal(x.rev(file).length,1)
 a.equal(x.rev(file)[0].next_content,x.read(file))}
 a.equal(x.rev().length,1)
}
const trip=['builder','tester','reviewer']


// Safety: An answered checkpoint could be billed twice.
test('E031 Second item question survives restart',async t=>{
 const x=planned(t,(i,n)=>n===2?question():null)
 await x.start();x.paused();x.saved();const item=x.job().state.plan.items[0]
 await x.restart();await x.answer();complete(x,[1,2,2,3])
 a.deepEqual(x.job().state.plan.items[0],item);x.sequence('builder','builder','builder',...trip)
})

// Safety: The final late patch could be saved or earlier steps replayed.
test('E032 Stop during final item and reopen',async t=>{
 const x=planned(t,(i,n,x)=>{if(n===3)x.s.stop(x.id)})
 await x.start();a.equal(x.job().status,'stopped');a.equal(x.rev('Orders.txt').length,0)
 await x.restart();await x.retry();complete(x,[1,2,3,3]);x.sequence('builder','builder','builder',...trip)
})

// Safety: A stale answer could resume on a changed workspace.
test('E033 Edit a saved report during an owner question',async t=>{
 const x=planned(t,(i,n)=>n===3?question():null)
 await x.start();x.paused();await x.restart();x.write('Sales.txt','Manual')
 await a.rejects(x.answer());a.equal(x.read('Sales.txt'),'Manual');x.paused();x.sequence('builder','builder','builder')
 x.write('Sales.txt',x.rev('Sales.txt')[0].next_content);await x.answer();complete(x,[1,2,3,3])
})

// Safety: A restart could discard three finished Builder steps.
test('E034 Tester question after a completed plan',async t=>{
 const x=planned(t,null,{tester:(g,n)=>n===1?question():g})
 await x.start();x.paused();await x.restart();await x.answer()
 complete(x,[1,2,3]);x.sequence('builder','builder','builder','tester','tester','reviewer')
})

// Safety: Replacing a Builder could reset plan progress.
test('E035 Quota on the last item then restart',async t=>{
 const x=planned(t,(i,n)=>{if(n===3)outage()},{roles:{builder:T,tester:B},off:[S]})
 await x.start();x.paused();x.saved();await x.restart();await x.retry()
 complete(x,[1,2,3,3]);x.sequence('builder','builder','builder',...trip)
})

// Safety: Saved test evidence could be detached from its approval.
test('E036 Reopen after a reviewer asks for confirmation',async t=>{
 const x=lab(t,{reviewer:(g,n)=>n===1?question():g})
 await x.start();x.paused();const tests=x.job().state.tests
 await x.restart();await x.answer();x.keep();a.deepEqual(x.job().state.tests,tests);x.sequence(...trip,'reviewer')
})

// Safety: An old tab could approve the wrong decision.
test('E037 Answer from yesterday arrives during a different question',async t=>{
 const x=lab(t,{builder:(g,n)=>n===1?question():g,tester:(g,n)=>n===1?question('Which browser?','For compatibility.'):g})
 await x.start();const stale=x.job().state.ownerQuestion.id
 await x.answer();x.paused();await x.restart()
 a.throws(()=>x.s.answerQuestion(x.id,{questionId:stale,answer:'Green'}))
 await x.answer('Firefox');x.keep();x.sequence('builder','builder','tester','tester','reviewer')
 a.match(JSON.stringify(x.calls[3].p.ownerAnswer),/Firefox/)
})

// Safety: A duplicate selection could consume the only valid answer.
test('E038 Multiple choice survives restart and invalid resubmission',async t=>{
 const q=question();Object.assign(q.ownerQuestion,{type:'multiple',choices:['Blue','Green','Red']})
 const x=lab(t,{builder:(g,n)=>n===1?q:g})
 await x.start();x.paused();await x.restart()
 const send=selections=>x.s.answerQuestion(x.id,{questionId:x.job().state.ownerQuestion.id,selections})
 a.throws(()=>send(['Blue','Blue']));send(['Green','Blue']);await x.settle();x.keep();x.sequence('builder',...trip)
 a.deepEqual(x.calls[1].p.ownerAnswer.selections,['Green','Blue'])
})

// Safety: Restoring the runner could repeat paid implementation work.
test('E039 Runner unavailable after saved plan',async t=>{
 let first=true
 const x=planned(t,null,{runner:(g,o)=>{if(!o.builderSmoke&&first){first=false;return {executed:false,passed:false,count:0,summary:'Runner offline'}}}})
 await x.start();x.paused();await x.restart();await x.retry()
 complete(x,[1,2,3]);a.equal(x.runs.filter(o=>!o.builderSmoke).length,2)
 a.equal(x.calls.filter(c=>c.phase==='reviewer').length,1)
})

// Safety: Old approval could cover a different middle checkpoint.
test('E040 Reopen a finished plan after changing only its second report',async t=>{
 const x=planned(t)
 await x.start();x.ready();await x.restart();x.write('Sales.txt','Adjusted')
 a.throws(()=>x.s.accept(x.id));await x.retry('check');x.keep()
 a.equal(x.read('Sales.txt'),'Adjusted');a.equal(x.rev('Sales.txt').at(-1).next_content,'Adjusted')
 x.sequence('builder','builder',...trip,'tester','reviewer')
})

