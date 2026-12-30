import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {ask,user,body,build,roles,simulation} from './lab-b.js'
import {PlanBuilds} from '../../src/services/plan-build.js'
const answer=content=>({role:'assistant',content})
const draft=(value,end='stop')=>Response.json({message:answer(JSON.stringify(value)),done:true,done_reason:end})
async function plan(t,said,tests){
 const f=await ask(t,()=>draft({about:'Shop',tests}))
 const r=await f.send([user(said)],'plan')
 a.ok(r.ok);a.equal(f.calls.filter(c=>c.body).length,1)
 return r.rows[0].data.checks
}
// Promise: ask-plan planningNote changes from questions to a complete plan after the reply.
test('E061 short idea followed by one short answer switches modes without mutating history',async t=>{
 const f=await ask(t,()=>Response.json({done:true}))
 const first=user('Build an appointment page')
 await f.send([first])
 const note=f.calls.at(-1).body.messages.at(-1).content
 a.match(note,/ask.*3/i)
 await f.send([first,answer('How many?'),user('Just one per day')])
 const messages=f.calls.at(-1).body.messages
 a.deepEqual(messages[1],first)
 a.match(messages.at(-1).content,/no questions/i)
 a.match(messages.at(-1).content,/cancelled again/i)
 a.equal(f.calls.filter(c=>c.body).length,2)
})
// Safety: an unrelated assistant suggestion cannot make a general conversation a build request.
test('E062 an assistant proposing a game does not alter the response to a refusal',async t=>{
 const f=await ask(t,()=>Response.json({done:true}))
 const turns=[user('Help me study'),answer('Build a game?'),user('No, explain gravity')]
 await f.send(turns)
 a.deepEqual(f.calls.at(-1).body.messages,turns)
})
// Promise: ask-plan planningNote treats attached requirements as more than a bare idea.
test('E063 a short prompt with a long spec gets the write instruction after the last requirement',async t=>{
 const f=await ask(t,()=>Response.json({done:true}))
 const spec='Optional feature\r\n'.repeat(2300)+'No cash sales'
 await f.send([user('Make a shop app',spec)])
 const msg=f.calls.at(-1).body.messages.at(-1).content
 a.ok(msg.includes(spec));a.match(msg.split('No cash sales').at(-1),/final plan/i)
})
// Safety: a clipped local answer can drop the final exclusion while still parsing as JSON.
test('E064 explicit length cutoff on a valid draft needs a warning or refusal before retry',async t=>{
 let n=0
 const f=await ask(t,()=>++n===1?draft({about:'Store'},'length'):draft({about:'Store',must:['No cards']}))
 const send=()=>f.send([user('Store without cards')],'plan')
 const first=await send(),next=await send()
 a.deepEqual(next.rows[0].data.must,['No cards'])
 a.ok(!first.ok||/cut|length|incomplete|truncat|warning/i.test(first.raw))
})
// Safety: a repeated wrong price must not survive because a model used a currency code.
test('E065 USD prefix in an invented whole price beside a legitimate price',async t=>{
 a.deepEqual(await plan(t,'Charge USD 30',['Pay USD 30','Pay USD 300']),['Pay USD 30'])
})
// Safety: an invented evening closing time can fail a correct schedule.
test('E066 dotted meridiem with a different minute and a valid midnight conversion',async t=>{
 a.deepEqual(await plan(t,'Open 00:15 until 17:45',['Try 12:15 a.m.','Try 5:46 p.m.','At 5:45 pm']),['Try 12:15 a.m.','At 5:45 pm'])
})
// Safety: a missing thousands separator must not change the permitted price.
test('E067 a grouped quote in a CRLF note and a decimal alternate with one extra cent',async t=>{
 a.deepEqual(await plan(t,'Quote\r\n£1,200.50',['Show £1200.5','Show £1,200.51','Try 12 times']),['Show £1200.5','Try 12 times'])
})
// Safety: a list separator must not turn unrelated counts into a single approved price.
test('E068 three seat numbers are not a price of one hundred twenty three',async t=>{
 a.deepEqual(await plan(t,'Seats 1,2,3 only. Free.',['Show $123','Pick seat 2']),['Pick seat 2'])
})
// Promise: plan-build carries the owner's corrections through review and acceptance.
test('E069 a bad model check corrected on the plan reaches all three roles and Keep works',async t=>{
 const f=simulation(t),local=await ask(t,()=>draft({about:'Booking page',must:['Show red'],tests:['Pay $99','Open page']}))
 const said='Blue, not red.\r\nNo charge.'
 const data=(await local.send([user(said),answer('Try $99')],'plan')).rows[0].data
 await buildAndAccept(f,{...data,said,must:['Show teal'],changed:['Show teal']},['Blue, not red.','No charge.','Show teal'])
})
async function buildAndAccept(f,plan,words){
 const {id,root}=await build(f,body('Local shop',plan))
 a.deepEqual(f.calls.map(c=>[c.phase,c.agent]),Object.entries(roles))
 for(const c of f.calls){
  for(const w of words)a.ok(c.goal.includes(w),w)
  a.doesNotMatch(c.goal,/\$99|Show red/)
 }
 f.s.accept(id)
 a.equal(f.s.get(id).status,'accepted')
 a.equal(fs.readFileSync(path.join(root,'verification/app.test.mjs'),'utf8'),'// independent')
}
// Safety: an invalid correction list must not consume a Build press or discard the corrected note.
test('E070 damaged edit list corrected under the same request with Unicode and a literal minus',async t=>{
 const f=simulation(t),b=new PlanBuilds(f.r.team),input=body('Local shop',{about:'Booking page',changed:'-5°C'})
 await a.rejects(async()=>b.start(input),e=>e.status>=400&&e.status<500)
 a.equal(f.calls.length,0);a.equal(f.s.list().projects.length,0)
 input.plan.changed=['Block at -5°C']
 const {id}=await build(f,input)
 a.deepEqual(f.calls.map(c=>c.agent),Object.values(roles))
 a.match(f.s.get(id).state.goal,/Block at -5°C/)
 a.equal(f.s.db.prepare('SELECT count(*) n FROM plan_builds').get().n,1)
})

