import test from 'node:test';
import assert from 'node:assert/strict';
import {ProviderAdapter} from '../src/providers/adapter.js';
import {providerDefinitions} from '../src/providers/config.js';
const cfg={...providerDefinitions.groq,id:'groq',key:'mock-only',model:'openai/gpt-oss-120b',free:true};
test('Groq network denial is distinct from key failure and does not retry',async()=>{
 let calls=0;
 const adapter=new ProviderAdapter(cfg,{fetchImpl:async()=>{
  calls++;
  return Response.json({error:{message:'Access denied. Please check your network settings.'}},{status:403});
 }});
 await assert.rejects(adapter.check(),e=>e.httpStatus===403&&e.diagnostics.errorKind==='network_access_denied'&&/Groq denied network/.test(e.message));
 assert.equal(calls,1);
});
test('Groq configured model lookup and completion contract',async()=>{
 const adapter=new ProviderAdapter(cfg,{fetchImpl:async(url,opts)=>{
  if(url===cfg.base+'/models')return Response.json({data:[{id:cfg.model}]});
  assert.equal(url,cfg.base+'/chat/completions');
  const body=JSON.parse(opts.body);
  assert.equal(body.model,cfg.model);
  assert.equal(body.max_completion_tokens,64);
  return Response.json({choices:[{message:{content:'19'},finish_reason:'stop'}],usage:{prompt_tokens:8,completion_tokens:1}});
 },tokenLimit:64});
 assert.equal((await adapter.check()).connectivity,'verified');
 assert.equal((await adapter.generate('Answer briefly','12+7')).text,'19');
});
