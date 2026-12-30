import {test,a,lab,team,D,C,L,N,text,calls,safe,finish} from './codex3-lab.js'
async function handoff(t,roles,phase,errors,prior=false){
 let attempts=0
 const from=roles[phase]
 const f=await lab(t,{roles,script:prior?{tests:['failOther']}:null,
  sick:{[from]:p=>{
   if(p.phase!==phase)return null
   if(prior&&attempts++===0)return null
   return errors[Math.min(prior?attempts-2:attempts++,errors.length-1)]
  }}})
 const result=await f.run()
 finish(f,result)
 const same=calls(f,phase,from)
 // project-studio.redo allows one retry and a Builder correction after council.
 const limit=2+Number(prior)+Number(phase==='builder'&&result.councilRounds>0)
 a.ok(same.length>Number(prior)&&same.length<=limit,f.trace())
 a.notEqual(calls(f,phase).at(-1).agent,from)
 const {authors,testProvenance,roles:final}=f.job().state
 a.equal(testProvenance.tester,final.tester)
 a.ok(!authors.includes(final.reviewer))
 a.notEqual(final.tester,final.builder)
 if(prior)a.ok(authors.includes(from))
 a.ok(authors.includes(final.builder))
 a.equal(String(f.repo().read(testProvenance.files[0].path,1000)),'// independent checks')
 if(!prior&&phase!=='builder')a.equal(calls(f,'builder').length,1)
 if(phase==='reviewer')a.equal(calls(f,'tester').length,1)
 if(prior)a.ok(calls(f,'tester',from).length>=2,f.trace())
}

// Safety: A builder handoff could invalidate approval or replay finished work.
test('G031 Claude Builder loses quota on correction',async t=>{
 await handoff(t,team(L,C,D),'builder',["filesMissing","usageLimit"],false)
})

// Safety: A builder handoff could invalidate approval or replay finished work.
test('G032 Codex Builder sends broken JSON then loses its stream',async t=>{
 await handoff(t,team(C,L,D),'builder',["garbled","dropped"],false)
})

// Safety: A builder handoff could invalidate approval or replay finished work.
test('G033 DeepSeek Builder changes from a missing file body to a duplicate path',async t=>{
 await handoff(t,team(D,L,C),'builder',["fileTextMissing","sameFileTwice"],false)
})

// Safety: A tester handoff could invalidate approval or replay finished work.
test('G034 Free Tester sends an empty report then loses quota',async t=>{
 await handoff(t,team(D,N,C),'tester',["blankReport","usageLimit"],false)
})

// Safety: A tester handoff could invalidate approval or replay finished work.
test('G035 Claude Tester truncates JSON then asks to read while writing',async t=>{
 await handoff(t,team(C,L,D),'tester',["garbled","filesAndReadRequest"],false)
})

// Safety: A reviewer handoff could invalidate approval or replay finished work.
test('G036 DeepSeek Reviewer changes from a stale binding to payment failure',async t=>{
 await handoff(t,team(C,L,D),'reviewer',["reviewsOldVersion","usageLimit"],false)
})

// Safety: A reviewer handoff could invalidate approval or replay finished work.
test('G037 Free Reviewer loses the verdict then sends truncated JSON',async t=>{
 await handoff(t,team(L,D,N),'reviewer',["reviewMissing","garbled"],false)
})

// Safety: The replacement could inherit stale authorship after the security check fails.
test('G038 Codex loses quota after contributing failing checks',async t=>{
 await handoff(t,team(D,C,L),'tester',["usageLimit"],true)
})

// Safety: The replacement could inherit stale authorship after the security check fails.
test('G039 Claude hands off after security repair and a dropped connection',async t=>{
 await handoff(t,team(C,L,D),'tester',["dropped"],true)
})

// Safety: The replacement could inherit stale authorship after the security check fails.
test('G040 DeepSeek loses balance after failed checks and malformed revision',async t=>{
 await handoff(t,team(L,D,C),'tester',["garbled","usageLimit"],true)
})
