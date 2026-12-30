import {test,a,lab,team,D,C,L,N,text,calls,finish} from './codex3-lab.js'
import {randomUUID} from 'node:crypto'
import path from 'node:path'
import {sameProgram} from '../../src/services/runtime-lease.js'
import {independentTestFiles,builderFamilies,assertIndependentPhase} from '../../src/services/studio-independence.js'
import {safeFailedReply} from '../../src/services/studio-failure-evidence.js'
import {cleanReport} from '../../src/services/report-cleaning.js'
import {containsWorkspaceCredentials,credentialPlaces} from '../../src/services/studio-privacy.js'
const code=n=>Buffer.from('u:'+randomUUID().slice(0,n)).toString('base64')
// A short padded login can leave the machine in a progress report.
test('K17 five-byte Basic payload in report and failed reply',()=>{
 const value=code(3),msg='Request used Basic '+value
 const exposures=[cleanReport(msg),safeFailedReply({},msg).text].map(x=>x.includes(value))
 a.deepEqual(exposures,[false,false])
})
// A login embedded in a test file can survive the workspace guard.
test('K18 four-byte Basic payload in simulated Tester file',async t=>{
 const value=code(2)
 const f=await lab(t,{wire:(id,p,r)=>{
  if(p.phase!=='tester')return
  r.files[0].content+='\n// Basic '+value
  return text(r)
 }})
 const r=await f.run()
 a.ok(r.ended&&r.fired)
 const file='verification/app.test.mjs'
 a.equal(f.repo().list().includes(file)&&String(f.repo().read(file,1000)).includes(value),false)
})
// A correctly encoded login could appear in shared failure details.
test('K19 mixed-case HTTP authentication scheme',()=>{
 const value=code(15),msg='Used bAsIc '+value
 a.equal(safeFailedReply({},msg).text.includes(value),false)
})
// A legitimate product name can block delivery of the shop catalog.
test('K20 business name whose decoded bytes happen to contain a colon',()=>{
 a.equal(containsWorkspaceCredentials({},'Basic MarketingTraining'),false)
})
// A correction prompt could expose the previous line of a split login.
test('K21 split login next to a second flagged setting',()=>{
 const value=code(17)
 const content='Basic\n'+value+'; password="'+randomUUID()+'"'
 a.ok(containsWorkspaceCredentials({},content))
 a.equal(credentialPlaces({},[{path:'demo.js',content}]).join('').includes(value),false)
})
const job={id:1,state:{roles:team(D,L,N),authors:[D,C]}}
const studio={detail:()=>({events:[{kind:'build_saved',agent:C},{kind:'build_saved',agent:D}]})}
const file={path:'checks/a.test.mjs',content:'import assert from "node:assert"; assert.ok(run());'}
const repo={changes:()=>[{path:file.path,before:'same',after:'same'}]}
const prior={tester:'codex-school',files:[{path:file.path,hash:'same'}]}
const adopt=(old,agent,builders)=>independentTestFiles(repo,[file],agent,'run',old,{builders})
// A former Builder could sign off through a different login.
test('K22 earlier Codex Builder across profiles cannot test or donate checks',()=>{
 const builders=builderFamilies(studio,job)
 a.throws(()=>assertIndependentPhase(studio,job,'tester','codex-school'),/independently/)
 a.throws(()=>adopt(prior,L,builders),/no new/)
})
// Test ownership could be lost through consecutive handovers after a role change.
test('K23 original test author becomes Builder after first adoption',()=>{
 const second=adopt(prior,L,new Set([D]))
 a.equal(second.tester,L)
 a.throws(()=>adopt(second,N,builderFamilies(studio,job)),/no new/)
})
// A stale record could block startup after Windows reuses a PID.
test('K24 Windows recycled PID with spaces in the new executable name',()=>{
 a.equal(sameProgram(8132,()=> '\r\n"Other Utility.exe","8132","Console","1","1,200 K"'),false)
})
// A second backend could start during a race with the process listing.
test('K25 mismatched tasklist row and same program with different casing fail closed',()=>{
 a.ok(sameProgram(8123,()=>'"other.exe","8124"'))
 a.ok(sameProgram(8123,()=>'"'+path.basename(process.execPath).toUpperCase()+'","8123"'))
})
// The owner could pay twice for review after a lost paid answer even when no files changed.
test('K26 lost paid Reviewer then failed free replacement cannot repeat the paid call',async t=>{
 const f=await lab(t,{roles:team(C,L,D),sick:{[D]:'dropped',[N]:'usageLimit'}})
 const r=await f.run()
 a.equal(r.status,'paused',f.trace())
 a.deepEqual(calls(f,'reviewer').map(s=>s.agent),[D,N])
 await f.retry()
 a.equal(calls(f,'reviewer',D).length,1,f.trace())
})

// The next worker could receive the very credential the correction asks it to remove.
test('K27 split login forwarded in the next Tester packet',async t=>{
 const value=code(18)
 let first=true
 const f=await lab(t,{wire:(id,p,r)=>{
  if(!first||p.phase!=='tester')return
  first=false
  r.files[0].content+='\n// Basic\n'+value+'; password="'+randomUUID()+'"'
  return text(r)
 }})
 const result=await f.run()
 a.ok(result.ended&&calls(f,'tester').length>=2)
 a.equal(JSON.stringify(calls(f,'tester')[1].problems).includes(value),false)
})
// The owner could pay to repeat a valid reply with two harmless formatting quirks.
test('K28 prose plus a missing final brace around an otherwise complete paid review',async t=>{
 const f=await lab(t,{roles:team(C,L,D),wire:(id,p,r)=>id===D?text('Review result follows.\n'+JSON.stringify(r).slice(0,-1)):null})
 finish(f,await f.run())
 a.deepEqual(calls(f,'reviewer').map(x=>x.agent),[D])
})
// An ambiguous socket reset could be mistaken for a safe unpaid connection refusal.
test('K29 nested aggregate with a reset among refused connections',async t=>{
 const err=code=>Object.assign(Error(),{code})
 const cause=Object.assign(new AggregateError([err('ECONNREFUSED'),err('ECONNRESET')]),{code:'ECONNREFUSED'})
 const f=await lab(t,{roles:team(C,L,D),backup:false,wire:id=>id===D?{http(){throw new TypeError('fetch failed',{cause})}}:null})
 a.equal((await f.run()).status,'paused')
 a.equal(f.studio().executions.list(f.chatId()).find(e=>e.agent===D).status,'unknown')
 a.ok((await f.retry()).refused)
})
// An outage during review could force a second build or leave the owner stuck.
test('K30 Claude high demand after Codex tests and DeepSeek builds',async t=>{
 const f=await lab(t,{wire:id=>id===L?{cli(child,out){
  out({type:'result',subtype:'success',is_error:true,result:'Temporarily limited due to high demand'})
  child.finish(1)
 }}:null})
 finish(f,await f.run())
 a.deepEqual(f.sent.map(x=>x.agent),[D,C,L,N])
})
