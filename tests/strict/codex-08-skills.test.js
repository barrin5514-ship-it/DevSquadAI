import test from 'node:test'
import a from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import path from 'node:path'
import fs from 'node:fs'
import {simulation} from './simulation.js'
import {page} from './exam-support.js'
const {readFile}=page('skills').workspaceSkills
const skill=(name,words='quartz',text='Inspect edges.')=>({name,words,text})
function fixture(t){
 const {s,calls,dir,runs}=simulation(t)
 const workspace=path.join(dir,'projects')
 const tree=()=>fs.existsSync(workspace)?fs.readdirSync(workspace,{recursive:true}):[]
 const before=tree()
 function saved(...items){
  const disk=new DatabaseSync(path.join(dir,'data/db.sqlite'),{readOnly:true})
  try{
   const rows=disk.prepare('SELECT id,name,words,text,is_on FROM studio_skills ORDER BY id').all()
   a.deepEqual(rows.map(row=>({...row,words:row.words.split(',').map(w=>w.trim()).filter(Boolean)})),
    items.map(({id,name,words,text,on})=>({id,name,words,text,is_on:Number(on)})).sort((x,y)=>x.id<y.id?-1:1))
   for(const table of ['projects','studio_events'])a.equal(disk.prepare('SELECT count(*) n FROM '+table).get().n,0)
   a.deepEqual(tree(),before);a.deepEqual([calls,runs],[[],[]])
  }finally{disk.close()}
 }
 return {k:s.skills,saved}
}
// Promise: skills.js fills the form from a file and studio-skills.js matches whole phrases.
test('C71 imported repeated terms normalize once and match plural phrases across whitespace',t=>{
 const {k,saved}=fixture(t)
 const input=readFile('\uFEFF---\r\nname: rock-kit\r\nwords: gem box, GEM BOX, quartz\r\n---\r\nKeep étiquettes.\r\n---\r\nMore.')
 const item=k.save({...input})
 a.deepEqual(item.words,['gem box','quartz']);a.equal(item.text,'Keep étiquettes.\n---\nMore.')
 a.deepEqual(k.pick('GEM\nboxes!'),[{id:item.id,name:'rock kit',text:item.text}])
 a.deepEqual(k.pick('agem boxy'),[]);saved(item)
})
// Safety: an empty trigger list must not absorb another header and silently disable advice.
test('C72 blank words before description still means every request',t=>{
 const {k,saved}=fixture(t)
 const item=k.save({...readFile('---\nname: Edges\nwords:\ndescription: Inspect edges\n---\nUse a ruler.')})
 saved(item);a.equal(item.text,'Inspect edges\n\nUse a ruler.')
 a.deepEqual(item.words,[]);a.deepEqual(k.pick('quartz').map(x=>x.id),[item.id])
})
// Safety: an empty description must not put trigger metadata into worker instructions.
test('C73 empty description followed by words leaves Markdown body intact',t=>{
 const {k,saved}=fixture(t)
 const item=k.save({...readFile('---\nname: Notes\ndescription:\nwords: quartz\n---\nKeep both sides.')})
 saved(item);a.deepEqual(k.pick('quartz'),[{id:item.id,name:'Notes',text:'Keep both sides.'}])
})
// Promise: studio-skills.js keeps a disabled skill off through a change.
test('C74 edit a disabled skill and re-enable only its replacement trigger',t=>{
 const {k,saved}=fixture(t),old=k.save(skill('Original'))
 k.turn(old.id,{on:false})
 const edit=k.save({...skill('Revised','jasper','Compare sizes.'),id:old.id})
 a.equal(edit.on,false);a.deepEqual(k.pick('jasper quartz'),[]);saved(edit)
 const on=k.turn(old.id,{on:true})
 a.deepEqual(k.pick('quartz'),[]);a.deepEqual(k.pick('jasper'),[{id:old.id,name:'Revised',text:'Compare sizes.'}]);saved(on)
})
// Safety: a conflicting rename must leave both the disabled and the enabled record intact.
test('C75 padded case collision rolls back a multi-field edit',t=>{
 const {k,saved}=fixture(t),one=k.save(skill('North')),two=k.turn(k.save(skill('South')).id,{on:false})
 a.throws(()=>k.save({...skill('  nOrTh ','','Replaced'),id:two.id}))
 a.deepEqual(k.find(two.id),two);a.deepEqual(k.find(one.id),one);saved(one,two)
})
// Safety: stale editor actions must never resurrect a removed skill over a replacement.
test('C76 remove and recreate under the same name then replay old save and toggle',t=>{
 const {k,saved}=fixture(t),old=k.save(skill('Notes'))
 k.remove(old.id)
 const fresh=k.save(skill('Notes','jasper','New advice'))
 a.notEqual(fresh.id,old.id)
 a.throws(()=>k.save({...skill('Notes'),id:old.id}));a.throws(()=>k.turn(old.id,{on:false}))
 a.deepEqual(k.find(fresh.id),fresh);saved(fresh)
})
// Promise: studio-skills.js chooses the best three, favoring owner advice on ties.
test('C77 duplicate triggers do not outscore real matches and disabled advice frees a slot',t=>{
 const {k,saved}=fixture(t),one=k.save(skill('One','booking, BOOKING, booking')),two=k.save(skill('Two','booking, quartz')),three=k.save(skill('Three','booking, quartz, jade')),always=k.save(skill('Fallback',''))
 const names=()=>k.pick('booking quartz jade').map(x=>x.name)
 a.deepEqual(names(),['Three','Two','One'])
 const off=k.turn(three.id,{on:false})
 a.deepEqual(names(),['Two','One','Bookings and time slots']);saved(one,two,off,always)
})
// Promise: studio-skills.js uses whole words, including non-English words.
test('C78 literal punctuation and Unicode neighbors cannot broaden matches',t=>{
 const {k,saved}=fixture(t),item=k.save(skill('Patterns','a+b, café, [gem]'))
 for(const goal of ['aaab','茶café','café2','gem'])a.deepEqual(k.pick(goal),[])
 for(const goal of ['A+B','CAFÉ!','[gem]'])a.deepEqual(k.pick(goal).map(x=>x.id),[item.id])
 saved(item)
})
// Safety: restoring an original must not create two indistinguishable skills.
test('C79 reusing a renamed built-in name cannot cause duplicates on restore',t=>{
 const {k,saved}=fixture(t),original=k.list()[0]
 const changed=k.save({...skill('Alternate advice'),id:original.id})
 let custom
 try{custom=k.save(skill(original.name))}catch(error){
  a.ok(error.status>=400&&error.status<500);saved(changed);a.deepEqual(k.find(original.id),changed);return
 }
 try{k.remove(original.id)}catch(error){
  a.ok(error.status>=400&&error.status<500);saved(changed,custom);a.deepEqual(k.find(original.id),changed);return
 }
 const remaining=k.find(custom.id)
 a.deepEqual({...remaining,name:custom.name},custom)
 a.deepEqual(k.find(original.id),original);saved(remaining)
 const names=k.list().map(x=>x.name.toLowerCase())
 a.equal(new Set(names).size,names.length)
})
// Safety: invalid switches and oversized replacement text must not reset a saved override.
test('C80 rejected edits preserve exact-limit advice until explicit restore',t=>{
 const {k,saved}=fixture(t),original=k.list()[0]
 const edit=k.save({...skill('Custom','quartz','ü'.repeat(k.limits.text)),id:original.id})
 a.equal(edit.text.length,k.limits.text)
 for(const on of [0,'false',null])a.throws(()=>k.turn(edit.id,{on}))
 a.throws(()=>k.save({...skill('Custom','',edit.text+'!'),id:edit.id}))
 saved(edit);k.remove(edit.id);saved();a.deepEqual(k.find(edit.id),original)
})

