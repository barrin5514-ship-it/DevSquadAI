import {test,a,lab,B,T,R,S,question,outage,green,check} from './exam-e.js'
const read={files:[],report:'I need to see the heading.',contextRequests:[{operation:'read',path:'page.txt'}]}
const normal=['builder','tester','reviewer']
async function recover(x){
 if(x.job().status==='paused'){x.paused();await x.retry()}
 x.keep()
}

// Safety: A replacement can silently drop the requested check.
test('E001 Tester asks for context then loses quota',async t=>{
 const x=lab(t,{tester:(g,n)=>n===1?read:n===2?outage():g})
 await x.start();x.keep()
 x.sequence('builder','tester','tester','tester@'+S,'reviewer')
})

// Safety: Read turns can consume paid calls without a verdict.
test('E002 Reviewer repeatedly reads the same file',async t=>{
 const x=lab(t,{reviewer:()=>read})
 await x.start();x.paused();x.saved()
 const n=x.calls.length
 a.ok(n>3&&n<=2+1+x.job().state.runApproval.projectContextRounds)
 delete x.options.reviewer
 await recover(x)
 x.sequence('builder','tester',...Array(n-1).fill('reviewer'))
})

// Safety: A speculative patch could land before the worker has read the page.
test('E003 Mixed read and replacement during testing',async t=>{
 const x=lab(t,{tester:(g,n)=>n===1?{...read,files:[{path:check,content:'// speculative'}]}:g})
 await x.start();await recover(x)
 a.ok(!x.rev(check).some(r=>r.next_content==='// speculative'))
 x.sequence('builder','tester','tester','reviewer')
})

// Safety: A verbose report could truncate saved work.
test('E004 Long incorrect completion claim with intact Windows text',async t=>{
 const x=lab(t,{builder:g=>({...g,report:'No edits were needed. '.repeat(390),files:[...g.files,{path:'Notes.TXT',content:'First\r\nSecond\r\n'}]})})
 await x.start();x.keep();x.sequence(...normal)
 a.equal(x.read('Notes.TXT'),'First\r\nSecond\r\n')
 a.equal(x.rev('Notes.TXT')[0].next_content,x.read('Notes.TXT'))
})

// Safety: A Windows test could be counted twice or charged to the Builder.
test('E005 Backslash test path followed by a canonical correction',async t=>{
 const x=lab(t,{tester:(g,n)=>{if(n===1)g.files[0].path='verification\\page.test.mjs'}})
 await x.start();await recover(x)
 a.equal(x.rev(check).length,1)
 x.sequence('builder',...Array(x.calls.length===3?1:2).fill('tester'),'reviewer')
})

// Safety: An untested edit could slip into a reviewed delivery.
test('E006 A reviewer sends a patch alongside approval',async t=>{
 const x=lab(t,{reviewer:(g,n)=>{if(n===1)g.files=[{path:'page.txt',content:'Red'}]}})
 await x.start();await recover(x)
 x.sequence(...normal,'reviewer');a.equal(x.rev().length,1)
})

// Safety: Two different reply errors could send finished code back for repair.
test('E007 Two corrupt verdicts before a bound approval',async t=>{
 const x=lab(t,{reviewer:(g,n)=>{if(n===1)g.review=null;if(n===2)g.review.testEvidenceHash='0'.repeat(64)}})
 await x.start()
 for(let i=0;i<2&&x.job().status==='paused';i++){x.paused();await x.retry()}
 x.keep();x.sequence(...normal,'reviewer','reviewer')
})

// Safety: A worker could block on a choice already supplied.
test('E008 Owner answers once despite a paraphrased repeat',async t=>{
 const x=lab(t,{builder:(g,n)=>n===1?question():n===2?question('Which accent colour?','Please confirm the accent for this page.'):g})
 await x.start();x.paused();await x.answer()
 a.ok(!x.job().state.ownerQuestion,'Repeated answered question')
 await recover(x);x.sequence('builder','builder',...normal)
})

// Safety: The owner could accept partial tests left behind by an interrupted answer.
test('E009 Tester sends an unfinished suite with a question',async t=>{
 const x=lab(t,{tester:(g,n)=>n===1?{...question(),files:[{path:check,content:'test('}]}:g})
 await x.start();await recover(x)
 a.equal(x.rev(check).length,1);x.sequence('builder','tester','tester','reviewer')
})

// Safety: A late approval could reopen stopped work.
test('E010 Stop while the Reviewer is reading extra context',async t=>{
 const x=lab(t,{reviewer:(g,n,x)=>{if(n===1)return read;x.s.stop(x.id)}})
 await x.start();a.equal(x.job().status,'stopped');x.saved();a.throws(()=>x.s.accept(x.id))
 x.sequence(...normal,'reviewer');a.ok(!x.job().state.review)
})

