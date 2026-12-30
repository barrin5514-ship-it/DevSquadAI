// SIMULATION: workers here are fixtures. No real AI is contacted.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {finished} from '../helpers/finished-build.js';

const own={name:'Pet grooming',words:'grooming, pet salon',text:'Ask for the size of the pet. A visit never overlaps another one.'};
const again=async(f,prompt)=>{f.s.retry(f.id,{requestId:crypto.randomUUID(),expectedVersion:f.s.get(f.id).version,mode:'new',prompt});return f.settle();};
const mine=(s,goal)=>s.skills.pick(goal).map(k=>k.name).filter(n=>n===own.name);

// Promise: studio-skills.js pick() says "Whole words only, with or without a plural ending" — a skill must not be chosen for a request that merely contains its word inside another word, and must be chosen for the plural.
test('F091 a skill word inside a longer word is not a match, but its plural is',async t=>{
 const {s}=await finished(t);
 s.skills.save({...own,words:'art, booking'});
 assert.deepEqual(s.skills.pick('Start a party poster.'),[],'art inside party is not a match');
 assert.deepEqual(s.skills.pick('Make a cart page.'),[],'art inside cart is not a match');
 assert.deepEqual(s.skills.pick('Show the artist list.'),[],'art inside artist is not a match');
 assert.deepEqual(mine(s,'A page about bookings.'),['Pet grooming'],'plural ending matches');
 assert.deepEqual(mine(s,'A page about a booking.'),['Pet grooming'],'singular matches');
 assert.deepEqual(mine(s,'A page about booking.'),['Pet grooming'],'word at the end of a sentence matches');
});

// Promise: studio-skills.js pick() matches words case-insensitively and across line breaks, and a multi-word phrase only matches when its words are next to each other.
test('F092 skill words match regardless of capitals and line breaks, and a phrase needs its words together',async t=>{
 const {s}=await finished(t);
 s.skills.save({...own,words:'time slot, pet salon'});
 assert.deepEqual(mine(s,'A TIME SLOT page.'),['Pet grooming'],'capitals match');
 assert.deepEqual(mine(s,'A time\nslot page.'),['Pet grooming'],'line break between the words of a phrase still matches');
 assert.deepEqual(mine(s,'A time slot page.'),['Pet grooming']);
 assert.deepEqual(s.skills.pick('A slot of time.'),[],'the words of a phrase in the wrong order do not match');
 assert.deepEqual(s.skills.pick('A pet and a salon.'),[],'the words of a phrase apart do not match');
});

// Promise: studio-skills.js pick() gives a skill with no words a small score so it is used for any request, but a skill whose words match more times wins, and at most three skills are chosen.
test('F093 a skill with no words is used for any request but loses to a real match, and at most three are chosen',async t=>{
 const {s}=await finished(t);
 s.skills.save({name:'Always',words:'',text:'Always do this.'});
 assert.deepEqual(s.skills.pick('Anything at all').map(k=>k.name),['Always'],'a skill with no words is used for any request');
 s.skills.save({...own,words:'grooming'});
 const picked=s.skills.pick('A grooming page.').map(k=>k.name);
 assert.equal(picked[0],'Pet grooming','a real match beats a skill with no words');
 assert.ok(picked.includes('Always'),'the skill with no words is still chosen when there is room');
 for(const n of [1,2,3])s.skills.save({name:'Extra '+n,words:'grooming',text:'Extra '+n});
 assert.equal(s.skills.pick('A grooming page.').length,3,'never more than three skills');
});

// Promise: studio-skills.js pick() puts the skill with more matching words first and, on a tie, a skill the owner wrote before a ready-made one.
test('F094 the skill with more matching words comes first, and on a tie the owner\'s own skill beats a ready-made one',async t=>{
 const {s}=await finished(t);
 s.skills.save({...own,words:'booking, appointment, calendar'});
 const picked=s.skills.pick('A booking page with an appointment calendar.').map(k=>k.name);
 assert.equal(picked[0],'Pet grooming','three matching words beat the ready-made skill\'s three? no: the owner\'s skill has three and the ready-made has three too, so the owner\'s skill wins the tie');
 assert.ok(picked.includes('Bookings and time slots'));
 const two=s.skills.pick('A booking page.').map(k=>k.name);
 assert.equal(two[0],'Pet grooming','on a tie the owner\'s skill comes before the ready-made one');
});

