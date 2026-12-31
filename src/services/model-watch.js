import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {cliEnvironment} from './cli-hello.js';
import {nemotronModel} from './nemotron-worker.js';

// Says which model each AI uses and whether a newer one is out. The two lists it
// reads are public: no key, account, project or name is sent with the request.
const MODELS='https://openrouter.ai/api/v1/models',CLAUDE_CODE='https://registry.npmjs.org/@anthropic-ai/claude-code/latest';
const DAY=86400000,RETRY=3600000,safe=/^[a-z0-9][a-z0-9._:/-]{0,100}$/i;
const plain=value=>typeof value==='string'&&safe.test(value)?value.split('/').at(-1):null;

// Two models are compared only when they are the same kind, such as Opus with Opus.
function kind(value){
 const id=plain(value);let m;if(!id)return null;
 if(m=/^claude-([a-z]+)-(\d{1,2})(?:[.-](\d{1,2}))?(?:-\d{8})?$/.exec(id))return {key:'claude-'+m[1],version:[+m[2],+(m[3]||0)]};
 if(m=/^gpt-(\d+)(?:\.(\d+))?-([a-z]+)$/.exec(id))return {key:'gpt-'+m[3],version:[+m[1],+(m[2]||0)]};
 if(m=/^nemotron-(\d+)(?:\.(\d+))?-([a-z0-9-]+(?::free)?)$/.exec(id))return {key:'nemotron-'+m[3],version:[+m[1],+(m[2]||0)]};
 return null;
}
export function newest(model,list){
 const own=kind(model);if(!own)return null;let best=null,top=own.version;
 for(const item of list){const k=kind(item?.id);if(k?.key===own.key&&(k.version[0]-top[0]||k.version[1]-top[1])>0){best=item;top=k.version;}}
 return best&&{id:plain(best.id),released:Number.isSafeInteger(best.created)?new Date(best.created*1000).toISOString():null};
}
export function modelName(value){
 let id=plain(value);if(!id)return null;const free=id.endsWith(':free');id=id.replace(/:free$/,'').replace(/-\d{8}$/,'').replace(/^(claude-[a-z]+-\d{1,2})-(\d{1,2})$/,'$1.$2');
 const words=id.split('-').map(w=>w==='deepseek'?'DeepSeek':w==='gpt'?'GPT':w==='vl'?'VL':w[0].toUpperCase()+w.slice(1));
 return (words[0]==='GPT'?words[0]+'-'+words.slice(1).join(' '):words.join(' '))+(free?' (free)':'');
}
// Claude Code names its model in its own records. Text written by the model is never used.
export function reportedModel(raw){
 let start=null,most=null;
 for(const line of String(raw).split(/\r?\n/)){
  let e;try{e=JSON.parse(line);}catch{continue;}
  if(e?.type==='system'&&e.subtype==='init')start=plain(e.model)||start;
  if(e?.type==='result'&&e.modelUsage&&typeof e.modelUsage==='object')most=Object.entries(e.modelUsage).filter(([id])=>plain(id)).sort((a,b)=>(b[1]?.outputTokens||0)-(a[1]?.outputTokens||0))[0]?.[0]||most;
 }
 return start||most;
}
const readVersion=exe=>new Promise(resolve=>{if(!exe||!fs.existsSync(exe))return resolve(null);execFile(exe,['--version'],{env:cliEnvironment(),windowsHide:true,timeout:10000,maxBuffer:64000},(error,out)=>resolve(error?null:/\d+\.\d+\.\d+/.exec(String(out))?.[0]||null));});
const older=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]<y[i];return false;};

