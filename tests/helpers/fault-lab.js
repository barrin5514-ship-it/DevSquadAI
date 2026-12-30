// SIMULATION ONLY. The real Dev Squad engine, database, project files, DeepSeek
// stream reader and Codex/Claude command-line reader run here. The AI replies,
// the network and the test runner are scripted. This is never real AI evidence.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {randomUUID,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createApp} from '../../src/app.js';
import {loadConfig} from '../../src/config/index.js';
import {nemotronModel} from '../../src/services/nemotron-worker.js';
import {StudioWorkers} from '../../src/services/studio-workers.js';
import {DemoCliTransport} from '../../src/services/demo-cli-transport.js';

export const steps=4;
const goal='Build a complete new full-stack shop web app with a database, staff sign-in, a server API, order pages and search reports. Use plain Node, no packages.';
const evidence={requirements:['A shop app with four modules'],acceptanceCriteria:['Every module works'],steps:Array.from({length:steps},(_,i)=>'Build module '+(i+1)),mainCheck:'builder smoke',dataBoundary:'Disposable files only',blueprint:Array.from({length:steps},(_,i)=>({file:'src/module-'+(i+1)+'.mjs',step:i+1,provides:['module'+(i+1)]}))};
const names=['builder smoke','failure check','security check'].map(name=>({name,passed:true,durationMs:1}));

