import test from 'node:test';
import assert from 'node:assert/strict';
import {ProviderAdapter} from '../src/providers/adapter.js';
import {providerDefinitions} from '../src/providers/config.js';
import {expansion} from '../src/providers/expansion.js';
const fixture=(id,send)=>new ProviderAdapter({...providerDefinitions[id],id,model:expansion[id].model,key:'test-only-secret',free:false,evaluationAccess:()=>true,requiresVerification:true,verificationReason:()=>null,verifyBeforeGenerate:()=>{},structured:true,reasoningEffort:'none'},{tokenLimit:256,fetchImpl:send});
test('Mistral billing denial identifies plan requirement without logging the response or retrying',async()=>{
 let n=0;
 const p=fixture('mistral',async()=>{n++;return Response.json({code:2314,message:'private organization'},{status:402})});
 await assert.rejects(p.generate('test','test'),e=>{
  assert.equal(e.diagnostics.errorKind,'payment_required');
  assert.equal(e.diagnostics.providerCode,'2314');
  assert.match(e.message,/account plan/);
  assert.ok(!JSON.stringify(e).includes('private organization'));
  return true;
 });
 assert.equal(n,1);
});
for(const id of ['mistral','nvidia','gemini'])test(id+' bounded draft transport',async()=>{
 const output='{"files":[{"path":"src/add.js","content":"export function add(a,b){return a+b;}"}]}';
 const p=fixture(id,async(url,opts)=>{
  const b=JSON.parse(opts.body);
  assert.equal(opts.redirect,'error');
  assert.equal(b.generationConfig?.maxOutputTokens??b.max_tokens,256);
  if(id==='gemini'){
   assert.equal(b.generationConfig.responseMimeType,'application/json');
   return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'hidden'},{text:output}]}}],usageMetadata:{promptTokenCount:20,candidatesTokenCount:32,thoughtsTokenCount:8,totalTokenCount:60}});
  }
  assert.equal(b.model,expansion[id].model);
  if(id==='nvidia')assert.equal(b.reasoning_effort,'none');
  return Response.json({choices:[{message:{content:output},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:40,total_tokens:60}});
 });
 const result=await p.generate('test','test');
 assert.equal(result.text,output);
 assert.equal(result.usage.output,40);
});
