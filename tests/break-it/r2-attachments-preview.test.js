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
import {saveMessage} from '../../src/services/studio-conversations.js'
import {createHash,randomUUID} from 'node:crypto'
function attach({s,id},file){
 return saveMessage(s,id,{text:'Use this reference',submissionId:'file',attachments:[file]})
}
test('empty text attachment cannot silently accompany the message',async t=>{
 const f=await fixture(t)
 assert.throws(()=>attach(f,{name:'brief.md',content:''}),{status:400})
})
test('one oversized Unicode code point beyond four KB rejects the whole message',async t=>{
 const f=await fixture(t)
 assert.throws(()=>attach(f,{name:'brief.md',content:'a'.repeat(4093)+'😀'}),{status:400})
 assert.equal(f.s.detail(f.id).events.some(e=>e.kind==='message'),false)
})
test('a text file marked as audio is not silently reclassified',async t=>{
 const f=await fixture(t)
 assert.throws(()=>attach(f,{kind:'audio',name:'notes.txt',content:'song'}),{status:400})
})
test('video metadata cannot relabel a saved PNG as a movie',async t=>{
 const f=await fixture(t),relative='references/'+randomUUID()+'.png'
 const data=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
 fs.mkdirSync(path.join(f.root,'references'),{recursive:true})
 fs.writeFileSync(path.join(f.root,relative),data)
 assert.throws(()=>attach(f,{name:'clip.mp4',path:relative,hash:createHash('sha256').update(data).digest('hex'),kind:'video',mime:'video/mp4'}),{status:400})
})
test('invalid UTF-8 in a project reference cannot enter the saved prompt',async t=>{
 const {s,id,root}=await fixture(t)
 fs.writeFileSync(path.join(root,'brief.txt'),Buffer.from([0xc3,0x28]))
 assert.throws(()=>saveMessage(s,id,{submissionId:'ref',text:'Read',references:['brief.txt']}),{status:400})
})
async function preview(t,html='<title>First</title>'){
 const {lab,p,root}=await fixture(t),service=lab.runtime().team.preview,file=path.join(root,'index.html')
 fs.writeFileSync(file,html)
 const start=()=>service.authorizeStatic(p,'http://127.0.0.1:0')
 return {service,p,file,start}
}
test('stop and restart serves replacement bytes at the new generation',async t=>{
 const {service,p,file,start}=await preview(t),first=await start()
 service.revoke(p)
 fs.writeFileSync(file,'<title>Second</title>')
 const second=await start()
 assert.notEqual(second.generation,first.generation)
 const response=await fetch(service.current(p,second.generation).origin,{headers:{Connection:'close'}})
 assert.equal(await response.text(),'<title>Second</title>')
})
test('a missing entry after startup is no longer ready after probing',async t=>{
 const {service,p,file,start}=await preview(t),first=await start()
 fs.unlinkSync(file)
 await service.probe(service.current(p,first.generation))
 assert.equal(service.status(p).state,'unavailable')
})
test('zero-byte HTML does not promise a ready preview',async t=>{
 const {start}=await preview(t,'')
 try{assert.notEqual((await start()).state,'ready')}catch(e){if(![400,403,404,422].includes(e.status))throw e}
})
test('late request receipt does not erase already recorded usage',async t=>{
 const {s,id}=await fixture(t)
 s.event(id,'api_usage',{executionId:'x',input:70,output:30,estimatedCostUSD:0.12},'deepseek')
 s.event(id,'api_request_started',{executionId:'x'},'deepseek')
 assert.equal(s.usage.summary(id).input,70)
})
test('historical negative cost cannot reduce known spending',async t=>{
 const {s,id}=await fixture(t)
 for(const estimatedCost of [1,-1])s.event(id,'worker_report',{usage:{estimatedCost}},'deepseek')
 assert.equal(s.usage.summary(id).knownEstimatedUSD,1)
})

