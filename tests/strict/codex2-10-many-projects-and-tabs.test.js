import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {simulation,uid,roles,body,build,settle} from './lab-b.js'
import {PlanBuilds} from '../../src/services/plan-build.js'
const msg=text=>({submissionId:uid(),text})
const team=Object.values(roles)
const agents=f=>f.calls.map(c=>c.agent)
function pair(t){
 const f=simulation(t),{s}=f
 function make(name){
  const p=s.project({name}).id,id=s.session(p,{}).id,root=s.root(p).root
  return {p,id,root}
 }
 return {...f,x:make('North'),y:make('South')}
}
const proposal=(s,id,text)=>{
 const {version,hash}=s.runScope.sendProposal(id)
 return {chatId:id,requestId:uid(),expectedVersion:version,proposalHash:hash,message:msg(text)}
}
function hold(f,phase){
 const entered=Promise.withResolvers(),release=Promise.withResolvers(),orig=f.s.workers.call
 let first=true
 f.s.workers.call=async(agent,p,...rest)=>{
  const result=await orig(agent,p,...rest)
  if(first&&p.phase===phase){first=false;entered.resolve();await release.promise}
  return result
 }
 return {entered:entered.promise,release:release.resolve}
}
// Safety: two tabs with identical visible titles must not share reference bytes.
test('E091 same relative file saved in opposite order stays with the right session',t=>{
 const {s,x,y,calls}=pair(t)
 for(const [item,text] of [[x,'north'],[y,'south']])fs.writeFileSync(path.join(item.root,'Terms.TXT'),text)
 for(const item of [y,x])s.message(item.id,{...msg('Use these'),references:['Terms.TXT']})
 for(const [item,text] of [[x,'north'],[y,'south']]){
  const row=s.detail(item.id).events.find(e=>e.kind==='message')
  a.equal(row.content.references[0].content,text)
  a.equal(fs.readFileSync(path.join(item.root,'Terms.TXT'),'utf8'),text)
 }
 a.equal(calls.length,0)
})
// Safety: switching projects with an old Send proposal cannot transfer the first owner's instructions.
test('E092 mismatched project and chat roll back a combined Send then the correct tab runs',async t=>{
 const f=pair(t),{s,x,y}=f,request=proposal(s,x.id,'Build a booking page')
 a.throws(()=>s.start(y.p,request))
 a.equal(s.get(x.id).state.goal,'');a.equal(f.calls.length,0)
 s.start(x.p,request)
 const d=await settle(s,x.id)
 a.equal(d.status,'awaiting_owner',d.state.alert)
 a.deepEqual(agents(f),Object.values(d.state.roles))
 a.equal(s.get(y.id).state.goal,'');a.ok(!fs.existsSync(path.join(y.root,'page.txt')))
})
// Safety: stale renames must not replace a newer manual title or rename a sibling.
test('E093 manual title survives first message and failed stale rename after switching tabs',t=>{
 const {s,r,x,y,calls}=pair(t),action=r.team.fileActions,v=s.get(x.id).version
 action.renameSession(x.id,{version:v,title:'Late orders'})
 s.message(x.id,msg('Fix the receipt'));s.message(y.id,msg('Fix the receipt'))
 a.throws(()=>action.renameSession(x.id,{version:v,title:'Old'}))
 a.equal(s.get(x.id).title,'Late orders');a.equal(s.get(y.id).title,'Fix the receipt')
 a.equal(calls.length,0)
})
// Safety: a second chat must not commit a queued Send to a locked folder.
test('E094 another session loses the folder race and can save after release',async t=>{
 const f=simulation(t),{s}=f,gate=hold(f,'tester')
 const {projectId:p,chatId:id}=await new PlanBuilds(f.r.team).start(body())
 await gate.entered
 let other
 try{
  other=s.session(p,{}).id
  a.throws(()=>s.start(p,proposal(s,other,'Change the page text')))
  a.equal(s.get(other).state.goal,'')
  a.deepEqual(agents(f),team.slice(0,2))
 }finally{gate.release();await settle(s,id)}
 s.accept(id);s.message(other,msg('Change the page text'))
 a.equal(s.get(other).status,'ready');a.equal(s.get(id).status,'accepted')
 a.deepEqual(agents(f),team)
})
// Safety: a stop in one tab can race a successful reviewer reply while another project finishes.
test('E095 late approval after Stop cannot leak into the second shop or become keepable',async t=>{
 const f=simulation(t),gate=hold(f,'reviewer'),b=new PlanBuilds(f.r.team)
 const first=await b.start(body('East'))
 await gate.entered
 try{
  f.s.stop(first.chatId)
  const other=await build(f,body('West'))
  f.s.accept(other.id);a.equal(f.s.get(other.id).status,'accepted')
 }finally{gate.release();await settle(f.s,first.chatId)}
 a.equal(f.s.get(first.chatId).status,'stopped')
 a.throws(()=>f.s.accept(first.chatId))
 a.equal(fs.readFileSync(path.join(f.s.root(first.projectId).root,'page.txt'),'utf8'),'ready')
 a.deepEqual(agents(f),[...team,...team])
})
// Safety: an older Build receipt cannot promise that a deleted project is openable.
test('E096 lost Build response replay after deletion gives a refusal or a usable destination',async t=>{
 const f=simulation(t),input=body(),{p,root}=await build(f,input)
 f.s.deleteProject(p,{approvedBy:'owner',confirm:true})
 let result
 try{result=await new PlanBuilds(f.r.team).start(input)}catch(e){a.ok(e.status>=400&&e.status<500)}
 a.deepEqual(agents(f),team);a.equal(fs.readFileSync(path.join(root,'page.txt'),'utf8'),'ready')
 if(result)a.ok(f.s.list().projects.some(x=>x.id===result.projectId))
})
// Safety: an old Keep press must not accept a newer, still untested task.
test('E097 another tab saves a follow-up before Keep and replays it after the refusal',async t=>{
 const f=simulation(t),{id,root}=await build(f),m=msg('Change the heading')
 f.s.message(id,m);a.throws(()=>f.s.accept(id));f.s.message(id,m)
 const d=f.s.detail(id)
 a.equal(d.status,'ready');a.equal(d.state.review,null)
 a.equal(d.events.filter(e=>e.kind==='followup_origin').length,1)
 a.equal(d.events.filter(e=>e.kind==='owner_accepted').length,0)
 a.deepEqual(agents(f),team);a.equal(fs.readFileSync(path.join(root,'page.txt'),'utf8'),'ready')
})
// Safety: accepting one of two identical hashes cannot validate a locally edited sibling.
test('E098 identical builds diverge by one CRLF and only the unmodified project can finish',async t=>{
 const f=simulation(t),x=await build(f,body('June')),y=await build(f,body('July'))
 const file=path.join(x.root,'page.txt')
 fs.appendFileSync(file,'\r\n')
 f.s.accept(y.id);a.throws(()=>f.s.accept(x.id))
 a.equal(f.s.get(y.id).status,'accepted');a.equal(f.s.get(x.id).status,'awaiting_owner')
 a.equal(fs.readFileSync(file,'utf8'),'ready\r\n');a.deepEqual(agents(f),[...team,...team])
})
// Safety: a stale tab with the old attachment cannot silently replace corrected instructions.
test('E099 identical caption and submission id but revised attachment needs a new submission',t=>{
 const {s,x,y,calls}=pair(t),m=msg('Read price')
 const save=content=>s.message(x.id,{...m,attachments:[{name:'Fee.txt',content}]})
 save('£15');a.throws(()=>save('£50'));save('£15')
 const rows=s.detail(x.id).events.filter(e=>e.kind==='message')
 a.equal(rows.length,1);a.equal(rows[0].content.attachments[0].content,'£15')
 a.equal(s.get(y.id).state.goal,'');a.equal(calls.length,0)
})
// Safety: a proposal displayed before another tab saved instructions must not spend a call.
test('E100 stale combined Send does not tack its message onto a newer conversation',async t=>{
 const f=pair(t),{s,x}=f,old=proposal(s,x.id,'Old idea')
 s.message(x.id,msg('Build a booking page'))
 a.throws(()=>s.start(x.p,old));a.equal(f.calls.length,0)
 s.start(x.p,proposal(s,x.id,'Use teal'))
 const d=await settle(s,x.id)
 a.equal(d.status,'awaiting_owner',d.state.alert)
 a.deepEqual(agents(f),Object.values(d.state.roles))
 for(const c of f.calls){a.match(c.goal,/Use teal/);a.doesNotMatch(c.goal,/Old idea/)}
 a.equal(fs.readFileSync(path.join(x.root,'page.txt'),'utf8'),'ready')
})

