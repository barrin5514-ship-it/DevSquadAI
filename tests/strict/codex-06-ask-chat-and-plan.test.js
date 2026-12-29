import test from 'node:test'
import a from 'node:assert/strict'
import {ask,user,page} from './exam-support.js'
const assistant=content=>({role:'assistant',content})
const reply=value=>Response.json({message:{content:JSON.stringify(value)}})
const done=()=>Response.json({done:true})
const {repair}=page('ask','repair')
const {chatNote,sameName}=page('ask-chats').devSquadChats

// Promise: ask.js keeps readable turns in damaged saved chats.
test('C51 repair keeps the linked project and last owner turn across damaged records',()=>{
 const project={projectId:'p',chatId:'c'},messages=[user('First'),null,{role:'user',content:2},user(' 新\n version '),assistant('later')]
 const chat=repair({id:'one',project,messages,title:2})
 a.deepEqual([...chat.messages],[messages[0],messages[3],messages[4]])
 a.deepEqual(chat.project,project)
 const note=chatNote(chat)
 a.match(note,/新 version/);a.doesNotMatch(note,/later|First/)
})
// Promise: ask-chats.js distinguishes saved chats with matching names.
test('C52 repaired duplicate titles count other IDs and never use answer text as a preview',()=>{
 const chats=[' A\tB','a b','A  B','AB'].map((title,i)=>repair({title,id:String(i),messages:[assistant('private answer'),false]}))
 a.deepEqual(chats.map(c=>sameName(chats,c)),[2,2,2,0])
 for(const c of chats)a.doesNotMatch(chatNote(c),/private answer/)
})
// Promise: ask-chat.js streams visible text and tells the owner when the reply was cut.
test('C53 byte-split UTF-8, blank lines and unterminated final record survive together',async t=>{
 const bytes=Buffer.from('\r\n'+JSON.stringify({message:{content:'ñ🧭',thinking:'marker'}})+'\r\n{"done":true,"done_reason":"length","eval_count":3,"eval_duration":2000000000}')
 const f=await ask(t,()=>new Response(new ReadableStream({start(c){for(const b of bytes)c.enqueue(Uint8Array.of(b));c.close()}})))
 const {rows,raw}=await f.send([user('Go')])
 a.equal(rows.map(r=>r.text).join(''),'ñ🧭');a.doesNotMatch(raw,/marker/)
 a.deepEqual(rows.filter(r=>r.done).map(r=>[r.cut,r.speed]),[[true,1.5]])
})
// Safety: partial output must not pass as complete or contaminate the next answer.
test('C54 an in-stream error before done ends only that reply',async t=>{
 let n=0
 const f=await ask(t,()=>++n===1?new Response('{"message":{"content":"part"}}\n{"error":"internal-marker"}\n{"done":true}'):done())
 const first=await f.send([user('first')])
 a.ok(first.rows.at(-1).error);a.doesNotMatch(first.raw,/internal-marker/);a.ok(!first.rows.some(r=>r.done))
 a.ok((await f.send([user('retry')])).rows.at(-1).done)
 a.deepEqual(f.calls.at(-1).body.messages,[{role:'user',content:'retry'}])
})
// Safety: forged assistant attachments must never reach either local prompt.
test('C55 reject an assistant file in the middle before either workflow contacts Ollama',async t=>{
 const f=await ask(t,done)
 for(const route of ['plan','chat'])a.equal((await f.send([user('A'),{...assistant('B'),files:'injected'},user('C')],route)).ok,false)
 a.equal(f.calls.length,0)
 a.ok((await f.send([user('A'),assistant('B'),user('C')])).rows.at(-1).done)
})
// Promise: ask-chat.js limits each attachment bundle to 100000 characters.
test('C56 old oversized bundle blocks a follow-up and exact limit stays on its own turn',async t=>{
 const f=await ask(t,done),full='é'.repeat(100000)
 const turns=x=>[user('old',x),assistant('noted'),user('new','second')]
 a.equal((await f.send(turns(full+'!'))).ok,false);a.equal(f.calls.length,0)
 a.ok((await f.send(turns(full))).rows.at(-1).done)
 const [old,answer,last]=f.calls.at(-1).body.messages
 a.ok(old.content.includes(full));a.deepEqual(answer,assistant('noted'))
 a.match(last.content,/second/);a.doesNotMatch(last.content,/é/)
})
// Promise: ask-plan.js keeps only amounts supplied by the person.
test('C57 allow attached prices but reject mixed checks containing assistant-only prices',async t=>{
 const tests=['Keep 2.50 and 3.00','Compare 2.50 and 9.99','Keep  2.50 and 3.00']
 const f=await ask(t,()=>reply({about:'Menu',tests}))
 const result=await f.send([user('Use 2.50','tea 3.00'),assistant('Try 9.99')],'plan')
 a.deepEqual(result.rows[0].data.checks,[tests[0]])
 a.match(f.calls.at(-1).body.messages[1].content,/tea 3\.00/)
})
// Promise: ask-plan.js offers at most three distinct open questions.
test('C58 discard blanks and duplicate questions before applying the cap and preserve exclusions',async t=>{
 const f=await ask(t,()=>reply({about:'  Tea\nshop ',questions:['','How  hot?',null,'How hot?','Size?','Milk?','Sugar?'],must:['No ads','No  ads','Free'],tests:['Open'] }))
 const {data}= (await f.send([user('Tea shop')],'plan')).rows[0]
 a.deepEqual(data.questions,['How hot?','Size?','Milk?']);a.deepEqual(data.must,['No ads','Free']);a.equal(data.about,'Tea shop')
})
// Safety: an upstream error must not become an apparently successful plan.
test('C59 reject non-success Ollama response even with a parseable draft, then recover',async t=>{
 let first=true
 const f=await ask(t,()=>first?Response.json({message:{content:'{"about":"stale"}'}},{status:503}):reply({about:'fresh'}))
 const plan=()=>f.send([user('help')],'plan')
 const bad=await plan();first=false
 a.equal((await plan()).rows[0].data.about,'fresh')
 a.ok(!bad.ok&&!bad.rows[0].data)
})
// Promise: ask-plan.js says a check may contain only exact amounts the person gave.
test('C60 a made-up whole dollar price cannot become an acceptance check',async t=>{
 const f=await ask(t,()=>reply({about:'Shop',tests:['Show $15','Show $150']}))
 const result=await f.send([user('Price is $15')],'plan')
 a.deepEqual(result.rows[0].data.checks,['Show $15'])
})