export class ModelWatch{
 constructor(team,{fetchImpl=fetch,clock=Date.now,codexHome=id=>team.studio.workers?.profiles?.home(id),claudeVersion=()=>readVersion(team.studio.workers?.transport?.executables?.claude)}={}){
  Object.assign(this,{team,fetch:fetchImpl,clock,codexHome,claudeVersion,file:path.join(path.dirname(team.config.database),'model-list.json'),triedAt:-Infinity,pending:null,failed:false});
 }
 saved(){
  if(this.list)return this.list;
  try{if(fs.statSync(this.file).size<1000000){const v=JSON.parse(fs.readFileSync(this.file,'utf8'));if(Array.isArray(v.models)&&Number.isFinite(Date.parse(v.checkedAt)))this.list=v;}}catch{/* Looked up again below. */}
  return this.list||null;
 }
 async read(url){
  const r=await this.fetch(url,{headers:{accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('unavailable');
  const text=await r.text();if(text.length>8000000)throw Error('too large');return JSON.parse(text);
 }
 refresh(){
  return this.pending??=(async()=>{
   this.triedAt=this.clock();
   try{
    const [catalog,release]=await Promise.allSettled([this.read(MODELS),this.read(CLAUDE_CODE)]);
    if(catalog.status==='rejected'||!Array.isArray(catalog.value?.data))throw Error('unavailable');
    const models=catalog.value.data.filter(m=>typeof m?.id==='string'&&/^(anthropic|openai|deepseek|nvidia)\//.test(m.id)&&plain(m.id)&&!/:(batch|tee)$/.test(m.id)).map(m=>({id:m.id,created:m.created}));
    const latest=release.status==='fulfilled'&&/^\d+\.\d+\.\d+$/.test(release.value?.version)?release.value.version:this.saved()?.claudeCode||null;
    this.list={checkedAt:new Date(this.clock()).toISOString(),models,claudeCode:latest};this.failed=false;
    try{fs.writeFileSync(this.file+'.tmp',JSON.stringify(this.list));fs.renameSync(this.file+'.tmp',this.file);}catch{/* Kept in memory until the next start. */}
   }catch{this.failed=true;}
   finally{this.pending=null;}
  })();
 }
 lastUsed(agent){
  const r=this.team.studio.db.prepare("SELECT json_extract(evidence,'$.model') model,created_at FROM studio_executions WHERE agent=? AND json_extract(evidence,'$.model') IS NOT NULL ORDER BY created_at DESC LIMIT 1").get(agent);
  return plain(r?.model)?{model:r.model,at:r.created_at}:null;
 }
 // Codex starts with the first model its own saved list shows for the account.
 codex(id){
  try{const file=path.join(this.codexHome(id),'models_cache.json');if(fs.statSync(file).size>5000000)return null;return plain(JSON.parse(fs.readFileSync(file,'utf8')).models.filter(m=>m.visibility==='list'&&Number.isFinite(m.priority)).sort((a,b)=>a.priority-b.priority)[0]?.slug);}catch{return null;}
 }
 async status({force=false}={}){
  const age=this.clock()-Date.parse(this.saved()?.checkedAt||0);
  if(force||age>DAY&&this.clock()-this.triedAt>RETRY||this.pending)await this.refresh();
  const saved=this.saved(),models=saved?.models||[],claude=this.lastUsed('claude-code'),installed=await this.claudeVersion().catch(()=>null);
  const row=(id,model,source,extra={})=>{const found=newest(model,models);return {id,model:model||null,name:modelName(model),source,newer:found&&{...found,name:modelName(found.id)},...extra};};
  const flash=models.filter(m=>/^deepseek\/deepseek-v[\d.]+-flash(-\d{4})?$/.test(m.id)).sort((a,b)=>b.created-a.created)[0],deepseek=this.team.paid?.settings?.model||'deepseek-flash';
  return {checkedAt:saved?.checkedAt||null,problem:this.failed,rows:[
   row('claude-code',claude?.model,'last_run',{usedAt:claude?.at||null,update:installed&&saved?.claudeCode&&older(installed,saved.claudeCode)?{installed,latest:saved.claudeCode}:null}),
   ...['codex-personal','codex-school'].map(id=>row(id,this.codex(id),'default')),
   row('deepseek',deepseek,'setting',{follows:deepseek==='deepseek-flash'&&flash?modelName(flash.id):null}),
   row('nemotron',nemotronModel,'setting')]};
 }
}
