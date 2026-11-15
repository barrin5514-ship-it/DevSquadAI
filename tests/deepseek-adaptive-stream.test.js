import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deepseekStream,streamLimits} from '../src/providers/deepseek-stream.js';
import {ProviderAdapter} from '../src/providers/adapter.js';
const frame=content=>Buffer.from('data: '+JSON.stringify({model:'deepseek-flash',choices:[{delta:{content}}]})+'\n\n');
const end=Buffer.from('data: {"choices":[{"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":2,"total_tokens":3}}\n\ndata: [DONE]\n\n');

test('large valid answer exceeds the old visible cap without keeping raw frames',()=>{
 const stream=deepseekStream();for(let i=0;i<100;i++)stream.write(frame('x'.repeat(12000)));stream.write(end);
 assert.equal(stream.end().choices[0].message.content.length,1200000);
 assert.ok(stream.metadata().peakPendingBytes<131072);
});
test('adaptive overhead accepts useful frames but not an endless keepalive stream',()=>{
 const good=deepseekStream(()=>{},{base:16384,raw:1000000});
 for(let i=0;i<2000;i++)good.write(frame('x'));good.write(end);assert.equal(good.end().choices[0].message.content.length,2000);
 const bad=deepseekStream(()=>{},{base:16384,raw:1000000});
 assert.throws(()=>{for(let i=0;i<20000;i++)bad.write(Buffer.from(':alive\n\n'));},e=>e.code==='body_limit');
 assert.equal(bad.metadata().limitKind,'wire');assert.equal(bad.metadata().completionObserved,false);
});
test('event, frame and visible limits are independent and finite',()=>{
 for(const [limits,chunk,kind] of [[{events:2},Buffer.from(':x\n\n'),'events'],[{frame:128},frame('x'.repeat(200)),'frame'],[{answer:100},frame('x'.repeat(200)),null]]){
  const stream=deepseekStream(()=>{},limits);assert.throws(()=>{for(let i=0;i<3;i++)stream.write(chunk);});assert.equal(stream.metadata().limitKind,kind);
 }
 assert.throws(()=>streamLimits({raw:Infinity}));assert.throws(()=>streamLimits({answer:16000001}));
});
test('fragmented UTF-8 is preserved and an interrupted frame never completes',()=>{
 const stream=deepseekStream();for(const byte of frame('purple ☕'))stream.write(Buffer.from([byte]));stream.write(end);
 assert.equal(stream.end().choices[0].message.content,'purple ☕');
 const partial=deepseekStream();partial.write(frame('partial'));assert.throws(()=>partial.end(),e=>e.code==='missing_done');assert.equal(partial.metadata().usageReported,false);
});
test('a sustained stream has bounded parser memory and no accumulated raw response',()=>{
 const stream=deepseekStream(),chunk=Buffer.from(': heartbeat\n\n');const before=process.memoryUsage().heapUsed;
 // Useful content earns allowance; the much larger framing is discarded.
 for(let i=0;i<20000;i++){stream.write(frame('x'));stream.write(chunk);}
 stream.write(end);assert.equal(stream.end().choices[0].message.content.length,20000);
 const growth=process.memoryUsage().heapUsed-before;
 assert.ok(growth<32*1024*1024,'heap growth '+growth);assert.ok(stream.metadata().peakPendingBytes<1024);
});
test('an absolute duration limit stops an active stream without claiming completion',async()=>{
 let cancelled=false;
 const adapter=new ProviderAdapter({id:'deepseek',model:'deepseek-flash',key:'fixture',free:true,streamLimits:{duration:30}},{timeout:1000,fetchImpl:async()=>new Response(new ReadableStream({start(c){c.enqueue(frame('partial'));},cancel(){cancelled=true;}}))});
 await assert.rejects(()=>adapter.request('https://api.deepseek.com/chat/completions',{stream:true}),e=>e.code==='timeout'&&e.diagnostics.deepseekResponse.failedCheck==='duration_limit'&&!e.diagnostics.deepseekResponse.completionObserved);
 assert.equal(cancelled,true);
});
