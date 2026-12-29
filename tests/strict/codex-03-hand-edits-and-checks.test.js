// Simulated workers, runner and external network only.
import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {finished} from '../helpers/finished-build.js'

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

async function changed(t,name='page.txt',text='mine'){
 const f=await finished(t)
 f.write(name,text)
 f.ask()
 const j=await f.settle()
 a.equal(j.status,'awaiting_owner')
 const rev=revisions(f.s,f.id,name).at(-1)
 a.equal(rev.next_content,text)
 a.equal(read(f.root,name),text)
 return {...f,rev,undo:()=>f.s.rollback(f.id,{revisionId:rev.id,confirm:true})}
}

// Safety: restored bytes could inherit approval of different work.
test('C21 Undo a checked replacement invalidates approval',async t=>{
 const f=await changed(t)
 f.undo()
 a.equal(read(f.root,'page.txt'),'v1')
 a.equal(f.s.get(f.id).state.lastRollback.revisionId,f.rev.id)
 a.throws(()=>f.s.accept(f.id))
})

// Promise: project-studio.js rollback restores absence for additions.
test('C22 Undo an added empty file leaves neighboring work',async t=>{
 const f=await changed(t,'empty.txt','')
 f.write('other.txt','safe')
 f.undo()
 a.ok(!fs.existsSync(path.join(f.root,'empty.txt')))
 a.equal(read(f.root,'other.txt'),'safe')
 a.equal(f.s.get(f.id).state.lastRollback.path,'empty.txt')
})

// Safety: stale Undo could discard a second edit.
test('C23 newer bytes block stale Undo even with matching length',async t=>{
 const f=await changed(t)
 f.write('page.txt','MINE')
 a.throws(f.undo)
 a.equal(read(f.root,'page.txt'),'MINE')
 a.equal(revisions(f.s,f.id,'page.txt').at(-1).id,f.rev.id)
 a.throws(()=>f.s.accept(f.id))
})

// Promise: hand-edits.js tracks removed files separately.
test('C24 rename is recorded as removal plus addition',async t=>{
 const f=await finished(t)
 fs.renameSync(path.join(f.root,'page.txt'),path.join(f.root,'new.txt'))
 f.ask()
 const j=await f.settle()
 a.deepEqual(j.state.removedByHand,['page.txt'])
 a.equal(revisions(f.s,f.id,'new.txt').at(-1).previous_content,null)
 a.equal(read(f.root,'new.txt'),'v1')
 a.equal(f.s.accept(f.id).status,'accepted')
})

// Safety: Undo could resurrect intentionally deleted work.
test('C25 remove and recreate starts a fresh Undo history',async t=>{
 const f=await finished(t)
 fs.unlinkSync(path.join(f.root,'page.txt'))
 f.ask()
 await f.settle()
 f.write('page.txt','reborn')
 f.ask()
 const j=await f.settle()
 a.ok(!j.state.removedByHand.includes('page.txt'))
 const rev=revisions(f.s,f.id,'page.txt').at(-1)
 a.equal(rev.previous_content,null)
 f.s.rollback(f.id,{revisionId:rev.id,confirm:true})
 a.ok(!fs.existsSync(path.join(f.root,'page.txt')))
})

// Safety: normalization could corrupt the previous owner version.
test('C26 second checked text preserves Unicode and CRLF on Undo',async t=>{
 const text='café 🚲\r\n',f=await changed(t,'page.txt',text)
 f.write('page.txt','next')
 f.ask()
 await f.settle()
 const r=revisions(f.s,f.id,'page.txt').at(-1)
 a.equal(r.previous_content,text)
 f.s.rollback(f.id,{revisionId:r.id,confirm:true})
 a.equal(read(f.root,'page.txt'),text)
})

// Promise: hand-edits.js compares current hashes with reviewed files.
test('C27 edits reverted before Check create no revision',async t=>{
 const f=await finished(t)
 f.write('page.txt','draft')
 f.write('page.txt','v1')
 a.throws(()=>f.ask())
 a.equal(revisions(f.s,f.id,'page.txt').length,1)
 a.equal(read(f.root,'page.txt'),'v1')
 a.equal(f.s.accept(f.id).status,'accepted')
})

// Promise: hand-edits.js limits worker notes to 40 entries.
test('C28 overflow reports incomplete but saves all 43 changes',async t=>{
 const f=await finished(t)
 for(let i=0;i<43;i++)f.write(i+'.txt','item'+i)
 f.ask()
 await f.settle()
 a.equal(f.sent.at(-1).handEdits.complete,false)
 for(let i=0;i<43;i++){
  a.equal(read(f.root,i+'.txt'),'item'+i)
  a.equal(revisions(f.s,f.id,i+'.txt').at(-1).next_content,'item'+i)
 }
})

// Promise: hand-edits.js says a second round still names earlier files.
test('C29 paused check merges earlier edits into next check',async t=>{
 const f=await finished(t)
 f.write('page.txt','one')
 f.failAt('tester')
 f.ask()
 await f.settle()
 f.failAt(null)
 f.write('second.txt','two')
 f.ask()
 await f.settle()
 a.deepEqual(f.sent.at(-1).handEdits.files.sort(),['page.txt (modified)','second.txt (added)'])
 a.equal(read(f.root,'page.txt'),'one')
 a.equal(revisions(f.s,f.id,'second.txt').at(-1).next_content,'two')
})

// Safety: late changes could be silently approved.
test('C30 owner edits during review prevent acceptance',async t=>{
 const f=await finished(t)
 f.write('page.txt','one')
 f.onCall(p=>{if(p==='reviewer')f.write('page.txt','late')})
 f.ask()
 await f.settle()
 a.equal(read(f.root,'page.txt'),'late')
 a.equal(revisions(f.s,f.id,'page.txt').at(-1).next_content,'one')
 a.throws(()=>f.s.accept(f.id))
})