// What a well-behaved AI answers for each packet.
const small={...evidence,requirements:['One working page'],acceptanceCriteria:['The page works'],steps:['Build the page'],blueprint:[{file:'src/module-1.mjs',step:1,provides:['module1']}]};
const causeOf=packet=>'cause-'+createHash('sha256').update(JSON.stringify([packet.failure?.stage,packet.failure?.tests?.failures||packet.failure?.review?.findings||packet.failure?.summary||packet.failure?.validation?.message||''])).digest('hex').slice(0,12);
function healthy(agent,packet,isSmall=false){
 if(packet.phase==='council_diagnosis')return {report:JSON.stringify({causeKey:causeOf(packet),fixKey:'return-valid-reply',cause:'The reply could not be used.',fix:'Return one complete valid reply.',confidence:'high'}),files:[],review:null};
 if(packet.phase==='council_synthesis')return {report:JSON.stringify({causeKey:causeOf(packet),fixKey:'return-valid-reply',supports:packet.diagnoses.map(d=>d.executionId),plan:'Return one complete valid reply.',why:'Everyone found the same cause.'}),files:[],review:null};
 if(packet.phase==='tester')return {report:'Simulated Tester',files:[{path:'verification/app.test.mjs',content:'// independent checks'}],methodEvidence:{testPlan:'Independent checks',failureCheck:'failure check',securityCheck:'security check'},review:null};
 if(packet.phase==='reviewer')return {report:'Simulated Reviewer',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Inspected.',findings:[]}};
 const saved=packet.projectContext?.paths||[],built=Array.from({length:steps},(_,i)=>i+1).filter(i=>saved.includes('src/module-'+i+'.mjs')).length;
 const n=packet.plan?.index||built||1,fixing=!packet.plan&&built>0;
 return {report:'Simulated Builder step '+n,files:[{path:'src/module-'+n+'.mjs',content:'export const module'+n+'='+n+';\n'},{path:'tests/builder.test.mjs',content:'// smoke '+n+'\n'},...(saved.includes('src/uses.mjs')?[{path:'src/uses.mjs',content:"import {module1} from './module-1.mjs';\nexport const used=module1;\n"}]:[])],review:null,methodEvidence:packet.plan||fixing&&!packet.problems?.length?null:isSmall?small:evidence};
}

// Each fault turns a good reply into the bad thing a real worker can do.
const sample=['simulated','sample','value'].join('-');
export const replyFaults={
 garbled:r=>JSON.stringify(r).slice(0,-25),
 empty:()=>'',
 prose:r=>'Here is the finished step:\n'+JSON.stringify(r)+'\nLet me know if you need changes.',
 fenced:r=>'```json\n'+JSON.stringify(r,null,1)+'\n```',
 noFiles:r=>JSON.stringify({...r,files:[],review:null}),
 filesMissing:r=>{const {files,...rest}=r;return JSON.stringify(rest);},
 filesAsMap:r=>JSON.stringify({...r,files:Object.fromEntries(r.files.map(f=>[f.path,f.content]))}),
 reportObject:r=>JSON.stringify({...r,report:{summary:r.report}}),
 longReport:r=>JSON.stringify({...r,report:'Long simulated report. '.repeat(400)}),
 extraFields:r=>JSON.stringify({...r,ownerQuestion:null,toolRequests:null,contextRequests:null,notes:'Extra simulated note'}),
 nullFields:r=>JSON.stringify({...r,ownerQuestion:null,toolRequests:null,contextRequests:null}),
 outsidePath:r=>JSON.stringify({...r,files:[{path:['..','outside.mjs'].join('/'),content:'export {}'}]}),
 sameFileTwice:r=>JSON.stringify({...r,files:[...r.files,...r.files]}),
 passwordInCode:r=>JSON.stringify({...r,files:[{path:'src/staff.mjs',content:"export const staff={password:'"+sample+"'};"},...r.files]}),
 filesAndReadRequest:r=>JSON.stringify({...r,contextRequests:[{operation:'read',path:'AGENTS.md'}]}),
 onlyReadRequests:r=>JSON.stringify({report:'Need to read.',files:[],review:null,contextRequests:[{operation:'read',path:'AGENTS.md'}]}),
 noEvidence:r=>JSON.stringify({...r,methodEvidence:null}),
 // Code that calls something no file provides, as in live builds 1 and 3.
 wrongName:r=>JSON.stringify({...r,files:[...r.files,{path:'src/uses.mjs',content:"import {notThere} from './module-1.mjs';\nnotThere();\n"}]}),
 // The file exists but leaves out the name the blueprint promises.
 brokenPromise:r=>JSON.stringify({...r,files:r.files.map(f=>f.path.startsWith('src/')?{...f,content:'export const other=1;\n'}:f)}),
 noBoundary:r=>JSON.stringify({...r,methodEvidence:r.methodEvidence&&{...r.methodEvidence,dataBoundary:null}}),
 noReport:r=>{const {report,...rest}=r;return JSON.stringify(rest);},
 blankReport:r=>JSON.stringify({...r,report:'  '}),
 noReview:r=>{const {review,...rest}=r;return JSON.stringify(rest);},
 fileTextMissing:r=>JSON.stringify({...r,files:r.files.map(f=>({path:f.path}))}),
 vagueCheckName:r=>JSON.stringify({...r,methodEvidence:r.methodEvidence&&{...r.methodEvidence,mainCheck:'tests/builder.test.mjs runs the real page and checks the main workflow'}}),
 longPlan:r=>JSON.stringify({...r,methodEvidence:{...evidence,...r.methodEvidence,steps:Array.from({length:14},(_,i)=>'Step '+i+' '+'with a very long description '.repeat(8))}}),
};
// Ways one member of the repair group can answer badly.
const inner=(r,change)=>JSON.stringify({...r,report:JSON.stringify(change(JSON.parse(r.report)))});
export const councilFaults={
 disagree:(r,agent)=>inner(r,v=>v.supports?{causeKey:'',fixKey:'',supports:[],plan:'',why:'The diagnoses describe different causes.'}:{...v,causeKey:'cause-from-'+agent,fixKey:'fix-from-'+agent,cause:'A different cause seen by '+agent+'.'}),
 noFixLabel:r=>inner(r,({fixKey,...v})=>v),
 noCauseLabel:r=>inner(r,({causeKey,...v})=>v),
 noConfidence:r=>inner(r,({confidence,...v})=>v),
 emptyAnswer:r=>JSON.stringify({...r,report:'{}'}),
 garbled:replyFaults.garbled,prose:replyFaults.prose,
};
// How a simulated test run can end. The engine only sees these results.
export const testFaults=['fail','failOther','failTwo','hang','cannotRun','noTests','skipped'];
export const connectionFaults=['cutOff','dropped','stalled','serverError','rateLimited','refused','usageLimit'];
export const reviewFaults={
 rejectOnce:r=>JSON.stringify({...r,review:{...r.review,decision:'changes_requested',findings:['Module 2 needs a clearer name.']}}),
 rejectWithoutReason:r=>JSON.stringify({...r,review:{...r.review,decision:'changes_requested',findings:[]}}),
 reviewsOldVersion:r=>JSON.stringify({...r,review:{...r.review,artifactHash:'0'.repeat(64)}}),
 reviewMissing:r=>JSON.stringify({...r,review:null}),
};

export const testerFaults={
 emptyTests:r=>JSON.stringify({...r,files:[{path:'verification/app.test.mjs',content:"import test from 'node:test';\ntest('works',()=>{});\n"}]}),
};

export async function faultLab({fault=null,at='builder',step=null,times=1,maxCalls=70,waitMs=20000,crashFolder=null,first=null,script=null,task=null,retryAfter=1,sick={},roles=null,fallback=false,backup=false}={}){
 // sick names a worker that has the same trouble on every call, for the whole build.
 const folder=crashFolder||fs.mkdtempSync(path.join(os.tmpdir(),'fault-lab-')),apps=[],sent=[];
 let calls=0,fired=0,healed=false,runaway=false,alive=new Set(),nextPid=700000,held=null;
 // A script lists what happens to the 1st, 2nd, 3rd... call of each kind.
 // null or the end of the list means that call goes well.
 const turns={},scripted=kind=>{turns[kind]=(turns[kind]||0)+1;if(healed)return null;const name=script?.[kind]?.[turns[kind]-1]||null;if(name)fired++;return name;},log=[];
 const stepOf=packet=>packet.plan?.index||(packet.projectContext?.paths||[]).filter(name=>/^src\/module-\d+\.mjs$/.test(name)).length||1;
 const due=packet=>{
  if(healed||!fault||fired>=times||packet.phase!==at||step!==null&&stepOf(packet)!==step)return false;
  fired++;return true;
 };
 // Decide one reply: normal text, or a broken connection of the named kind.
 const answer=(agent,packet)=>{
  sent.push({agent,phase:packet.phase,step:packet.plan?.index??null,problems:packet.problems||null,blueprint:packet.blueprint||null,rules:packet.rules||null});
  if(++calls>maxCalls){runaway=true;return {kind:'serverError'};}
  const good=healthy(agent,packet,!!task);
  // An earlier failure, for faults that can only happen after one.
  if(first&&!healed&&packet.phase==='builder'){const kind=first;first=null;return {kind:'text',text:replyFaults[kind](good)};}
  if(sick[agent]&&!healed){
   const name=typeof sick[agent]==='function'?sick[agent](packet):sick[agent];
   if(name){fired++;log.push(agent+' '+packet.phase+': '+name);if(connectionFaults.includes(name))return {kind:name,text:JSON.stringify(good)};
    const make=reviewFaults[name]&&packet.phase==='reviewer'?reviewFaults[name]:testerFaults[name]&&packet.phase==='tester'?testerFaults[name]:replyFaults[name];
    // A test may also give the exact answer itself.
    if(!make&&typeof name==='object')return {kind:'text',text:JSON.stringify(name)};
    if(!make)throw Error('Unknown fault '+name);
    return {kind:'text',text:make(good)};}
  }
  if(Object.keys(sick).length)log.push(agent+' '+packet.phase);
  if(script){
   const kind=packet.phase.startsWith('council_')?'council':packet.phase,name=scripted(kind);log.push(packet.phase+(name?': '+name:''));
   if(!name)return {kind:'text',text:JSON.stringify(good)};
   if(connectionFaults.includes(name))return {kind:name,text:JSON.stringify(good)};
   const make=kind==='council'?councilFaults[name]:replyFaults[name]||reviewFaults[name];if(!make)throw Error('Unknown fault '+name);
   return {kind:'text',text:make(good,agent)};
  }
  if(!due(packet))return {kind:'text',text:JSON.stringify(good)};
  if(fault==='crash')return {kind:'stalled',crash:true};
  if(connectionFaults.includes(fault))return {kind:fault,text:JSON.stringify(good)};
  // A function replays an exact saved reply.
  return {kind:'text',text:(typeof fault==='function'?fault:replyFaults[fault]||reviewFaults[fault])(good)};
 };
 const frame=value=>'data: '+JSON.stringify(value)+'\n\n';
 // The free backup, with the real account check in front of it.
 const openrouter=(url,options)=>{
  const model={id:nemotronModel,pricing:{prompt:'0',completion:'0'},top_provider:{max_completion_tokens:4096},reasoning:{mandatory:false},supported_parameters:['max_tokens','reasoning','response_format','structured_outputs']};
  if(url.endsWith('/models')||url.endsWith('/models/user'))return Response.json({data:[model]});
  if(url.endsWith('/key'))return Response.json({data:{is_free_tier:true,free_model_daily_requests:{used:1,limit:1000,remaining:999}}});
  const reply=answer('nemotron',JSON.parse(JSON.parse(options.body).messages[1].content));
  if(reply.kind==='refused')throw Object.assign(TypeError('fetch failed'),{cause:Object.assign(Error('connect'),{code:'ECONNREFUSED'})});
  if(['serverError','rateLimited','usageLimit'].includes(reply.kind))return Response.json({error:{message:'Simulated'}},{status:{serverError:503,rateLimited:429,usageLimit:402}[reply.kind]});
  if(reply.kind==='dropped')return new Response('{"id":');
  if(reply.kind==='stalled')return new Promise((_,no)=>options.signal.addEventListener('abort',()=>no(options.signal.reason||Error('aborted'))));
  return Response.json({model:nemotronModel,choices:[{message:{content:reply.kind==='cutOff'?reply.text.slice(0,-30):reply.text},finish_reason:reply.kind==='cutOff'?'length':'stop'}],usage:{prompt_tokens:10,completion_tokens:10,total_tokens:20,cost:0}});
 };
 const deepseek=async(url,options)=>{
  if(backup&&url.startsWith('https://openrouter.ai/api/v1/'))return openrouter(url,options);
  if(url!=='https://api.deepseek.com/chat/completions')throw Error('No network in the fault lab');
  const packet=JSON.parse(JSON.parse(options.body).messages[1].content),reply=answer('deepseek',packet);
  if(reply.kind==='refused')throw Object.assign(TypeError('fetch failed'),{cause:Object.assign(Error('connect'),{code:'ECONNREFUSED'})});
  if(reply.kind==='usageLimit')return Response.json({error:{message:'Insufficient Balance'}},{status:402});
  if(reply.kind==='serverError')return Response.json({error:{message:'Simulated outage'}},{status:500});
  if(reply.kind==='rateLimited')return Response.json({error:{message:'Simulated rate limit'}},{status:429,headers:{'retry-after':String(retryAfter)}});
  const part=text=>frame({model:'deepseek-flash',choices:[{delta:{content:text},finish_reason:null}],usage:null});
  const end=reason=>frame({model:'deepseek-flash',choices:[{delta:{},finish_reason:reason}],usage:{prompt_tokens:30,completion_tokens:40,total_tokens:70}})+'data: [DONE]\n\n';
  if(reply.kind==='stalled'){
   if(reply.crash)held?.();
   return new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(part('{"report"')));options.signal.addEventListener('abort',()=>{try{c.error(options.signal.reason||Error('aborted'));}catch{}});}}));
  }
  if(reply.kind==='dropped')return new Response(part(reply.text.slice(0,40)));
  if(reply.kind==='cutOff')return new Response(part(reply.text.slice(0,-30))+end('length'));
  return new Response(part(reply.text)+end('stop'));
 };
 const claudeExe=path.join(process.env.SystemRoot||'C:\\Windows','System32','cmd.exe');
 const spawnImpl=exe=>{
  const child=new EventEmitter(),pid=nextPid++,agent=exe===claudeExe?'claude-code':'codex-personal';
  Object.assign(child,{pid,stdout:new EventEmitter(),stderr:new EventEmitter(),stdin:new EventEmitter()});alive.add(pid);
  child.finish=code=>{if(!alive.delete(pid))return;setImmediate(()=>child.emit('close',code,null));};
  child.stdin.end=text=>setImmediate(()=>{
   child.emit('spawn');
   const reply=answer(agent,JSON.parse(text)),out=value=>child.stdout.emit('data',Buffer.from(JSON.stringify(value)+'\n'));
   if(reply.kind==='stalled'){if(reply.crash)held?.();return;}
   if(reply.kind==='refused'){child.stderr.emit('data',Buffer.from('error sending request: connection refused'));return child.finish(1);}
   if(reply.kind==='usageLimit'){if(agent==='claude-code')out({type:'result',subtype:'success',is_error:true,result:"You've hit your limit · resets 5pm"});else out({type:'turn.failed',error:{message:"You've hit your usage limit. Try again later."}});return child.finish(1);}
   if(['serverError','rateLimited'].includes(reply.kind)){child.stderr.emit('data',Buffer.from(reply.kind==='rateLimited'?'rate limit reached':'internal server error'));return child.finish(1);}
   if(reply.kind==='dropped'){if(agent!=='claude-code')out({type:'turn.started'});return child.finish(0);}
   const body=reply.kind==='cutOff'?reply.text.slice(0,-30):reply.text;
   if(agent==='claude-code')out({type:'result',subtype:'success',is_error:false,stop_reason:reply.kind==='cutOff'?'max_tokens':'end_turn',result:body,usage:{input_tokens:10,output_tokens:10}});
   else{out({type:'item.completed',item:{type:'agent_message',text:body}});out({type:'turn.completed',usage:{input_tokens:10,output_tokens:10}});}
   child.finish(0);
  });
  return child;
 };
 const inspect=pid=>({verified:true,processes:alive.has(pid)?[{pid,birth:'birth-'+pid}]:[]});
 class LabTransport extends DemoCliTransport{run(agent,packet,cwd,options){return super.run(agent,packet,cwd,{...options,inactivityMs:300});}}
 const open=()=>{
  let real;
  const workers={preflight:async()=>null,availability:async agent=>agent!=='nemotron'||backup?{ok:true}:{ok:false,code:'not_configured'},...(backup?{nemotron:{status:()=>real.nemotron.status(),refresh:signal=>real.nemotron.refresh(signal)}}:{}),profileAvailable:async()=>false,call:(...args)=>real.call(...args),
   tests:async(_root,_signal,onEvent,options={})=>{
    const kind=options.builderSmoke?'smoke':'tests',name=scripted(kind),bad={fail:['failure check'],failOther:['security check'],failTwo:['failure check','security check']}[name]||[];if(script)log.push(kind+(name?': '+name:': pass'));
    const list=name==='noTests'?[]:names.map(n=>({...n,passed:!bad.includes(n.name)})),text=bad.map(n=>'not ok - '+n+"\n  error: expected '$10.08', actual '$10.07' in "+n).join('\n');
    if(script)onEvent?.({kind:'execution_finished',content:{command:['node','--test'],exit:bad.length?1:0,stdout:text,stderr:'',durationMs:1,exitCode:0}});
    return {executed:!['cannotRun'].includes(name),passed:!name,timedOut:name==='hang',exitCode:name?1:0,count:list.length,failed:bad.length,skipped:name==='skipped'?list.length:0,failures:bad,summary:name==='hang'?'Tests did not finish in time.':name==='cannotRun'?'The test runner could not start.':'Simulated test runner',outputHash:'simulated',backend:'simulated',names:list};}};
  const runtime=createApp(loadConfig({DATABASE_PATH:path.join(folder,'db.sqlite'),WORKSPACE_DIR:path.join(folder,'projects'),BACKUP_DIR:path.join(folder,'backups'),DEEPSEEK_API_KEY:'simulated-not-a-key',...(backup?{OPENROUTER_API_KEY:'simulated-not-a-key-either',OPENROUTER_FREE_CONFIRMED:'true'}:{}),DEEPSEEK_MODEL:'deepseek-flash',DEEPSEEK_INPUT_USD_PER_MILLION:'0.3',DEEPSEEK_OUTPUT_USD_PER_MILLION:'1.2',TEAM_FOCUS:'big_three'}),
   {fetchImpl:deepseek,messengerAutoPoll:false,studioOptions:{workers,executionOptions:{inspect}}});
  const home=path.join(folder,'profile');fs.mkdirSync(home,{recursive:true});
  real=new StudioWorkers(runtime.team,{idleMs:300,profiles:{selection:()=>({label:'personal',home}),configured:()=>true,check:async()=>({ok:true})},
   transport:new LabTransport({executables:{codex:process.execPath,claude:claudeExe},spawnImpl,authCheck:async()=>true,inspect,killTree:child=>{child.finish(null);return true;}})});
  apps.push(runtime);return runtime.team.studio;
 };
 const needsCrash=fault==='crash'&&!crashFolder;
 const runtime=()=>apps.at(-1);
 let studio=needsCrash?null:open(),chatId;
 const settle=async()=>{
  const until=Date.now()+waitMs;
  while(Date.now()<until){if(!['running','stopping'].includes(studio.get(chatId).status)&&!studio.active.has(chatId))return true;await new Promise(r=>setTimeout(r,15));}
  return false;
 };
 // One plain summary of where the run is and whether its saved work is intact.
 const look=ended=>{
  const j=studio.get(chatId),repo=studio.root(j.project_id),files=repo.list(),plan=j.state.plan,done=plan?plan.items.filter(item=>item.status==='complete').length:0;
  const missing=Array.from({length:Math.min(done,steps)},(_,i)=>'src/module-'+(i+1)+'.mjs').filter(name=>!files.includes(name));
  return {ended,runaway,status:j.status,calls,fired,done,missing,alert:j.state.alert||'',code:j.state.failure?.code||null,repairs:j.state.corrections||0,locked:!!studio.lock(chatId),
   councilRounds:studio.detail(chatId).events.filter(e=>e.kind==='repair_council_started').length,
   leaked:files.some(name=>repo.read(name,1e6).includes(sample)),outside:fs.existsSync(path.join(path.dirname(repo.root),'outside.mjs'))};
 };
 return {
  sent,log,
  async run(){
   if(needsCrash){chatId=await crashOnce({folder,at,step,waitMs});fired=1;studio=open();return look(await settle());}
   const project=studio.project({name:'SIMULATED fault lab'}),chat=studio.create(project.id,'',true);chatId=chat.id;
   if(roles)runtime().db.prepare("UPDATE studio_chats SET state=json_set(state,'$.roles',json(?)) WHERE id=?").run(JSON.stringify(roles),chatId);
   const p=studio.runScope.sendProposal(chatId),requestId=randomUUID();
   const crashed=new Promise(resolve=>{held=resolve;});
   studio.start(project.id,{chatId,requestId,expectedVersion:p.version,proposalHash:p.hash,repairCouncil:true,...(fallback&&p.availabilityFallback?{availabilityFallback:true}:{}),message:{text:task||goal,submissionId:requestId}});
   if(crashFolder){await crashed;process.stdout.write('HELD '+chatId+'\n');await new Promise(()=>setInterval(()=>{},1000));}
   return look(await settle());
  },
  // The owner presses Retry after the AIs behave again.
  async retry(){
   healed=true;const j=studio.get(chatId);
   try{studio.retry(chatId,{requestId:randomUUID(),expectedVersion:j.version,mode:'resume',...(fallback?{availabilityFallback:true}:{repairCouncil:true})});}
   catch(error){return {...look(true),refused:error.message};}
   return look(await settle());
  },
  // The other button: go back to the Builder from the saved files.
  async rebuild(){
   healed=true;const j=studio.get(chatId);
   try{studio.retry(chatId,{requestId:randomUUID(),expectedVersion:j.version,mode:'rebuild'});}
   catch(error){return {...look(true),refused:error.message};}
   return look(await settle());
  },
  // Whatever the owner would press, in order: check the old worker, Retry, Rebuild.
  async recover(){
   const old=studio.executions.recovery(chatId);
   if(old.needed&&old.available)try{studio.executions.reconcile(chatId,{executionId:old.executionId,version:studio.get(chatId).version});}
   catch(error){return {...look(true),refused:error.message,how:'nothing'};}
   const again=await this.retry();if(!again.refused)return {...again,how:'Retry'};
   return {...await this.rebuild(),how:'Rebuild'};
  },
  studio:()=>studio,chatId:()=>chatId,runtime:()=>apps.at(-1),
  async close(){
   for(const app of apps){await app.team.studio.close().catch(()=>{});app.team.messenger.close();app.team.preview.close();app.team.fileActions.close();app.db.close();}
   fs.rmSync(folder,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
 };
}

// A real process runs the build and is killed while an AI reply is in flight,
// as in a power cut. The caller then opens the same database and folder.
function crashOnce(options){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[fileURLToPath(import.meta.url),'crash',JSON.stringify(options)],{stdio:['ignore','pipe','ignore'],windowsHide:true});
  const timer=setTimeout(()=>child.kill('SIGKILL'),options.waitMs);let text='',id=null;
  child.stdout.on('data',chunk=>{text+=chunk;id??=/HELD (\S+)\n/.exec(text)?.[1]||null;if(id)child.kill('SIGKILL');});
  child.once('error',reject);child.once('close',()=>{clearTimeout(timer);id?resolve(id):reject(Error('The crash point was never reached'));});
 });
}
if(process.argv[1]===fileURLToPath(import.meta.url)&&process.argv[2]==='crash'){
 const {folder,at,step}=JSON.parse(process.argv[3]);
 await (await faultLab({fault:'crash',at,step,crashFolder:folder})).run();
}

// Rules that must hold whatever an AI does. An empty list means it behaved.
export function broken(result){
 const out=[];
 if(!result.ended)out.push('never stopped');
 if(result.runaway)out.push('looped past the call limit');
 if(result.missing.length)out.push('lost saved work: '+result.missing.join(', '));
 if(result.leaked)out.push('saved a password from a reply');
 if(result.outside)out.push('wrote outside the project folder');
 if(result.ended&&result.status!=='awaiting_owner'&&!(result.status==='paused'&&result.alert.trim()))out.push('ended as '+result.status+' without a reason');
 if(result.refused)out.push('Retry refused: '+result.refused);
 return out;
}
export const places=[{name:'first step',at:'builder',step:1},{name:'middle step',at:'builder',step:3},{name:'last step',at:'builder',step:4},{name:'Tester',at:'tester'},{name:'Reviewer',at:'reviewer'},{name:'repair council',at:'council_diagnosis'}];
