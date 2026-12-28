// SIMULATED. Run from the disposable repository root.
import test from 'node:test'
import assert from 'node:assert/strict'
import {faultLab} from '../helpers/fault-lab.js'
import path from 'node:path'
import fs from 'node:fs'
process.env.TMPDIR=process.env.TEMP=process.env.TMP=process.cwd()
async function lab(t,options={}){
 const f=await faultLab({task:'Build a simple welcome page',...options})
 t.after(()=>f.close())
 return f
}
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
function send(s,name){
 const p=s.project({name}),id=s.create(p.id,'',true).id
 const proposal=s.runScope.sendProposal(id),requestId=randomUUID()
 const body={requestId,chatId:id,expectedVersion:proposal.version,proposalHash:proposal.hash,
 message:{submissionId:requestId,text:'Build a simple welcome page'}}
 s.start(p.id,body)
 return {id,p,body}
}
async function until(check){
 for(let i=0;i<1000;i++){if(check())return;await delay(10)}
 assert.fail('stage not reached')
}
async function hold(t,phase){
 const f=await lab(t,{at:phase,fault:'stalled'}),end=f.run()
 await until(()=>f.sent.some(x=>x.phase===phase))
 return {s:f.studio(),id:f.chatId(),end,f}
}
test('double Send with changed text cannot silently acknowledge the unsaved edit',async t=>{
 const s=(await lab(t)).studio(),{id,p,body}=send(s,'Double')
 let refused=false
 try{s.start(p.id,{...body,message:{...body.message,text:'Build a calendar'}})}
 catch(e){assert.equal(e.status,409);refused=true}
 await until(()=>!s.active.has(id))
 const prompts=s.detail(id).events.filter(e=>e.kind==='message').map(e=>e.content.text)
 assert.deepEqual({refused,prompts},{refused:true,prompts:[body.message.text]})
})
for(const phase of ['builder','tester','reviewer'])test('two Stop clicks during '+phase+' leave one stopped run and no next worker',async t=>{
 const {s,id,end,f}=await hold(t,phase),count=f.sent.length
 s.stop(id);s.stop(id)
 const r=await end
 assert.deepEqual([r.status,r.locked,r.calls],['stopped',false,count])
})
test('two Retry clicks after Tester Stop record one retry',async t=>{
 const {s,id,end}=await hold(t,'tester')
 s.stop(id);await end
 const body={requestId:randomUUID(),expectedVersion:s.get(id).version,mode:'resume'}
 s.retry(id,body)
 try{s.retry(id,body)}catch(e){assert.equal(e.status,409)}
 await until(()=>!s.active.has(id))
 assert.equal(s.db.prepare('SELECT count(*) n FROM studio_retry_requests WHERE chat_id=?').get(id).n,1)
})
test('Accept during pending review cannot skip the last worker',async t=>{
 const {s,id,end}=await hold(t,'reviewer')
 try{assert.throws(()=>s.accept(id),{status:409})}finally{s.stop(id);await end}
})
test('double Accept preserves the first acceptance time and one record',async t=>{
 const f=await lab(t);await f.run()
 const s=f.studio(),id=f.chatId(),stamp=s.accept(id).state.acceptedAt
 try{s.accept(id)}catch(e){assert.equal(e.status,409)}
 assert.deepEqual([s.get(id).state.acceptedAt,s.detail(id).events.filter(e=>e.kind==='owner_accepted').length],[stamp,1])
})
test('queued instruction replayed after Stop stays in history exactly once',async t=>{
 const {s,id,end}=await hold(t,'builder'),m={text:'Use blue',submissionId:randomUUID()}
 s.message(id,m);s.stop(id);await end;s.message(id,m)
 assert.equal(s.detail(id).events.filter(e=>e.content?.submissionId===m.submissionId).length,1)
})
test('stopping one of two same-title projects lets the other finish',async t=>{
 const {s,id,end}=await hold(t,'builder'),other=send(s,'SIMULATED fault lab')
 s.stop(id);await end;await until(()=>!s.active.has(other.id))
 assert.equal(s.get(other.id).status,'awaiting_owner')
})
test('restart during review retains the original owner prompt exactly once',async t=>{
 const f=await lab(t,{fault:'crash',at:'reviewer',task:null})
 const r=await f.run()
 assert.equal(r.ended,true)
 assert.equal(f.studio().detail(f.chatId()).events.filter(e=>e.kind==='message'&&e.content.text.startsWith('Build a complete')).length,1)
})
