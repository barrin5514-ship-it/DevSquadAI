// Simulated workers, runner and external network only.
import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {finished,roles} from '../helpers/finished-build.js'

import {fileURLToPath} from 'node:url'
const tmp=fs.mkdtempSync(fileURLToPath(new URL('./run-',import.meta.url)))
const previous={TEMP:process.env.TEMP,TMP:process.env.TMP,TMPDIR:process.env.TMPDIR}
test.after(()=>{
 for(const [key,value] of Object.entries(previous)){
  if(value===undefined)delete process.env[key]
  else process.env[key]=value
 }
 fs.rmSync(tmp,{recursive:true,force:true,maxRetries:5})
})
process.env.TEMP=process.env.TMP=process.env.TMPDIR=tmp
const uuid=()=>crypto.randomUUID()
const read=(root,p)=>fs.readFileSync(path.join(root,p),'utf8')
const revisions=(s,id,p)=>s.db.prepare('SELECT * FROM studio_revisions WHERE chat_id=? AND relative_path=? ORDER BY rowid').all(id,p)

import {once} from 'node:events'
import {DatabaseSync} from 'node:sqlite'
import {backupDatabase} from '../../src/database/index.js'
import {editInstruction} from '../../src/services/studio-conversations.js'
async function http(t){
 const f=await finished(t),{r,s,id,done,root}=f
 const server=r.app.listen(0,'127.0.0.1')
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
 await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port+'/api/console'
 const token=(await (await fetch(url+'/session')).json()).data.token
 a.ok(token)
 const post=async(route,body,auth=token)=>{
  const response=await fetch(url+'/studio/'+route,{method:'POST',headers:{'content-type':'application/json',...(auth?{'x-dashboard-token':auth}:{})},body:JSON.stringify(body)})
  const text=await response.text()
  a.ok(!text.includes(token))
  return {status:response.status,text}
 }
 const denied=async(...args)=>{
  const response=await post(...args)
  a.ok(response.status>=400&&response.status<500)
  a.equal(s.get(id).version,done.version)
  a.equal(read(root,'page.txt'),'v1')
  a.equal(revisions(s,id,'page.txt').length,1)
  return response.text
 }
 return {...f,post,denied,p:done.project_id,chat:'chats/'+id+'/'}
}

// Safety: another site could accept work for the owner.
test('C41 missing and wrong token before genuine approval',async t=>{
 const {denied,post,chat,s,id,root}=await http(t)
 await denied(chat+'accept',{},null)
 await denied(chat+'accept',{},uuid())
 a.ok((await post(chat+'accept',{})).status<300)
 a.equal(s.get(id).status,'accepted')
 a.equal(read(root,'page.txt'),'v1')
})

// Safety: truthy false could erase the only file.
test('C42 string confirmation cannot authorize Undo',async t=>{
 const {s,id,denied,chat}=await http(t)
 await denied(chat+'rollback',{revisionId:revisions(s,id,'page.txt')[0].id,confirm:'false'})
})

// Safety: an incorrect session ID could erase work.
test('C43 unknown chat cannot consume a valid revision',async t=>{
 const {s,id,denied}=await http(t)
 await denied('chats/'+uuid()+'/rollback',{revisionId:revisions(s,id,'page.txt')[0].id,confirm:true})
})

// Safety: revision IDs must not grant access across projects.
test('C44 foreign chat cannot roll back matching bytes',async t=>{
 const {s,id,denied}=await http(t)
 const p=s.project({name:'Other'}).id,c=s.session(p,{}),root=s.root(p).root
 const q=s.runScope.sendProposal(c.id)
 s.start(p,{chatId:c.id,requestId:uuid(),expectedVersion:q.version,proposalHash:q.hash,message:{text:'Change the page text.',submissionId:uuid()}})
 s.stop(c.id)
 await new Promise(setImmediate)
 await s.wait(c.id)
 const inactive=s.get(c.id)
 a.equal(inactive.status,'stopped')
 a.ok(!s.lock(c.id))
 fs.writeFileSync(path.join(root,'page.txt'),'v1')
 await denied('chats/'+c.id+'/rollback',{revisionId:revisions(s,id,'page.txt')[0].id,confirm:true})
 a.equal(read(root,'page.txt'),'v1')
 a.equal(s.get(c.id).version,inactive.version)
})

