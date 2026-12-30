import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {local,uid,roles,body,settle,build} from './lab-b.js'
const plans='/studio/plan-builds'
const project=p=>'/studio/projects/'+p
const chat=id=>'/studio/chats/'+id
const refused=r=>a.ok(!r.ok&&r.status>=400&&r.status<500,'Unexpected response '+r.status)
const agents=f=>f.calls.map(c=>c.agent)
async function start(f){
 const input=body(),res=await f.request(plans,input)
 a.ok(res.ok)
 const {projectId:p,chatId:id}=res.data
 a.equal((await settle(f.s,id)).status,'awaiting_owner')
 a.deepEqual(agents(f),Object.values(roles))
 const root=f.s.root(p).root
 a.equal(fs.readFileSync(path.join(root,'page.txt'),'utf8'),'ready')
 return {p,id,input,root}
}
// Safety: a cross-site submission carrying a valid session header must not spend a Send.
test('E111 foreign fetch metadata blocks Build without consuming the press',async t=>{
 const f=await local(t),input=body()
 refused(await f.request(plans,input,{'sec-fetch-site':'cross-site'}))
 a.equal(f.s.list().projects.length,0);a.equal(f.calls.length,0)
 const good=await f.request(plans,input,{origin:f.origin,'sec-fetch-site':'same-origin'})
 a.ok(good.ok);a.equal((await settle(f.s,good.data.chatId)).status,'awaiting_owner')
 a.deepEqual(agents(f),Object.values(roles))
})
// Safety: a previously opened tab cannot approve work on another running copy.
test('E112 a second local server origin cannot accept the reviewed shop',async t=>{
 const f=await local(t),other=await local(t),{id}=await start(f),route=chat(id)+'/accept'
 refused(await f.request(route,{},{origin:other.origin}))
 a.equal(f.s.get(id).status,'awaiting_owner')
 a.ok((await f.request(route,{},{origin:f.origin})).ok)
 a.equal(f.s.get(id).status,'accepted');a.equal(other.calls.length,0)
 a.deepEqual(agents(f),Object.values(roles))
})
// Safety: a stale link with the right revision but wrong session must not disclose project code.
test('E113 revision URL cannot mix two chat IDs and the original opens after a local edit',async t=>{
 const f=await local(t),{id,p,root}=await start(f),other=f.s.session(p,{}).id
 const rev=f.s.db.prepare("SELECT id FROM studio_revisions WHERE chat_id=? AND relative_path='page.txt'").get(id).id
 const route=c=>chat(c)+'/revisions/'+rev
 fs.writeFileSync(path.join(root,'page.txt'),'local change')
 const bad=await f.request(route(other));refused(bad);a.doesNotMatch(bad.raw,/local change|"ready"/)
 const good=await f.request(route(id));a.equal(good.data.after,'ready')
 a.match(good.headers.get('cache-control'),/no-store/)
 a.equal(fs.readFileSync(path.join(root,'page.txt'),'utf8'),'local change')
})
// Safety: a corrupt saved revision could be mistaken for the bytes the Reviewer saw.
test('E114 revision tampering is prevented or withheld and the original remains readable',async t=>{
 const f=await local(t),{id,root}=await start(f)
 const db=f.s.db,rev=db.prepare("SELECT id FROM studio_revisions WHERE chat_id=? AND relative_path='page.txt'").get(id).id
 const set=db.prepare('UPDATE studio_revisions SET next_content=? WHERE id=?')
 const route=chat(id)+'/revisions/'+rev
 let blocked=false
 try{set.run('corrupt sentinel',rev)}catch(e){
  if(e.errcode!==1811)throw e
  blocked=true
 }
 if(!blocked){
  const bad=await f.request(route);refused(bad);a.doesNotMatch(bad.raw,/corrupt sentinel/)
  set.run('ready',rev)
 }
 a.equal((await f.request(route)).data.after,'ready')
 a.equal(fs.readFileSync(path.join(root,'page.txt'),'utf8'),'ready')
})
// Safety: a failed reference selection cannot leave half a message visible to workers.
test('E115 one bad reference beside a good upload rolls back then the same id saves cleanly',async t=>{
 const f=await local(t),p=f.s.project({name:'Stock'}).id,id=f.s.session(p,{}).id
 const file=path.join(f.s.root(p).root,'Rates.TXT')
 fs.writeFileSync(file,'fee\r\n£35')
 const route=chat(id)+'/messages',input={submissionId:uid(),text:'Apply rates',references:['Rates.TXT','Gone.txt'],attachments:[{name:'Note.txt',content:'Use cash'}]}
 refused(await f.request(route,input))
 a.equal(f.s.get(id).state.goal,'')
 input.references.pop()
 a.ok((await f.request(route,input)).ok)
 const rows=f.s.detail(id).events.filter(e=>e.kind==='message')
 a.equal(rows.length,1);a.equal(rows[0].content.references[0].content,'fee\r\n£35')
 a.equal(rows[0].content.attachments[0].content,'Use cash');a.equal(f.calls.length,0)
})
// Safety: a stale project picker must not persist even part of a team rotation.
test('E116 wrong-project chat version cannot rotate settings then correct selection works',async t=>{
 const f=await local(t),p=f.s.project({name:'April'}).id,q=f.s.project({name:'May'}).id
 const x=f.s.session(p,{}),y=f.s.session(q,{}),route=project(p)+'/roles'
 const before=(await f.request(route)).data
 const rotate=c=>f.request(route,{version:before.version,chatId:c.id,chatVersion:c.version,rotate:true})
 refused(await rotate(y))
 a.deepEqual((await f.request(route)).data.roles,before.roles)
 a.ok((await rotate(x)).ok)
 a.notDeepEqual(f.s.roleManager.get(p).roles,before.roles)
 a.deepEqual(f.s.get(y.id).state.roles,y.state.roles);a.equal(f.calls.length,0)
})
// Safety: a file viewer must not silently rewrite a broken multibyte sequence in an otherwise readable file.
test('E117 invalid UTF-8 amidst long text is refused or disclosed and succeeds after repair',async t=>{
 const f=await local(t),p=f.s.project({name:'Manual'}).id,root=f.s.root(p).root
 const file=path.join(root,'Notes.txt'),route=project(p)+'/file?path=Notes.txt'
 const bytes=Buffer.concat([Buffer.from('A long note about the actual order '.repeat(20)),Buffer.from([0xc3])])
 fs.writeFileSync(file,bytes)
 const bad=await f.request(route)
 a.deepEqual(fs.readFileSync(file),bytes)
 fs.writeFileSync(file,Buffer.concat([bytes.subarray(0,-1),Buffer.from([0xc2])]))
 const second=await f.request(route)
 fs.writeFileSync(file,Buffer.concat([bytes,Buffer.from([0xa9])]))
 const good=await f.request(route);a.ok(good.data.content.endsWith('é'))
 if(bad.ok&&second.ok&&bad.data?.hash&&second.data?.hash)a.notEqual(bad.data.hash,second.data.hash)
 a.ok(!bad.ok||/warning|invalid|damaged|encoding error|not exact/i.test(bad.raw))
})
// Safety: a repeated file query from two tab selections cannot open an arbitrary file.
test('E118 ambiguous file selection is rejected and an encoded ampersand stays in the filename',async t=>{
 const f=await local(t),p=f.s.project({name:'Notes'}).id,root=f.s.root(p).root
 const name='Fees & Rules.txt',route=project(p)+'/file?path='+encodeURIComponent(name)
 fs.writeFileSync(path.join(root,name),'owner copy')
 fs.writeFileSync(path.join(root,'Old.txt'),'retired copy')
 const r=await f.request(route+'&path=Old.txt');refused(r);a.doesNotMatch(r.raw,/owner copy|retired copy/)
 a.equal((await f.request(route)).data.content,'owner copy');a.equal(f.calls.length,0)
})
// Safety: a stale chat parameter must not combine project inventory with a different project's review.
test('E119 inspection refuses mixed identities then returns only the intended project',async t=>{
 const f=await local(t),{p,id}=await build(f),other=f.s.project({name:'Warehouse'}).id
 const foreign=f.s.create(other,'Warehouse sentinel')
 const route=project(p)+'/inspection?chat='
 const r=await f.request(route+foreign.id);refused(r);a.doesNotMatch(r.raw,/Warehouse sentinel/)
 const good=await f.request(route+id);a.ok(good.ok);a.doesNotMatch(good.raw,/Warehouse sentinel/)
 a.deepEqual(agents(f),Object.values(roles))
})
// Safety: a lost Build response must not make a later, unrelated plan look submitted.
test('E120 reused request with a different name and goal cannot silently acknowledge the old build',async t=>{
 const f=await local(t),{id,input,root}=await start(f)
 const changed=await f.request(plans,{...input,name:'Train times',plan:{about:'Train timetable'}})
 const replay=await f.request(plans,input)
 a.equal(replay.data.chatId,id);a.equal(f.s.list().projects.length,1)
 a.deepEqual(agents(f),Object.values(roles))
 a.doesNotMatch(f.s.get(id).state.goal,/timetable/)
 a.equal(fs.readFileSync(path.join(root,'page.txt'),'utf8'),'ready')
 a.ok(!changed.ok||/conflict|different|already|previous|original/i.test(changed.raw))
})


