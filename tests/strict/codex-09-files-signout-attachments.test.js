import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {ProjectFiles} from '../../src/services/project-files.js'
import {signOut,signIn,readSignOut} from '../../src/services/sign-out.js'
import {temp,page} from './exam-support.js'

function folder(t){
 const base=temp(t),root=path.join(base,'work')
 fs.mkdirSync(root)
 function put(name,text){
  const file=path.join(root,name)
  fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text)
  return file
 }
 return {root,base,put,repo:new ProjectFiles(root)}
}
const owner={who:'Local fixture',task:'Check files'}
const patch=(path,content='replacement')=>({path,content})
const files=page('attachments','folder,read')
const entry=(path,body)=>({path,file:new File([body],path.split('/').at(-1))})

// Safety: private metadata and database sidecars must stay out of listings and worker patches.
test('C81 nested private paths are invisible and reject the entire mixed change set',t=>{
 const {repo,root,put}=folder(t)
 const hidden=['lib/.env','src/AuthToken.txt','nested/a.sqlite-wal','lib/Backups/a.js','nested/webhook-out.json']
 for(const name of hidden)put(name,'private')
 put('lib/visible.js','kept')
 a.deepEqual(repo.list(),['lib/visible.js'])
 for(const name of hidden){
  a.throws(()=>repo.read(name,50));a.throws(()=>repo.changes([patch('lib/visible.js'),patch(name)]))
  a.equal(fs.readFileSync(path.join(root,name),'utf8'),'private')
 }
 a.equal(repo.read('lib/visible.js',4).toString(),'kept')
})
// Promise: project-files.js snapshots fit a byte budget and omit references.
test('C82 skipped oversized and reference files leave space for later exact-fit Unicode',t=>{
 const {repo,put}=folder(t)
 put('a.txt','1234567');put('b.md','猫');put('c.txt','é');put('references/manual.txt','x');put('z.js','!')
 a.deepEqual(repo.snapshot(6),{truncated:true,files:[patch('b.md','猫'),patch('c.txt','é'),patch('z.js','!')]})
 a.throws(()=>repo.read('b.md',2));a.deepEqual(repo.read('b.md',3),Buffer.from('猫'))
 a.deepEqual(repo.list(),['a.txt','b.md','c.txt','references/manual.txt','z.js'])
})
// Safety: a new owner file created after patch preparation must survive the pending addition.
test('C83 stale addition collides with owner work and fresh replacement can be undone',t=>{
 const {repo,put,root}=folder(t)
 const name='nested/note.txt',request=[patch(name)]
 const [pending]=repo.changes(request),file=put(name,'owner')
 a.throws(()=>repo.apply(pending))
 a.equal(fs.readFileSync(file,'utf8'),'owner')
 const [fresh]=repo.changes(request)
 repo.apply(fresh);a.equal(fs.readFileSync(file,'utf8'),'replacement')
 repo.undo(fresh);a.equal(fs.readFileSync(file,'utf8'),'owner')
 a.deepEqual(fs.readdirSync(path.join(root,'nested')),['note.txt'])
})
// Safety: a different spelling of the same private webhook file cannot give a worker access.
test('C84 case aliases of the private webhook file stay inaccessible on case-insensitive disks',t=>{
 const {repo,root,put}=folder(t)
 const original=put('webhook-out.json','private marker')
 const aliases=['webhook-out.json','WEBHOOK-OUT.JSON','Webhook-Out.json']
 const accessible=aliases.filter(name=>fs.existsSync(path.join(root,name)))
 const exposed=accessible.filter(name=>{
  try{return repo.read(name,100).toString()==='private marker'}catch{return false}
 })
 const writable=accessible.filter(name=>{
  try{return repo.changes([patch(name)]).length>0}catch{return false}
 })
 a.deepEqual(repo.list(),[]);a.equal(fs.readFileSync(original,'utf8'),'private marker')
 a.deepEqual({exposed,writable},{exposed:[],writable:[]})
})
// Safety: Windows aliases, device names and streams cannot redirect writes or collide.
test('C85 reject ambiguous path pairs and dangerous nested targets without creating folders',t=>{
 const {repo,root,put}=folder(t)
 const file=put('mine.txt','owner')
 for(const name of ['dir/CoM9.log','dir/AUX','dir/name.','dir /file','dir/x:stream','dir\\x','../other','dir//x'])
  a.throws(()=>repo.changes([patch('mine.txt'),patch(name)]))
 a.throws(()=>repo.changes([patch('Dir/New.txt'),patch('dir/new.TXT')]))
 a.deepEqual(fs.readdirSync(root),['mine.txt']);a.equal(fs.readFileSync(file,'utf8'),'owner')
})
// Safety: a delayed sign-in from the same tool cannot release its next assignment.
test('C86 stale ticket replay after reacquisition leaves the new claim byte-for-byte intact',t=>{
 const {root,repo,put}=folder(t)
 put('notes.md','owner')
 const before=repo.fingerprint(),first=signOut(root,owner)
 a.ok(first.ok&&signIn(root,first.claim.id))
 const next=signOut(root,owner),file=path.join(root,'.devsquad-sign-out','claim.json')
 const bytes=fs.readFileSync(file)
 a.ok(next.ok);a.notEqual(first.claim.id,next.claim.id);a.throws(()=>signIn(root,first.claim.id))
 a.deepEqual(fs.readFileSync(file),bytes);a.deepEqual(readSignOut(root),next.claim)
 a.equal(repo.fingerprint(),before);a.ok(signIn(root,next.claim.id))
 a.deepEqual(fs.readdirSync(root),['notes.md'])
})
// Safety: an oversized damaged claim must remain held even when its apparent ID is known.
test('C87 valid JSON above the claim size bound cannot authorize release or a second take',t=>{
 const {root,put}=folder(t)
 const bytes=JSON.stringify({id:'known',who:'x'.repeat(5000)})
 const file=put('.devsquad-sign-out/claim.json',bytes)
 a.equal(readSignOut(root).id,null);a.throws(()=>signIn(root,'known'))
 a.equal(signOut(root,owner).ok,false)
 a.equal(fs.readFileSync(file,'utf8'),bytes)
})
// Promise: ASK_FILES_AND_SWAP lists more than 200 files while omitting protected subtrees.
test('C88 large folders retain the last file but exclude nested hidden and generated entries',async()=>{
 const visible=Array.from({length:207},(_,i)=>entry('docs/'+String(i).padStart(3,'0')+'.txt','line-'+i))
 const hidden=['.git','.tmp','node_modules','dist','build','coverage','__pycache__'].map(n=>entry('docs/src/'+n+'/omit.txt','hidden'))
 const result=await files.folder([...hidden,...visible.slice().reverse()])
 a.doesNotMatch(result.text,/omit|hidden/)
 a.deepEqual(result.text.split('\n').filter(x=>x.startsWith('docs/')),visible.map(v=>v.path))
 a.ok(result.text.endsWith('line-206'))
 for(const [i,v] of visible.entries())a.ok(result.text.includes(v.path+'\nline-'+i+'\n')||result.text.endsWith(v.path+'\nline-'+i))
})
// Promise: attachments.js reads BOM-marked Windows text and omits binary bodies.
test('C89 mixed folder keeps both encodings and lists binary by name only',async()=>{
 const data=[entry('src/a.txt',Buffer.from('\ufeff雪\r\nλ','utf16le')),entry('src/b.txt','\ufeffolé'),entry('src/c.bin','omit\0me')]
 const result=await files.folder(data)
 a.match(result.text,/src\/a.txt\n雪\r\nλ/);a.match(result.text,/src\/b.txt\nolé/)
 a.equal(result.text.split('src/c.bin').length,2);a.doesNotMatch(result.text,/omit|\uFEFF/)
 await a.rejects(files.read(data[2].file))
})
// Safety: an incomplete UTF-8 sequence at true EOF must not silently drop bytes as valid text.
test('C90 distinguish a deliberate read cap from a damaged short text file',async()=>{
 const prefix='x'.repeat(399999)
 const long=await files.read(entry('long.txt',prefix+'猫').file)
 a.ok(long.text.startsWith(prefix));a.match(long.text.slice(prefix.length),/cut|truncat|longer/i)
 const damaged=entry('short.txt',Buffer.from([65,66,0xe7,0x8c]))
 let text
 try{text=(await files.read(damaged.file)).text}catch{return}
 a.notEqual(text,'AB','Unreadable final bytes disappeared without warning')
})

