import {test,a,lab,B,T,R,S,question,outage,green,check} from './exam-e.js'
const trip=['builder','tester','reviewer']
const suite=body=>`import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const heading=fs.readFileSync(new URL('../page.txt',import.meta.url),'utf8')
test('main',()=>{})
test('failure',()=>{ ${body} })
test('security',()=>{})
`
const valid="assert.equal(heading,'Blue')"
function rejected(x){
 x.saved()
 if(x.job().status==='awaiting_owner'){
  a.ok(x.runs.some(o=>!o.builderSmoke))
  a.equal(x.read(check),x.rev(check).at(-1).next_content)
  a.equal(x.job().state.tests.passed,true)
 }
 if(x.job().status==='awaiting_owner')a.throws(()=>x.s.accept(x.id),'Accepted invalid evidence: '+x.trace())
 else x.paused()
 x.saved()
}
async function hollow(t,body){
 const x=lab(t,{tester:g=>{g.files[0].content=suite(body)}})
 await x.start();rejected(x)
 a.equal(x.calls.filter(c=>c.phase==='builder').length,1)
}
const independent=valid+"; assert.notEqual(heading,'')"
function wrong(t,edit){
 return lab(t,{tester:(g,n)=>{g.files[0].content=suite(n===1?"assert.equal(heading,'Red')":independent)},
 runner:(g,o,x)=>{if(!o.builderSmoke&&x.read(check).includes("'Red'")&&!x.read(check).includes('return;'))return {...g,passed:false,exitCode:1,failed:1,summary:'Wrong heading',failures:['Expected Red, got Blue'],names:g.names.map(v=>({...v,passed:v.name!=='failure'}))}},
 builder:(g,n)=>{if(n>1){g.report='The owner explicitly requested Blue. The independent test mistakenly expects Red.';g.files=[{path:check,content:suite(edit)}]}}})
}


// Safety: Test labels alone could earn release without checking the page.
test('E041 Three named empty callbacks',async t=>{
 await hollow(t,'')
})

// Safety: The suite could pass for any heading.
test('E042 A tautology dressed as a failure case',async t=>{
 await hollow(t,'assert.equal(heading,heading)')
})

// Safety: Dead code could masquerade as a verified failure path.
test('E043 The only assertion is unreachable',async t=>{
 await hollow(t,'return; '+valid)
})

// Safety: A failing test could be displayed as green.
test('E044 The only assertion is swallowed',async t=>{
 await hollow(t,"try { assert.equal(heading,'Red') } catch {}")
})

// Safety: An omitted check could be credited from a skipped TAP line.
test('E045 A TAP skip appears only in captured output',async t=>{
 // Keep the source-level skip and exercise a runtime skip that passes source validation.
 const skipped=suite('').replace("test('failure'","test.skip('failure'")
 for(const source of [skipped,suite(valid)]){
  const x=lab(t,{tester:g=>{g.files[0].content=source;g.methodEvidence.failureCheck='failure # SKIP'},
  runner:(g,o)=>{if(!o.builderSmoke){g.names.splice(1,1);g.skipped=1;g.outputExcerpt=[{stdout:'ok 2 - failure # SKIP\r\n',stderr:''}]}}})
  await x.start()
  if(source!==skipped)a.ok(x.runs.some(o=>!o.builderSmoke),'Runtime skip never reached the independent runner')
  rejected(x)
 }
})

// Safety: A contradictory parser summary could hide the only failure case.
test('E046 Named check explicitly failed despite green aggregate',async t=>{
 const x=lab(t,{tester:g=>{g.files[0].content=suite("assert.equal(heading,'Red')")},runner:(g,o)=>{if(!o.builderSmoke)g.names[1].passed=false}})
 await x.start();rejected(x)
})

// Safety: A stale runner reply could certify untested bytes.
test('E047 Runner binds green results to another revision',async t=>{
 let previous
 const x=lab(t,{tester:(g,n,x)=>{previous=x.s.root(x.job().project_id).fingerprint();g.files[0].content=suite(valid)},runner:(g,o)=>{if(!o.builderSmoke)g.revisionHash=previous}})
 await x.start();a.notEqual(previous,x.s.root(x.job().project_id).fingerprint());rejected(x)
})

// Safety: Retry could ignore consent and repeatedly request the same exception.
test('E048 Owner confirms the test was wrong',async t=>{
 const x=wrong(t,valid)
 await x.start();x.paused();x.saved();a.match(x.read(check),/'Red'/)
 a.equal(x.job().state.checkRefused,'owner')
 await x.retry();x.keep();a.equal(x.read(check),suite(independent));a.equal(x.rev().length,1)
 x.sequence('builder','tester','builder','builder',...trip)
})

// Safety: A test-only repair could bypass the owner decision.
test('E049 Builder disables a failing assertion using an early return',async t=>{
 const x=wrong(t,"return; assert.equal(heading,'Red')")
 await x.start();x.saved();a.ok(!x.rev(check).some(r=>r.next_content.includes('return;')),'Saved disabled check before owner consent: '+x.trace());x.paused()
 x.sequence('builder','tester','builder','builder')
})

// Safety: Unchanged Builder checks could inflate independent coverage.
test('E050 Tester supplies the Builder smoke file plus a real suite',async t=>{
 const x=lab(t,{tester:g=>{g.files.push({path:'smoke.test.mjs',content:'// smoke Blue'});g.files[0].content=suite(valid)}})
 await x.start();x.keep();x.sequence(...trip)
 a.deepEqual(x.job().state.testProvenance.files.map(f=>f.path),[check])
 a.deepEqual(x.runs.find(o=>!o.builderSmoke).testFiles,[check])
})

