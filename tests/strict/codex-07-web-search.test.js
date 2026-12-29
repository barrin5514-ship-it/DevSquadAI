import test from 'node:test'
import a from 'node:assert/strict'
import {ask,user} from './exam-support.js'
import {webSearch,searchPrompt} from '../../src/services/web-search.js'

const block=(i,host='example.org')=>'Title: Item '+i+'\nURL: https://'+host+'/'+i+'\nPublished: 2025-01-02T01:00Z\nHighlights:\nBody '+i
const rpc=text=>Response.json({result:{content:[{type:'text',text}]}})
const backup=results=>rpc(JSON.stringify({results}))
const hit={title:'Safe',url:'https://example.org/safe',excerpts:['one','two']}
function engine(reply,key=''){
 const calls=[]
 const search=webSearch(async(url,o)=>{
  const args=JSON.parse(o.body).params.arguments
  calls.push({url,args,headers:o.headers,redirect:o.redirect})
  return reply(url.includes('exa.ai'),args)
 },key)
 return {calls,run:(q='tea',w=q)=>search(q,w,new AbortController().signal)}
}
// Promise: web-search.js keeps five distinct pages and numbers the matching sources.
test('C61 duplicate hits do not displace the fifth source or shift citations',async()=>{
 const f=engine(()=>rpc([1,1,2,3,4,5,6].map(i=>block(i)).join('\n\n---\n\n')))
 const r=await f.run(),prompt=searchPrompt('tea',r)
 a.deepEqual(r.found.map(x=>x.url),[1,2,3,4,5].map(i=>'https://example.org/'+i))
 for(let i=1;i<=5;i++)a.ok(prompt.includes('['+i+'] Item '+i+'\nhttps://example.org/'+i+'\nPublished 2025-01-02\nBody '+i))
 a.doesNotMatch(prompt,/Item 6/);a.equal(f.calls.length,1)
})
// Safety: a search result pointing back to a local service is not a public source.
test('C62 discard numeric loopback aliases and local suffixes before deciding on fallback',async()=>{
 const f=engine(primary=>primary?rpc(['0x7f000001','127.1','pc.LAN.','box.home.arpa','localhost'].map((h,i)=>block(i,h)).join('\n\n---\n\n')):backup([hit]))
 const r=await f.run()
 a.deepEqual(r.found,[{url:hit.url,title:'Safe',date:'',text:'one\ntwo'}])
 a.equal(f.calls.length,2)
})
// Safety: untrusted backup results must not smuggle private links into a prompt.
test('C63 filter backup URLs after a primary outage and clean embedded controls',async()=>{
 const f=engine(primary=>primary?new Response(null,{status:503}):backup([
  ...['file:///x','https://name@example.org','http://[::1]/','https://host.internal/'].map(url=>({...hit,url})),
  {...hit,title:'\0Good\tTitle',excerpts:['A\r\nB\u0003','C']}]))
 const r=await f.run()
 a.deepEqual(r.found,[{title:'Good\tTitle',url:hit.url,date:'',text:'A\nB\nC'}])
})
// Promise: web-search.js warns about exhausted Exa credit even when the backup works.
test('C64 embedded credit refusal falls back without forwarding the key or raw error',async()=>{
 const f=engine(primary=>primary?Response.json({error:{message:'error (402) marker-42'}}):backup([hit]),'marker-42')
 const r=await f.run()
 a.match(r.note,/credit|quota|limit/i);a.equal(r.found[0].url,hit.url)
 a.equal(f.calls.length,2);a.equal(f.calls[0].headers['x-api-key'],'marker-42')
 a.doesNotMatch(JSON.stringify([r,f.calls[1],f.calls[0].args]),/marker-42/)
 a.ok(f.calls.every(c=>c.redirect==='error'))
})
// Promise: ASK_WEB_SEARCH says no guess when there are no results.
test('C65 rate limit followed by empty backup yields a useful limit error and no answer call',async t=>{
 const f=await ask(t,(_,url)=>url.includes('exa.ai')?new Response(null,{status:429}):backup([]))
 const {rows}=await f.send([user('weather')],'chat',{web:true})
 a.match(rows.at(-1).error,/limit|later|wait/i);a.ok(!rows.some(x=>x.done||x.text))
 a.deepEqual(f.calls.map(c=>new URL(c.url).hostname),['127.0.0.1','mcp.exa.ai','mcp.parallel.ai'])
})
// Safety: a failed follow-up rewrite must not send prior chat or file contents to search.
test('C66 rewrite outage falls back to current words and restores both files only locally',async t=>{
 const f=await ask(t,(body,url)=>{
  if(url.includes('exa.ai'))return rpc(block(1))
  if(!body.stream)throw Error('offline')
  return Response.json({done:true})
 })
 const {rows}=await f.send([user('private topic','file-A'),{role:'assistant',content:'private answer'},user('how\n  old?','file-B')],'chat',{web:true})
 a.ok(rows.at(-1).done)
 const [,rewrite,external,answer]=f.calls
 a.doesNotMatch(JSON.stringify(rewrite.body),/file-[AB]/)
 a.equal(external.body.params.arguments.query,'how old?')
 a.doesNotMatch(JSON.stringify(external),/private|file-[AB]/)
 a.deepEqual(answer.body.messages.map(m=>m.content.match(/file-[AB]/)?.[0]),[undefined,'file-A',undefined,'file-B'])
})
// Promise: web-search.js caps the text supplied from each page separately.
test('C67 long excerpts cannot crowd out later evidence or the owner question',async()=>{
 const r=await engine(()=>rpc(block(1).replace('Body 1','x'.repeat(2400)+'overflow')+'\n\n---\n\n'+block(2))).run()
 const prompt=searchPrompt('last question?',r)
 a.ok(prompt.includes('x'.repeat(2400)));a.doesNotMatch(prompt,/overflow/)
 a.ok(prompt.indexOf('Body 2')>prompt.indexOf('Item 1')&&prompt.endsWith('last question?'))
})
// Promise: web-search.js uses the owner request to decide whether to search for videos.
test('C68 hardware and game requests stay page-only despite rewritten video query',async()=>{
 const f=engine(()=>rpc(block(1)))
 for(const words of ['video cards','video games','video editing']){
  const r=await f.run('YouTube videos',words)
  a.deepEqual(r.videos,[]);a.equal(r.found.length,1)
 }
 a.equal(f.calls.length,3)
})
// Safety: unrelated domains cannot spoof YouTube entries, and repeated IDs waste slots.
test('C69 validate hosts and deduplicate short and watch links before limiting videos',async()=>{
 const ids=Array.from({length:7},(_,i)=>'abcdefghij'+i)
 const f=engine((primary)=>primary?rpc(block(1)):backup(['https://youtube.com.example.org/watch?v=invalidabcd','https://youtu.be/short','https://m.youtube.com/watch?v='+ids[0],...ids.map(id=>'https://youtu.be/'+id)].map(url=>({...hit,url}))))
 const r=await f.run('videos of tea')
 a.deepEqual(r.videos.map(v=>v.id),ids.slice(0,6));a.equal(r.note,'')
})
// Promise: web-search.js reports missing pages while keeping successful video results.
test('C70 video-only recovery names the clip without manufacturing a page citation',async()=>{
 const f=engine((primary,args)=>primary?rpc(''):backup(args.objective.includes('YouTube')?[{...hit,title:'Brew - YouTube',url:'https://youtu.be/abcdefghijk'}]:[]))
 const r=await f.run('tea videos')
 a.deepEqual(r.found,[]);a.deepEqual(r.videos,[{id:'abcdefghijk',title:'Brew'}])
 a.match(r.note,/page/i)
 const prompt=searchPrompt('tea videos',r)
 a.match(prompt,/Brew/);a.doesNotMatch(prompt,/\[1\]/)
})