// Safety: a stale settings dialog could reassign the wrong team.
test('C45 foreign chat version cannot rotate another project',async t=>{
 const {s,id,done,denied}=await http(t)
 const p=s.project({name:'Other'}).id,m=s.roleManager,before=m.get(p)
 await denied('projects/'+p+'/roles',{chatId:id,chatVersion:done.version,version:before.version,rotate:true})
 a.deepEqual(m.get(p),before)
 a.deepEqual(s.get(id).state.roles,roles)
})

// Promise: studio-roles.test.js disqualifies earlier file authors.
test('C46 prior test author cannot become reviewer',async t=>{
 const {s,id,p,done,denied}=await http(t)
 const before=s.roleManager.get(p)
 a.ok(done.state.authors.includes(roles.tester))
 await denied('projects/'+p+'/roles',{chatId:id,chatVersion:done.version,version:before.version,roles:{...roles,tester:roles.reviewer,reviewer:roles.tester}})
 a.deepEqual(s.roleManager.get(p),before)
 a.deepEqual(s.get(id).state.roles,roles)
})

// Safety: rejected secrets could remain in chat or event history.
test('C47 credential-shaped paste leaves no echo or saved content',async t=>{
 const {denied,chat,s,id,root}=await http(t)
 const marker='synthetic-'+uuid()
 const text=await denied(chat+'messages',{submissionId:uuid(),text:'const password = "'+marker+'";'})
 a.ok(!text.includes(marker))
 a.ok(!JSON.stringify(s.detail(id)).includes(marker))
 for(const {name} of s.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'studio_%'").all()){
  const rows=s.db.prepare('SELECT * FROM "'+name+'"').all()
  a.ok(!JSON.stringify(rows).includes(marker))
 }
 for(const file of fs.readdirSync(root,{recursive:true}))if(fs.statSync(path.join(root,file)).isFile())a.ok(!read(root,file).includes(marker))
})

// Safety: duplicate instructions could run after cancellation.
test('C48 queued double press can be cancelled once',async t=>{
 const f=await finished(t),{s,id}=f
 f.write('page.txt','edit')
 f.ask()
 const body={submissionId:uuid(),text:'Add footer'}
 s.message(id,body)
 s.message(id,body)
 const queue=s.detail(id).instructionQueue
 a.equal(queue.length,1)
 const item=queue[0]
 editInstruction(s,id,item.id,{version:item.version,cancel:true})
 await f.settle()
 a.equal(s.detail(id).instructionQueue[0].status,'cancelled')
 a.equal(read(f.root,'page.txt'),'edit')
 a.equal(revisions(s,id,'page.txt').at(-1).next_content,'edit')
})

// Safety: an old tab could silently cancel revised instructions.
test('C49 stale cancellation cannot erase a newer queued edit',async t=>{
 const f=await finished(t),{s,id}=f
 f.write('page.txt','edit')
 f.ask()
 const [q]=s.message(id,{submissionId:uuid(),text:'Add footer'}).instructionQueue
 editInstruction(s,id,q.id,{version:q.version,text:'Add header'})
 a.throws(()=>editInstruction(s,id,q.id,{version:q.version,cancel:true}))
 a.equal(s.detail(id).instructionQueue[0].text,'Add header')
 s.stop(id)
 await f.settle()
 a.equal(s.get(id).status,'stopped')
 a.equal(read(f.root,'page.txt'),'edit')
})

// Promise: README.md backup preserves independent snapshots.
test('C50 backups bracket checked edit and survive live Undo',async t=>{
 const f=await finished(t),{s,id,root}=f
 const dir=fs.mkdtempSync(path.join(tmp,'snap-'))
 const first=await backupDatabase(s.db,dir)
 f.write('page.txt','edited')
 f.ask()
 await f.settle()
 const second=await backupDatabase(s.db,dir)
 a.notEqual(first,second)
 s.rollback(id,{revisionId:revisions(s,id,'page.txt').at(-1).id,confirm:true})
 a.equal(read(root,'page.txt'),'v1')
 for(const [file,expected] of [[first,['v1']],[second,['v1','edited']]]){
  const db=new DatabaseSync(file,{readOnly:true})
  try{
   a.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
   a.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
   a.deepEqual(revisions({db},id,'page.txt').map(x=>x.next_content),expected)
  }finally{db.close()}
 }
})
