// Simulated workers, runner and external network only.
import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {finished} from '../helpers/finished-build.js'
import {faultLab} from '../helpers/fault-lab.js'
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
async function lab(t,options){
 const f=await faultLab(options)
 t.after(()=>f.close())
 return f
}
function saved(f,count){
 const s=f.studio(),id=f.chatId(),j=s.get(id),root=s.root(j.project_id).root
 for(let i=1;i<=count;i++){
  const p='src/module-'+i+'.mjs',expected='export const module'+i+'='+i+';\n'
  a.equal(read(root,p),expected)
  a.equal(revisions(s,id,p).at(-1).next_content,expected)
 }
 return {s,id,j,root}
}
import {signOut,signIn,readSignOut} from '../../src/services/sign-out.js'
async function edit(t){
 const f=await finished(t)
 f.write('page.txt','owner')
 return f
}
function intact(f,status){
 a.equal(f.s.get(f.id).status,status)
 a.equal(read(f.root,'page.txt'),'owner')
 a.ok(!f.s.lock(f.id))
 a.equal(readSignOut(f.root),null)
}

function protectedOrRecovered(f,s,id,after){
 if(after.locked){
  a.equal(after.status,'paused')
  a.ok(s.executions.recovery(id).needed)
  a.equal(f.sent.length,0)
  a.throws(()=>s.retry(id,{requestId:uuid(),expectedVersion:s.get(id).version}))
  a.equal(readSignOut(s.root(s.get(id).project_id).root).id,id)
  a.throws(()=>s.accept(id))
 }else a.equal(after.status,'awaiting_owner')
}

// Safety: a power cut could lose saved modules or duplicate the build.
test('C11 kill during builder and recover the same database',async t=>{
 const f=await lab(t,{fault:'crash',at:'builder',step:3})
 const r=await f.run()
 a.ok(['paused','stopped'].includes(r.status))
 const {s,id}=saved(f,2)
 const after=await f.recover()
 a.equal(after.status,'awaiting_owner')
 a.ok(!after.locked)
 saved(f,4)
 a.equal(s.db.prepare('SELECT count(*) n FROM studio_chats WHERE project_id=?').get(s.get(id).project_id).n,1)
 a.equal(readSignOut(s.root(s.get(id).project_id).root),null)
})

// Safety: a power cut could lose saved modules or duplicate the build.
test('C12 kill during tester and recover the same database',async t=>{
 const f=await lab(t,{fault:'crash',at:'tester'})
 const r=await f.run()
 a.ok(['paused','stopped'].includes(r.status))
 const {s,id,root}=saved(f,4)
 const testFile='verification/app.test.mjs'
 a.equal(revisions(s,id,testFile).length,0)
 a.ok(!fs.existsSync(path.join(root,testFile)))
 const after=await f.recover()
 saved(f,4)
 a.equal(s.db.prepare('SELECT count(*) n FROM studio_chats WHERE project_id=?').get(s.get(id).project_id).n,1)
 protectedOrRecovered(f,s,id,after)
})

// Safety: a power cut could lose saved modules or duplicate the build.
test('C13 kill during reviewer and recover the same database',async t=>{
 const f=await lab(t,{fault:'crash',at:'reviewer'})
 const r=await f.run()
 a.ok(['paused','stopped'].includes(r.status))
 const {s,id,root}=saved(f,4)
 const testFile='verification/app.test.mjs'
 a.equal(read(root,testFile),'// independent checks')
 a.equal(revisions(s,id,testFile).at(-1).next_content,read(root,testFile))
 const after=await f.recover()
 saved(f,4)
 a.equal(s.db.prepare('SELECT count(*) n FROM studio_chats WHERE project_id=?').get(s.get(id).project_id).n,1)
 protectedOrRecovered(f,s,id,after)
})

// Promise: project-studio.js Stop says no new turn will start.
test('C14 double Stop inside tester forbids later turns',async t=>{
 const f=await edit(t),calls=[]
 f.onCall(p=>{calls.push(p);if(p==='tester'){f.s.stop(f.id);f.s.stop(f.id)}})
 f.ask()
 await f.settle()
 intact(f,'stopped')
 a.deepEqual(calls,['tester'])
 a.throws(()=>f.s.accept(f.id))
})

// Promise: project-studio.js Stop says no new turn will start.
test('C15 double Stop inside reviewer forbids later turns',async t=>{
 const f=await edit(t),calls=[]
 f.onCall(p=>{calls.push(p);if(p==='reviewer'){f.s.stop(f.id);f.s.stop(f.id)}})
 f.ask()
 await f.settle()
 intact(f,'stopped')
 a.deepEqual(calls,['tester','reviewer'])
 a.throws(()=>f.s.accept(f.id))
})

// Promise: project-studio.js Stop preserves files and history.
test('C16 Stop closes a failed check with history intact',async t=>{
 const f=await edit(t)
 f.failAt('tester')
 f.ask()
 await f.settle()
 intact(f,'paused')
 f.s.stop(f.id)
 intact(f,'stopped')
 a.equal(revisions(f.s,f.id,'page.txt').at(-1).next_content,'owner')
})

// Safety: a lost Retry response could bill twice.
test('C17 Retry replay after success runs once',async t=>{
 const f=await edit(t)
 f.failAt('tester')
 f.ask()
 const j=await f.settle()
 f.failAt(null)
 const body={requestId:uuid(),expectedVersion:j.version}
 f.s.retry(f.id,body)
 await f.settle()
 const before=f.sent.length
 try{f.s.retry(f.id,body)}catch(e){a.ok(e.status>=400&&e.status<500)}
 await f.settle()
 a.equal(f.sent.length,before)
 intact(f,'awaiting_owner')
})

// Safety: stale tabs could authorize a different edit.
test('C18 second tab cannot reuse stale check version on new work',async t=>{
 const f=await edit(t),expectedVersion=f.done.version
 f.ask()
 await f.settle()
 f.write('page.txt','second')
 a.throws(()=>f.ask({expectedVersion}))
 a.equal(read(f.root,'page.txt'),'second')
 a.equal(revisions(f.s,f.id,'page.txt').at(-1).next_content,'owner')
})

// Safety: another editor could lose unsaved work.
test('C19 foreign ticket blocks check until its holder releases',async t=>{
 const f=await edit(t),{claim}=signOut(f.root,{who:'Other',task:'edit'})
 a.throws(()=>f.ask())
 a.ok(!f.s.lock(f.id))
 a.throws(()=>signIn(f.root,uuid()))
 a.equal(readSignOut(f.root).id,claim.id)
 signIn(f.root,claim.id)
 f.ask()
 await f.settle()
 intact(f,'awaiting_owner')
})

// Safety: concurrent writers could overwrite the same project.
test('C20 second chat cannot acquire active folder',async t=>{
 const f=await edit(t),s=f.s,p=f.done.project_id,other=s.create(p,'Change page text.')
 const q=s.runScope.sendProposal(other.id)
 f.ask()
 a.ok(s.lock(f.id))
 a.equal(readSignOut(f.root).id,f.id)
 a.throws(()=>s.start(p,{chatId:other.id,requestId:uuid(),expectedVersion:q.version,proposalHash:q.hash}))
 a.ok(!s.lock(other.id))
 await f.settle()
 intact(f,'awaiting_owner')
})
