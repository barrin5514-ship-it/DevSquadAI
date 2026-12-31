// SIMULATION: workers here are fixtures. No real AI is contacted.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {finished} from './helpers/finished-build.js';

const names=['Pages that look designed','Screens that are easy to use'];
const again=async(f,prompt)=>{f.s.retry(f.id,{requestId:crypto.randomUUID(),expectedVersion:f.s.get(f.id).version,mode:'new',prompt});return f.settle();};
const watch=f=>{const seen=[],call=f.s.workers.call;f.s.workers.call=(agent,packet,...rest)=>{seen.push(packet);return call(agent,packet,...rest);};return seen;};
const shop='A bike shop booking page. Customers book an appointment, see the price, and staff sign in.';

test('a page request gets both design skills on top of its three topic skills',async t=>{
 const {s}=await finished(t);
 assert.equal(s.skills.pick(shop).length,3,'the topic skills keep their three places');
 assert.deepEqual(s.skills.design(shop).map(k=>k.name),names);
 assert.ok(s.skills.pick(shop+' website dashboard app').every(k=>!names.includes(k.name)),'design never takes a topic place');
});
test('work without screens gets no design advice, but a change to a project with pages does',async t=>{
 const {s}=await finished(t);
 assert.deepEqual(s.skills.design('A script that renames photos.'),[]);
 assert.deepEqual(s.skills.design('A script that renames photos.',['rename.mjs','README.md']),[]);
 assert.deepEqual(s.skills.design('Fix the spelling.',['public/index.html']).map(k=>k.name),names);
});
test('Builder, Tester and Reviewer all get the design advice, and the chat says so once',async t=>{
 const f=await finished(t),seen=watch(f),done=await again(f,'Build a website for a bakery.');
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.deepEqual([...new Set(seen.map(p=>p.phase))].sort(),['builder','reviewer','tester']);
 for(const p of seen){assert.deepEqual(p.design.items.map(k=>k.name),names);assert.match(p.design.note,/owner's request/i);}
 const told=done.events.filter(e=>e.kind==='design_chosen').at(-1);
 assert.deepEqual(told.content.design.items.map(k=>k.name),names);
});
test('the owner can change a design skill, or switch it off and it is not sent',async t=>{
 const f=await finished(t),seen=watch(f),found=f.s.skills.list().filter(k=>names.includes(k.name));assert.equal(found.length,2);
 f.s.skills.save({id:found[0].id,name:found[0].name,words:found[0].words.join(', '),text:'Always green.'});
 f.s.skills.turn(found[1].id,{on:false});await again(f,'Build a website for a bakery.');
 assert.deepEqual(seen[0].design.items,[{name:names[0],text:'Always green.'}]);
 f.s.skills.turn(found[0].id,{on:false});const from=seen.length;await again(f,'Build a website for a florist.');
 assert.ok(seen.length>from&&seen.slice(from).every(p=>p.design===undefined));
});
test('switching a design skill off during a build does not change that build halfway',async t=>{
 const f=await finished(t),seen=watch(f);f.onCall(phase=>{if(phase==='tester')for(const k of f.s.skills.list().filter(k=>names.includes(k.name)))f.s.skills.turn(k.id,{on:false});});
 await again(f,'Build a website for a bakery.');assert.ok(seen.length>=3&&seen.every(p=>p.design?.items.length===2));
});
test('advice never starts between the Builder and the Reviewer of the same work',async t=>{
 const f=await finished(t,{files:[]}),call=f.s.workers.call,seen=[];
 f.s.workers.call=async(agent,packet,...rest)=>{seen.push(packet);const r=await call(agent,packet,...rest);if(packet.phase==='builder')r.files.push({path:'menu.html',content:'<h1>Menu</h1>'});return r;};
 const done=await again(f,'Make a menu for a restaurant.');assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.ok(seen.length>=3&&seen.every(p=>p.design===undefined));
 const from=seen.length;await again(f,'Add the soups.');assert.ok(seen.length>from&&seen.slice(from).every(p=>p.design?.items.length===2),'the next request knows the project has a page');
});
