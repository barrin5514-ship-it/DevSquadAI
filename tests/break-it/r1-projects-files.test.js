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
import {projectFile} from '../../src/services/workspace-inspection.js'

async function project(t,name='Pages'){
 const f=await lab(t),s=f.studio(),{id}=s.project({name})
 return {s,id,root:s.root(id).root,preview:f.runtime().team.preview}
}
test('create preserves emoji apostrophe and ampersand in project list',async t=>{
 const name="Zoë's 🐢 & tea",{s,id}=await project(t,name)
 assert.equal(s.list().projects.find(p=>p.id===id).name,name)
})
test('create rejects a name consisting entirely of invisible zero width spaces',async t=>{
 const s=(await lab(t)).studio()
 assert.throws(()=>s.project({name:'\u200b\u200b'}),{status:400})
})
test('connect refuses a quoted folder inside protected app storage',async t=>{
 const f=await lab(t),s=f.studio(),p=s.project({name:'Anchor'})
 const folder=path.join(s.root(p.id).root,'[r1] café')
 fs.mkdirSync(folder)
 assert.throws(()=>f.runtime().team.projectConnections.inspect({kind:'folder',folder:'"'+folder+'"',name:'Existing'}),{status:403})
})
test('delete prevents stale tabs from adding new messages',async t=>{
 const {s,id}=await project(t),chat=s.create(id,'',true)
 s.deleteProject(id,{approvedBy:'owner',confirm:true})
 let refused=false
 try{s.message(chat.id,{text:'New task',submissionId:'after-delete'})}
 catch(e){assert.ok([403,404,409,410].includes(e.status));refused=true}
 const saved=s.detail(chat.id).events.some(e=>e.content?.submissionId==='after-delete')
 assert.deepEqual({refused,saved},{refused:true,saved:false})
})
for(const [label,data,status] of [
 ['multibyte text one byte over limit',Buffer.from('é'.repeat(65536)+'!'),413],
 ['binary with final NUL at viewer limit',Buffer.concat([Buffer.alloc(131071,65),Buffer.of(0)]),415],
 ['invalid UTF-8 binary without NUL',Buffer.alloc(2048,255),415]
])test('viewer refuses '+label,async t=>{
 const {s,id,root}=await project(t)
 fs.writeFileSync(path.join(root,'notes.txt'),data)
 assert.throws(()=>projectFile(s,id,'notes.txt'),{status})
})
test('manual edit while reviewer is working cannot earn approval',async t=>{
 let file
 const f=await lab(t,{at:'reviewer',fault:good=>{
  file=path.join(f.studio().root(f.studio().get(f.chatId()).project_id).root,'src/module-1.mjs')
  fs.appendFileSync(file,'// edited by hand')
  return JSON.stringify(good)
 }})
 const r=await f.run()
 assert.ok(file&&r.ended)
 if(r.status==='awaiting_owner'&&f.sent.filter(x=>x.phase==='reviewer').length===1)
  assert.throws(()=>f.studio().accept(f.chatId()),{status:409})
 else assert.ok(r.status==='paused'||f.sent.filter(x=>x.phase==='reviewer').length>1)
})
for(const change of ['missing','changed'])test('preview of '+change+' selected page never substitutes index',async t=>{
 const {id,root,preview}=await project(t),file=path.join(root,'second.html')
 fs.writeFileSync(path.join(root,'index.html'),'wrong')
 fs.writeFileSync(file,'original')
 const a=await preview.authorizeStatic(id,'http://127.0.0.1:0','second.html')
 const session=preview.current(id,a.generation)
 if(change==='missing')fs.unlinkSync(file)
 else fs.writeFileSync(file,'replacement')
 await preview.probe(session)
 if(change==='missing')assert.equal(preview.status(id).state,'unavailable')
 else assert.equal(preview.staticFile(session.staticProject,session.entry).toString(),'replacement')
})
