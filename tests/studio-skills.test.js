// SIMULATION: workers here are fixtures. No real AI is contacted.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {finished} from './helpers/finished-build.js';

const own={name:'Pet grooming',words:'grooming, pet salon',text:'Ask for the size of the pet. A visit never overlaps another one.'};
const again=async(f,prompt)=>{f.s.retry(f.id,{requestId:crypto.randomUUID(),expectedVersion:f.s.get(f.id).version,mode:'new',prompt});return f.settle();};

test('ready-made skills are listed, readable and on',async t=>{
 const {s}=await finished(t),list=s.skills.list();assert.ok(list.length>=6);
 for(const k of list){assert.ok(k.builtIn&&k.on&&k.name&&k.text.length>100&&k.text.length<=s.skills.limits.text,k.name);assert.ok(k.words.length,k.name);}
});
test('only skills whose words are in the request are chosen, at most three, best match first',async t=>{
 const {s}=await finished(t);
 assert.deepEqual(s.skills.pick('Change the page text.'),[]);
 const names=s.skills.pick('A bike shop booking page. Customers book an appointment time slot and staff sign in to see bookings.').map(k=>k.name);
 assert.equal(names[0],'Bookings and time slots');assert.ok(names.includes('Staff sign-in'));assert.ok(names.length<=3);
 s.skills.save({...own,words:'art'});assert.deepEqual(s.skills.pick('Start a party poster.'),[],'part of a longer word is not a match');
 for(const n of [1,2,3,4])s.skills.save({name:'Always '+n,words:'',text:'Always '+n});assert.equal(s.skills.pick('Anything at all').length,3);
});
test('the owner can add, change, switch off and remove a skill',async t=>{
 const {s}=await finished(t),k=s.skills.save(own);assert.deepEqual(s.skills.pick('A pet salon page').map(x=>x.name),['Pet grooming']);
 s.skills.save({...own,id:k.id,text:'New advice.'});assert.equal(s.skills.pick('grooming')[0].text,'New advice.');
 s.skills.turn(k.id,{on:false});assert.deepEqual(s.skills.pick('grooming'),[]);s.skills.turn(k.id,{on:true});
 s.skills.remove(k.id);assert.ok(!s.skills.list().some(x=>x.id===k.id));assert.throws(()=>s.skills.turn(k.id,{on:true}),/not found/i);
});
test('a ready-made skill can be changed and put back, not lost',async t=>{
 const {s}=await finished(t),[first]=s.skills.list();
 s.skills.save({id:first.id,name:first.name,words:first.words.join(', '),text:'My version.'});assert.deepEqual([s.skills.list()[0].text,s.skills.list()[0].changed],['My version.',true]);
 s.skills.remove(first.id);assert.deepEqual(s.skills.list()[0],first);
});
test('bad or private skills are refused in plain words',async t=>{
 const {s}=await finished(t);
 for(const bad of [{...own,name:' '},{...own,text:''},{...own,text:'x'.repeat(s.skills.limits.text+1)},{...own,name:'n'.repeat(200)},{...own,words:5},{...own,extra:1},{...own,id:'nope'}])assert.throws(()=>s.skills.save(bad),e=>e.status>=400&&e.status<500&&e.message.length<200);
 s.skills.save(own);assert.throws(()=>s.skills.save(own),/already/i);
 assert.throws(()=>s.skills.save({...own,name:'Key',text:'Use sk-abcdefghijklmnopqrstuvwxyz123456'}),/credential/i);
});
test('every worker gets the chosen skills, the owner sees which, and nothing extra is sent otherwise',async t=>{
 const f=await finished(t);assert.ok(f.sent.every(x=>x.skills===undefined));f.s.skills.save(own);
 const from=f.sent.length,done=await again(f,'Add a pet salon banner.');assert.equal(done.status,'awaiting_owner',done.state.alert);
 const sent=f.sent.slice(from);assert.deepEqual([...new Set(sent.map(x=>x.phase))].sort(),['builder','reviewer','tester']);
 for(const x of sent){assert.deepEqual(x.skills.items,[{name:own.name,text:own.text}]);assert.match(x.skills.note,/owner's request/i);}
 assert.equal(done.events.filter(e=>e.kind==='skills_chosen').length,1);
});
test('a skill edited during a build does not change that build halfway',async t=>{
 const f=await finished(t),k=f.s.skills.save(own),from=f.sent.length;f.onCall(phase=>{if(phase==='tester')f.s.skills.save({...own,id:k.id,text:'Changed.'});});
 await again(f,'Add a pet salon banner.');assert.deepEqual([...new Set(f.sent.slice(from).map(x=>x.skills.items[0].text))],[own.text]);
 const next=f.sent.length;f.onCall(()=>{});await again(f,'Change the pet salon banner.');assert.equal(f.sent[next].skills.items[0].text,'Changed.');
});
test('a build that needed fixes offers its problems as the start of a new skill',async t=>{
 const f=await finished(t);f.s.skills.save(own);assert.equal(f.s.skills.lesson(f.id),null);
 let bad=true;f.setResult(o=>bad&&!o?.builderSmoke?(bad=false,{executed:true,passed:false,count:3,failed:1,exitCode:1,summary:'1 failed',names:[],failures:['Two visits could overlap at 10:00.']}):null);
 const done=await again(f,'Add a pet salon banner.');assert.equal(done.status,'awaiting_owner',done.state.alert);
 const draft=f.s.skills.lesson(f.id);assert.equal(draft.words,'grooming, pet salon');assert.match(draft.text,/Two visits could overlap at 10:00/);assert.equal(f.s.skills.list().filter(k=>!k.builtIn).length,1,'nothing is saved until the owner says so');
});