// Promise: studio-skills.js save() refuses a skill whose words are longer than the limit, and the limit is on the text the owner typed, not on the split words.
test('F095 the words limit is checked on what the owner typed, and a skill at the limit is accepted',async t=>{
 const {s}=await finished(t);
 const limit=s.skills.limits.words;
 const atLimit='a'.repeat(limit);
 const k=s.skills.save({...own,words:atLimit});
 assert.deepEqual(k.words,[atLimit],'a skill at the limit is saved');
 assert.throws(()=>s.skills.save({...own,name:'Too long',words:atLimit+'b'}),e=>e.status===400&&/words/i.test(e.message),'one character over the limit is refused');
 assert.throws(()=>s.skills.save({...own,name:'Spaces',words:' '.repeat(limit+1)}),e=>e.status===400,'spaces count toward the limit');
});

// Promise: studio-skills.js save() refuses a skill whose text is longer than the limit, and the error names the limit in plain words.
test('F096 the text limit is checked and a skill at the limit is accepted',async t=>{
 const {s}=await finished(t);
 const limit=s.skills.limits.text;
 const k=s.skills.save({...own,text:'x'.repeat(limit)});
 assert.equal(k.text.length,limit,'a skill at the limit is saved');
 assert.throws(()=>s.skills.save({...own,name:'Too long',text:'x'.repeat(limit+1)}),e=>e.status===400&&/6,000/.test(e.message),'one character over the limit is refused with the limit in the message');
});

// Promise: studio-skills.js save() refuses a skill whose name is longer than the limit, and a name at the limit is accepted.
test('F097 the name limit is checked and a name at the limit is accepted',async t=>{
 const {s}=await finished(t);
 const limit=s.skills.limits.name;
 const k=s.skills.save({...own,name:'n'.repeat(limit)});
 assert.equal(k.name.length,limit,'a name at the limit is saved');
 assert.throws(()=>s.skills.save({...own,name:'n'.repeat(limit+1)}),e=>e.status===400&&/80/.test(e.message),'one character over the limit is refused with the limit in the message');
});

// Promise: studio-skills.js save() refuses a skill whose name or text has no visible text, and a name that differs only in capitals or spaces from an existing one is refused as a duplicate.
test('F098 a skill with only spaces or invisible characters is refused, and a name that differs only in capitals is a duplicate',async t=>{
 const {s}=await finished(t);
 for(const bad of [{...own,name:'   '},{...own,name:'\u200b\u200b'},{...own,text:'   '},{...own,text:'\u200b'}])assert.throws(()=>s.skills.save(bad),e=>e.status===400,'invisible text is refused');
 s.skills.save(own);
 assert.throws(()=>s.skills.save({...own,name:'  PET GROOMING  '}),e=>e.status===409&&/already/i.test(e.message),'a name that differs only in capitals and spaces is a duplicate');
 assert.throws(()=>s.skills.save({...own,name:'pet grooming'}),e=>e.status===409,'a name that differs only in capitals is a duplicate');
});

// Promise: studio-skills.js save() refuses a skill that contains a credential, and the refusal is a plain message that does not repeat the secret.
test('F099 a skill that contains a credential is refused and the secret is not repeated back',async t=>{
 const {s}=await finished(t);
 const secret='sk-abcdefghijklmnopqrstuvwxyz123456';
 let message='';
 try{s.skills.save({...own,name:'Key',text:'Use '+secret});assert.fail('a credential must be refused');}catch(e){assert.equal(e.status,403);message=e.message;}
 assert.ok(message.length<200,'the message is short');
 assert.ok(!message.includes(secret),'the secret is not repeated in the message');
 assert.ok(!s.skills.list().some(k=>k.name==='Key'),'nothing is saved');
});

// Promise: studio-skills.js save() refuses a skill whose name or text has no visible text, and a name that differs only in capitals or spaces from an existing one is refused as a duplicate.
test('F100 a skill whose name is only spaces or invisible characters is refused, and a name that differs only in capitals is a duplicate',async t=>{
 const {s}=await finished(t);
 for(const bad of [{...own,name:'   '},{...own,name:'\u200b\u200b'},{...own,text:'   '},{...own,text:'\u200b'}])assert.throws(()=>s.skills.save(bad),e=>e.status===400,'invisible text is refused');
 s.skills.save(own);
 assert.throws(()=>s.skills.save({...own,name:'  PET GROOMING  '}),e=>e.status===409&&/already/i.test(e.message),'a name that differs only in capitals and spaces is a duplicate');
 assert.throws(()=>s.skills.save({...own,name:'pet grooming'}),e=>e.status===409,'a name that differs only in capitals is a duplicate');
});
