// SIMULATED. Disposable copy only.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {faultLab} from '../helpers/fault-lab.js'
process.env.TEMP=process.env.TMP=process.env.TMPDIR=process.cwd()
async function fixture(t,options={}){
 const lab=await faultLab({task:'Build a simple welcome page',...options})
 t.after(()=>lab.close())
 const s=lab.studio(),p=s.project({name:'Workshop'}).id,id=s.create(p,'',true).id
 return {lab,s,p,id,root:s.root(p).root}
}
import {spawnSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {backupDatabase} from '../../src/database/index.js'
import {signOut,readSignOut,signIn} from '../../src/services/sign-out.js'
import {saveMessage} from '../../src/services/studio-conversations.js'
function folder(t){
 const root=fs.mkdtempSync(path.join(process.cwd(),'sheet-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 return root
}
const cli=(root,action,...args)=>spawnSync(process.execPath,['scripts/sign-out.js',action,'--folder',root,...args],{windowsHide:true,encoding:'utf8'})
test('CLI refuses an invisible holder name',t=>{
 const root=folder(t)
 assert.equal(cli(root,'take','--who','\u200b','--task','Build').status,2)
})
test('CLI check keeps the holder readable when a saved date is damaged',t=>{
 const root=folder(t)
 signOut(root,{who:'Workshop',task:'Edit'})
 const file=path.join(root,'.devsquad-sign-out','claim.json')
 fs.writeFileSync(file,JSON.stringify({...readSignOut(root),since:'invalid'}))
 const check=cli(root,'check')
 assert.equal(check.status,1)
 assert.match(check.stdout,/Workshop/)
})
test('long ticket cannot be released with only its first hundred characters',t=>{
 const root=folder(t),id='a'.repeat(100)+'b'
 assert.ok(signOut(root,{who:'Workshop',task:'Edit',id}).ok)
 assert.throws(()=>signIn(root,id.slice(0,100)),/ticket/)
})
test('sheet keeps an emoji intact at the task display boundary',t=>{
 const root=folder(t)
 signOut(root,{who:'Workshop',task:'x'.repeat(199)+'😀'})
 assert.ok(readSignOut(root).task.isWellFormed())
})
test('missing session during lock acquisition leaves the folder available',async t=>{
 const {s,root}=await fixture(t)
 assert.throws(()=>s.acquireWrite('removed',root),{status:404})
 assert.equal(readSignOut(root),null)
})
test('busy database retry saves exactly one message after writer release',async t=>{
 const {s,id}=await fixture(t),other=new DatabaseSync(s.db.location())
 const send=()=>saveMessage(s,id,{submissionId:'retry',text:'Keep this'})
 s.db.exec('PRAGMA busy_timeout=1')
 try{other.exec('BEGIN IMMEDIATE');assert.throws(send,/busy|locked/i)}finally{other.close()}
 assert.equal(send().events.filter(e=>e.content.submissionId==='retry').length,1)
})
test('second backup after rename leaves first snapshot independently readable',async t=>{
 const {s,id}=await fixture(t),dir=folder(t),first=await backupDatabase(s.db,dir)
 const old=s.get(id).title
 s.db.prepare('UPDATE studio_chats SET title=? WHERE id=?').run('new',id)
 await backupDatabase(s.db,dir)
 const db=new DatabaseSync(first,{readOnly:true})
 try{assert.equal(db.prepare('SELECT title FROM studio_chats WHERE id=?').get(id).title,old)}finally{db.close()}
})
test('failed integrity check leaves no normal-looking restore candidate',async t=>{
 const {s}=await fixture(t),dir=folder(t)
 s.db.exec("PRAGMA foreign_keys=OFF; CREATE TABLE orphan(chat TEXT REFERENCES studio_chats(id)); INSERT INTO orphan VALUES ('missing')")
 await assert.rejects(backupDatabase(s.db,dir),/Backup failed/)
 assert.deepEqual(fs.readdirSync(dir).filter(x=>x.endsWith('.sqlite')),[])
})
for(const phase of ['builder','tester'])test(phase==='builder'?'restart does not count stale Builder as a completed review':'Tester crash preserves the first saved module on disk',async t=>{
 const lab=await faultLab({fault:'crash',at:phase})
 t.after(()=>lab.close())
 const result=await lab.run()
 assert.equal(result.ended,true)
 const detail=lab.studio().detail(lab.chatId())
 assert.ok(detail.events.some(e=>e.kind==='message'))
 if(phase==='tester')return assert.ok(fs.statSync(path.join(lab.studio().root(detail.project_id).root,'src/module-1.mjs')).size>0)
 assert.equal(detail.events.filter(e=>e.kind==='independent_review').length,0)
})

