import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ProviderAdapter} from '../src/providers/adapter.js';

const model='deepseek-flash';
const sse=obj=>`data: ${JSON.stringify(obj)}\n\n`;
function makeStream({visible='x'.repeat(5619),reasoning=null,tokenFrames=false,wireNoise=0}){
 const chunks=tokenFrames?Array.from({length:Math.ceil(visible.length/3)},(_,i)=>sse({id:'chatcmpl-offline-frame-fixture',object:'chat.completion.chunk',created:1794333100,model,system_fingerprint:'fp-offline-fixture',choices:[{index:0,delta:{content:visible.slice(i*3,i*3+3)},logprobs:null,finish_reason:null}],usage:null})):Array.from({length:Math.ceil(visible.length/60000)},(_,i)=>sse({model,choices:[{delta:{content:visible.slice(i*60000,i*60000+60000)}}]}));
 if(wireNoise)chunks.unshift(...Array.from({length:wireNoise},()=>':'+'h'.repeat(1000000)+'\n\n'));
 if(reasoning)for(let i=0;i<reasoning.length;i+=60000)chunks.push(sse({model,choices:[{delta:{reasoning_content:reasoning.slice(i,i+60000)}}]}));
 chunks.push(sse({model,choices:[{delta:{},finish_reason:'stop'}],usage:{prompt_tokens:100,completion_tokens:10,total_tokens:110}}));
 chunks.push('data: [DONE]\n\n');
 return {chunks,bytes:Buffer.byteLength(chunks.join(''))};
}
async function run(opts){
 const stream=makeStream(opts),chunks=stream.chunks.map(s=>Buffer.from(s));
 const adapter=new ProviderAdapter({streamLimits:opts?.limits,id:'deepseek',base:'https://api.deepseek.com',model,key:'fixture-key',free:true,inputPrice:0.3,outputPrice:1.2},{fetchImpl:async()=>new Response(new ReadableStream({start(c){for(const b of chunks)c.enqueue(b);c.close();}}),{status:200,headers:{'content-type':'text/event-stream'}}),timeout:5000,tokenLimit:4096});
 const body={model,messages:[{role:'system',content:'fixture'},{role:'user',content:'fixture'}],thinking:{type:'disabled'},response_format:{type:'json_object'},stream:true,stream_options:{include_usage:true},max_tokens:4096};
 const hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
 try{return {passed:true,result:await adapter.generateStudio(body,hash),rawBytes:stream.bytes};}catch(error){return {passed:false,error,rawBytes:stream.bytes};}
}
test('a valid visible answer survives a reasoning-heavy SSE stream above the old raw 512k cap',async()=>{
 const normal=await run({}),heavy=await run({reasoning:'r'.repeat(600000)});
 assert.equal(normal.passed,true);assert.equal(normal.rawBytes,5858);assert.equal(heavy.passed,true);assert.ok(heavy.rawBytes>600000);assert.equal(heavy.result.text.length,5619);assert.equal(heavy.result.finishReason,'stop');assert.equal(heavy.result.usage.input,100);
});
test('a genuinely oversized visible answer fails with a bounded, clear answer_limit',async()=>{
 const r=await run({visible:'y'.repeat(520000),limits:{answer:512000}});assert.equal(r.passed,false);assert.equal(r.error.code,'answer_limit');assert.equal(r.error.diagnostics.deepseekResponse.failedCheck,'answer_limit');assert.match(r.error.message,/visible answer/i);
});
test('a parser failure or answer-limit breach cancels the reader and aborts the transport',async()=>{
 for(const mode of ['malformed','answer']){
  let cancelled=0,requestSignal=null;
  const chunk=mode==='malformed'?Buffer.from('data: {broken-json}\n\n'):Buffer.from(sse({model,choices:[{delta:{content:'z'.repeat(520000)}}]}));
  const body=new ReadableStream({start(c){c.enqueue(chunk);},cancel(){cancelled++;}});
  const adapter=new ProviderAdapter({id:'deepseek',base:'https://api.deepseek.com',model,key:'fixture-key',free:true,inputPrice:0.3,outputPrice:1.2},{fetchImpl:async(_url,options)=>{requestSignal=options.signal;return new Response(body,{status:200,headers:{'content-type':'text/event-stream'}});},timeout:5000,tokenLimit:4096});
  const request={model,messages:[{role:'system',content:'fixture'},{role:'user',content:'fixture'}],thinking:{type:'disabled'},response_format:{type:'json_object'},stream:true,stream_options:{include_usage:true},max_tokens:4096},hash=createHash('sha256').update(JSON.stringify(request)).digest('hex');
  await assert.rejects(()=>adapter.generateStudio(request,hash));
  assert.equal(cancelled,1,mode);assert.equal(requestSignal.aborted,true,mode);
 }
});
test('oversized decoded data still fails before acceptance despite the transport allowance',async()=>{
 const r=await run({reasoning:'r'.repeat(4100000)});assert.equal(r.passed,false);assert.equal(r.error.code,'body_limit');assert.equal(r.error.diagnostics.deepseekResponse.failedCheck,'body_limit');assert.match(r.error.message,/payload safety limit/i);assert.equal(r.error.diagnostics.deepseekResponse.limitKind,'payload');assert.equal(r.error.diagnostics.deepseekResponse.limits.payload,4000000);
});

test('an allowed Builder answer completes when ordinary token-sized SSE envelopes exceed two megabytes',async()=>{
 const visible=JSON.stringify({report:'Fixture Builder completed',files:[{path:'index.html',content:'<!doctype html><main>'+ 'a'.repeat(23800)+'</main>'}]});
 const result=await run({visible,tokenFrames:true});
 assert.ok(result.rawBytes>2000000);
 assert.ok(Buffer.byteLength(visible)<512000);
 assert.equal(result.passed,true,result.error?.code);
 assert.equal(result.result.text,visible);
 assert.equal(result.result.finishReason,'stop');
 assert.equal(result.result.usage.total,110);
});

test('excessive SSE framing still hits the finite wire limit with safe observed counters',async()=>{
 const result=await run({wireNoise:9});
 assert.equal(result.passed,false);
 assert.equal(result.error.code,'body_limit');
 const meta=result.error.diagnostics.deepseekResponse;
 assert.ok(meta.rawStreamBytes>meta.limits.frame);
 assert.equal(meta.limits.raw,32000000);
 assert.equal(meta.limitKind,'frame');
 assert.equal(meta.completionObserved,false);
 assert.equal(meta.usageReported,false);
 assert.equal(meta.visibleAnswerBytes,0);
});
