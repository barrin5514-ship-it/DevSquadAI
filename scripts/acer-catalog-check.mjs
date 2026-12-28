import {classifyProviderFailure} from '../src/providers/diagnostics.js';
import {parseEnv} from 'node:util';
import {readFileSync} from 'node:fs';
const env=parseEnv(readFileSync(new URL('../.env',import.meta.url),'utf8'));
import {expansion} from '../src/providers/expansion.js';
for(const [name,url] of Object.entries({groq:'https://api.groq.com/openai/v1/models',gemini:'https://generativelanguage.googleapis.com/v1beta/models',nvidia:'https://integrate.api.nvidia.com/v1/models',mistral:'https://api.mistral.ai/v1/models',openrouter:'https://openrouter.ai/api/v1/models/user'})){
 if(process.argv[2]&&name!==process.argv[2])continue;
 const key=env[name.toUpperCase()+'_API_KEY'];
 if(!key){console.log(name,'unconfigured');continue}
 try{
 const r=await fetch(url,{headers:name==='gemini'?{'x-goog-api-key':key}:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(10000)});
 const d=await r.json().catch(()=>({}));
 if(!r.ok){
  const reason=classifyProviderFailure(r.status,d);
  console.log(name,r.status,reason);
  if(reason==='network_access_denied')console.log('Provider denied network access. Check the network with your administrator or provider support. Key and model availability remain unverified.');
  process.exitCode=1;
  continue;
 }
 const models=(d.data||d.models||[]).map(m=>(m.id||m.name).replace(/^models\//,''));
 const target=name==='openrouter'?'nvidia/nemotron-3.5-lightning:free':env[name.toUpperCase()+'_MODEL']??expansion[name]?.model;
 console.log(name,r.status,models.length,target||'unset',target&&models.includes(target),models.filter(x=>name==='nvidia'?x.includes('nemotron'):/^codestral|^gemini-.*flash$/.test(x)).slice(0,6));
 }catch{console.log(name,'connection failed')}
}


