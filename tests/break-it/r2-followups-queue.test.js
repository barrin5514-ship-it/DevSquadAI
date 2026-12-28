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
import {saveMessage,editInstruction,conversationContext} from '../../src/services/studio-conversations.js'
import {hashText} from '../../src/services/project-files.js'
async function queue(t){
 const f=await fixture(t),{s,id}=f
 s.change(id,'running',{phase:'tester'},'fixture')
 const item=saveMessage(s,id,{text:'Add dark mode',submissionId:'dark',attachments:[{name:'tone.txt',content:'blue'}]}).instructionQueue[0]
 assert.equal(item.stage,'tester')
 return {...f,key:item.id}
}
test('switching sessions cannot cancel a queued instruction by its numeric ID',async t=>{
 const {s,id,p,key}=await queue(t)
 assert.throws(()=>editInstruction(s,s.create(p,'',true).id,key,{version:0,cancel:true}),{status:409})
 assert.equal(s.detail(id).instructionQueue[0].status,'queued')
})
test('cancelled queued attachment stays out of worker context',async t=>{
 const {s,id,key}=await queue(t)
 editInstruction(s,id,key,{version:0,cancel:true})
 assert.deepEqual(conversationContext(s,id).files,[])
})
test('editing a blocked plan change clears the previous explanation',async t=>{
 const {s,id,key}=await queue(t)
 s.event(id,'instruction_blocked',{messageId:key,reason:'Choose one'})
 assert.equal(editInstruction(s,id,key,{version:0,text:'Add light mode'}).instructionQueue[0].reason,null)
})
test('an invisible queue edit cannot erase the instruction',async t=>{
 const {s,id,key}=await queue(t)
 assert.throws(()=>editInstruction(s,id,key,{version:0,text:'\u200b'}),{status:400})
})
test('a stale owner answer cannot replace a newer question with identical wording',async t=>{
 const {s,id}=await fixture(t)
 s.change(id,'paused',{ownerQuestion:{id:'new',text:'Which color?'}},'fixture')
 assert.throws(()=>s.answerQuestion(id,{questionId:'old',answer:'Blue'}),/no longer current/)
})
test('multiple choice refuses a repeated selection even beside a distinct choice',async t=>{
 const {s,id}=await fixture(t)
 s.change(id,'paused',{ownerQuestion:{id:'pick',type:'multiple',choices:['A','B']}},'fixture')
 assert.throws(()=>s.answerQuestion(id,{questionId:'pick',selections:['A','B','A']}),/distinct/)
})
async function revision(t,previous,hash){
 const {s,id,root}=await fixture(t),file=path.join(root,'home.html')
 fs.writeFileSync(file,'latest')
 s.db.prepare('INSERT INTO studio_revisions VALUES (?,?,?,?,?,?,?,?)').run('r',id,'home.html',previous,'latest',hash,hashText('latest'),new Date().toISOString())
 s.change(id,'paused',{},'fixture')
 return {file,undo:()=>s.rollback(id,{revisionId:'r',confirm:true})}
}
test('Undo refuses corrupted prior content and keeps the current file',async t=>{
 const {file,undo}=await revision(t,'corrupt',hashText('original'))
 try{undo()}catch(e){assert.equal(e.status,409)}
 assert.equal(fs.readFileSync(file,'utf8'),'latest')
})
test('Undo restores a previously empty file without deleting it',async t=>{
 const {file,undo}=await revision(t,'',hashText(''))
 undo()
 assert.equal(fs.readFileSync(file,'utf8'),'')
})
for(const check of ['plan','title'])test(check==='plan'?'finished task plan is retired before a new follow-up':'follow-up title does not split an emoji at character 100',async t=>{
 const {lab,s}=await fixture(t,check==='plan'?{task:null}:{})
 await lab.run()
 const id=lab.chatId()
 assert.equal(s.get(id).status,'awaiting_owner')
 const before=s.get(id).state.plan
 saveMessage(s,id,{text:'x'.repeat(99)+'😀 finish',submissionId:'next'})
 if(check==='plan'){assert.ok(before);assert.notDeepEqual(s.get(id).state.plan,before)}
 else assert.ok(s.get(id).title.isWellFormed()&&!s.get(id).title.includes('\ufffd'))
})

