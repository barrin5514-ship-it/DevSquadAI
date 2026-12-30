// Offline simulation. Keep disposable SQLite and project files inside the private copy.
import {test,a,lab,team,D,C,L,N,text,calls,safe,finish} from './codex3-lab.js'
process.env.TEMP=process.env.TMP=process.cwd()

const outages=[
 [D,'empty balance',{kind:'usageLimit'}],
 [C,'usage limit',{kind:'usageLimit'}],
 [L,'signed out',{cli(child){
  child.stderr.emit('data',Buffer.from('Not logged in. Login required.'))
  child.finish(1)
 }}]
]
const seats=['builder','tester','reviewer']
for(const [index,phase] of seats.entries()){
 test(`A${index+1} a ${phase} losing credit, usage or login must be replaced and finish`,async t=>{
  for(const [agent,reason,fault] of outages){
   const order=[D,C,L].filter(x=>x!==agent)
   order.splice(index,0,agent)
   const f=await lab(t,{roles:team(...order),wire:id=>id===agent?fault:null})
   const r=await f.run()
   a.ok(calls(f,phase,agent).length && r.fired,reason)
   finish(f,r)
   a.notEqual(calls(f,phase).at(-1).agent,agent)
  }
 })
}
for(const [i,[agent,reason,fault]] of outages.entries()){
 for(const [j,phase] of ['council_diagnosis','council_synthesis'].entries()){
  test(`A${4+i+3*j} ${agent} ${reason} during ${phase} must still allow repair and independent approval`,async t=>{
   let down=false
   const roles=j?team(...[D,C,L].filter(id=>id!==agent),agent):team()
   const f=await lab(t,{roles,script:{tests:['fail']},wire(id,p){
    if(id!==agent)return
    if(p.phase===phase)down=true
    if(down)return fault
   }})
   const r=await f.run()
   a.ok(down,f.trace())
   finish(f,r)
   a.ok(calls(f,'builder').some(c=>c.problems?.join(' ').includes('Return one complete valid reply.')),f.trace())
  })
 }
}
test('A10 two exhausted reviewers must pause with a reason and Retry must finish without rebuilding',async t=>{
 const f=await lab(t,{sick:{[L]:'usageLimit',[N]:'usageLimit'}})
 const r=await f.run()
 safe(f,r)
 for(const id of [L,N])a.ok(calls(f,'reviewer',id).length,f.trace())
 a.equal(r.status,'paused')
 const before=calls(f,'builder').length
 finish(f,await f.retry())
 a.equal(calls(f,'builder').length,before)
 a.match(r.alert,/limit|usage|credit|balance|quota|payment|independent|no .*available/i)
})
