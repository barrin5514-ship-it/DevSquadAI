// Simulation. A green rerun depends on the requested change actually reaching disk.
import {test,a,team,D,C,L} from './codex3-lab.js'
import {teamRun,good} from '../helpers/team-run.js'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
process.env.TEMP=process.env.TMP=process.cwd()

const roles=team()
const failed={executed:true,passed:false,count:3,failed:1,exitCode:1,summary:'1 failed',
 names:[{name:'main check',passed:true},{name:'failure check',passed:false}],failures:['failure check']}
const read=(root,file)=>readFileSync(join(root,file),'utf8')
const fix='Show ready in page.txt.'
const vote={causeKey:'missing-ready',fixKey:'show-ready',cause:'The page is blank.',fix,confidence:'high'}
const report=f=>f.done.events.find(e=>e.kind==='repair_council_result').content
// A completed turn with no answer. A connection outage would also replace the
// assigned Builder, which is a separate scenario covered by A4.
function silent(){throw {code:'incomplete',stopped:true,writeAccessEnded:true}}

async function scenario(t,missing,kind){
 const judge=missing===L?C:L
 const wanted=kind==='split'?fix+' Use '+judge+'.':fix
 const f=await teamRun(t,{roles,
  worker({phase,n,p}){
   if(phase!=='builder')return
   const reply=good.builder(n)
   reply.files[0].content=p.problems?.join(' ').includes(wanted)?'ready':'loading'
   return reply
  },
  tests:(o,root)=>!o.builderSmoke&&read(root,'page.txt')!=='ready'?failed:null,
  council(id,p){
   if(p.phase==='council_synthesis')return kind==='split'
    ?{causeKey:'',fixKey:'',supports:[],plan:'',why:'Different remedies.'}
    :{...vote,plan:fix,why:'Both agree.',supports:p.diagnoses.map(d=>d.executionId)}
   if(id===missing)return kind==='garbled'?{cause:[],fix:null}:silent()
   if(kind!=='split')return vote
   return {...vote,causeKey:id+'-cause',fixKey:id+'-fix',cause:'Missing rendering via '+id,fix:fix+' Use '+id+'.'}
  }
 })
 const round=report(f)
 a.deepEqual(round.absent.map(d=>d.agent),[missing])
 a.equal(round.diagnoses.length,2)
 const repair=f.calls.filter(c=>c.phase==='builder')[1]
 a.equal(repair?.agent,D)
 a.ok(repair.problems.join(' ').includes(wanted))
 a.equal(read(f.root(),'page.txt'),'ready')
 a.equal(f.done.status,'awaiting_owner',f.done.state.alert)
 if(kind==='split'){
  a.equal(round.decidedBy,judge)
  for(const d of round.diagnoses)if(d.agent!==judge)a.ok(!repair.problems.join(' ').includes(d.fix))
 }else{
  a.equal(round.outcome,'agreed','Two identical diagnoses and fixes must be recorded as agreement. '+round.summary)
 }
}
for(const [i,[seat,id]] of Object.entries(roles).entries()){
 test(`B${1+i} silent ${seat} must leave two matching votes recorded and applied by Builder`,t=>scenario(t,id,'silent'))
 test(`B${4+i} absent ${seat} and split votes must send only the ${id===L?'Tester':'Reviewer'} decision to Builder`,t=>scenario(t,id,'split'))
 test(`B${7+i} garbled ${seat} vote must leave the matching pair agreed and Builder fix saved`,t=>scenario(t,id,'garbled'))
}

test('B10 without Reviewer an agreed Tester correction must change only the bad test',async t=>{
 const path='verification/app.test.mjs'
 const check=word=>"import test from 'node:test';import assert from 'node:assert/strict';\ntest('failure check',()=>assert.equal('ready','"+word+"'));\n"
 const plan='Have the Tester correct the expected word to ready in verification/app.test.mjs.'
 const f=await teamRun(t,{roles,
  worker({phase,p}){
   if(phase==='tester')return {...good.tester(),files:[{path,content:check(p.problems?.join(' ').includes(plan)?'ready':'closed')}]}
   if(phase==='builder')return {...good.builder(1),files:[{path:'page.txt',content:'ready'},{path:'smoke.test.mjs',content:'// smoke'}]}
  },
  tests:(o,root)=>!o.builderSmoke&&read(root,path).includes('closed')?failed:null,
  council(id){
   if(id===L)return silent()
   return {...vote,cause:'Test expects closed instead of ready.',fix:plan,checkIsWrong:true}
  }
 })
 a.equal(report(f).diagnoses.length,2)
 a.equal(f.count('builder'),1)
 a.equal(f.calls.filter(c=>c.phase==='tester')[1]?.agent,C)
 a.equal(read(f.root(),path),check('ready'))
 a.equal(f.done.status,'awaiting_owner',f.done.state.alert)
})
