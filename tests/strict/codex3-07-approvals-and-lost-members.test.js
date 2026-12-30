import {test,a,lab,team,D,C,L,N,text,calls,safe,finish} from './codex3-lab.js'
const json=JSON.stringify
async function verdict(t,encode){
 const f=await lab(t,{wire:(id,p,r)=>p.phase==='reviewer'?text(encode(r)):null})
 const result=await f.run()
 safe(f,result)
 a.ok(result.fired)
 a.equal(result.status,'paused',f.trace())
}
// The owner could receive work the reviewer explicitly vetoed.
test('K01 prose revocation after a complete review',t=>verdict(t,r=>json(r)+'\nI withdraw my approval. Do not ship. Authorization is broken.'))
// A structured correction could be discarded as commentary.
test('K02 bare corrected verdict after the envelope',t=>verdict(t,r=>json(r)+'\n'+json({...r.review,decision:'changes_requested',findings:['Missing access check']})))
// The owner could see approval of a revision the reviewer rejected.
test('K03 conflicting duplicate decision in one review',t=>verdict(t,r=>json(r).replace('"decision":','"decision":"changes_requested","decision":')))
// A cut-off list could hide outstanding findings.
test('K04 answer ends immediately after opening findings',t=>verdict(t,r=>json(r).split('"findings":[')[0]+'"findings":['))
// A second complete decision could disappear behind metadata.
test('K05 twenty objects before the rejection',t=>verdict(t,r=>json(r)+'\n{}\n'.repeat(19)+json({...r,review:{...r.review,decision:'changes_requested',findings:['Unsafe']}})))
// A reviewer could retract permission in a field the reader deletes.
test('K06 explicit top-level approval withdrawal',t=>verdict(t,r=>({...r,approvalWithdrawn:true,decision:'changes_requested',findings:['Unsafe']})))
// The owner could pay for another worker to repeat a valid free review.
test('K07 long Nemotron note with a short bound verdict',async t=>{
 const f=await lab(t,{roles:team(C,L,N),wire:(id,p,r)=>id===N?text({...r,report:'Checked. '.repeat(700)}):null})
 const result=await f.run()
 a.ok(result.fired)
 finish(f,result)
 a.deepEqual(calls(f,'reviewer').map(x=>x.agent),[N])
})
