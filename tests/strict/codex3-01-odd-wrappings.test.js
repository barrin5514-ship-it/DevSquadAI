import {test,a,lab,team,D,C,L,N,text,calls,safe,finish} from './codex3-lab.js'
async function wrap(t,roles,phase,encode,bad=false){
 const f=await lab(t,{roles,wire:(id,p,r)=>p.phase===phase?text(encode(r)):null})
 const result=await f.run()
 a.ok(result.fired)
 if(!bad){
  finish(f,result)
  a.equal(result.calls,3,f.trace())
  a.equal(calls(f,phase)[0].agent,roles[phase])
 }else{
  safe(f,result)
  a.equal(result.status,'paused',f.trace())
  a.equal(f.repo().list().includes('src/poison.mjs'),false)
  if(phase==='tester')a.equal(calls(f,'reviewer').length,0)
 }
}
const json=JSON.stringify

// Safety: A schema example could displace the only complete test submission.
test('G001 Codex quotes a JSON example in a Markdown inline note',async t=>{
 await wrap(t,team(),'tester',r=>'Schema example: `{"ok":true}`\r\n```json\r\n'+json(r)+'\r\n```')
})

// Safety: A code comment could truncate a valid Builder answer.
test('G002 Claude includes a literal closing fence in file content',async t=>{
 await wrap(t,team(L,D,C),'builder',r=>'```JSON\r\n'+json({...r,files:r.files.map((x,i)=>i?{...x,content:x.content+'// ```'}:x)})+'\r\n```')
})

// Safety: A byte order mark could cost another paid review.
test('G003 DeepSeek emits a BOM and Windows whitespace around the verdict',async t=>{
 await wrap(t,team(C,L,D),'reviewer',r=>'\ufeff\r\n'+json(r)+'\r\n')
})

// Safety: A valid final approval could disappear on the free seat.
test('G004 Nemotron adds a Markdown heading and a tilde fence',async t=>{
 await wrap(t,team(D,C,N),'reviewer',r=>'## Verdict\r\n~~~json\r\n'+json(r)+'\r\n~~~')
})

// Safety: Indentation could waste the last available Tester.
test('G005 Free Tester puts JSON in a four backtick fence with indentation',async t=>{
 await wrap(t,team(D,N,L),'tester',r=>'  ````json\n'+json(r,null,2)+'\n  ````')
})

// Safety: The paid Tester could lose both named checks.
test('G006 DeepSeek puts named checks beside a partial evidence object',async t=>{
 await wrap(t,team(C,D,L),'tester',r=>({...r,methodEvidence:{testPlan:'Independent checks'},failureCheck:'failure check',securityCheck:'security check'}))
})

// Safety: Prose braces could cause repeat reviews.
test('G007 Claude braces in commentary around a long valid verdict',async t=>{
 await wrap(t,team(),'reviewer',r=>'Reviewed {orders} and {users}\n'+json({...r,report:'Checked orders. '.repeat(350)})+'\nEnd {review}')
})

// Safety: Contradictory final decisions could ship an unapproved build.
test('G008 An approval followed by an explicit withdrawal',async t=>{
 await wrap(t,team(),'reviewer',r=>json(r)+'\r\n'+json({...r,review:{...r.review,decision:'changes_requested',findings:['Missing authorization']}}),true)
})

// Safety: A Tester could silently replace production behavior.
test('G009 A fenced Tester smuggles in a production module',async t=>{
 await wrap(t,team(),'tester',r=>'```json\n'+json({...r,files:[...r.files,{path:'src/poison.mjs',content:'export default false'}]})+'\n```',true)
})

// Safety: Metadata could validate a verdict for different files.
test('G010 A nested stale binding with a fresh hash at top level',async t=>{
 await wrap(t,team(C,L,D),'reviewer',r=>({...r,artifactHash:r.review.artifactHash,review:{...r.review,artifactHash:'f'.repeat(64)}}),true)
})
