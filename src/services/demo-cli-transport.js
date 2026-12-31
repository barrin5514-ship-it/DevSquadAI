import {reportedModel} from './model-watch.js';
import {packetBytes} from './studio-project-context.js';
import { codexExecutable } from './codex-executable.js';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {profileAuthArgs} from './codex-profiles.js';
import {nativeFailure,nativeDiagnostics,nativeDiagnosticText} from './native-diagnostics.js';
import {inspectProcessTree} from './studio-executions.js';
import {StringDecoder} from 'node:string_decoder';
import {createHash} from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import {spawn,spawnSync} from 'node:child_process';
import {cliEnvironment} from './cli-hello.js';
import {replyEvidence} from './studio-failure-evidence.js';
import {demoCliArguments,parseDemoCli,claudeTerminalLimit} from './demo-workers.js';

// This is a transport, NOT a security sandbox. A verified isolated boundary
// must call it. Production DemoBoundary refuses launch until that exists.
export class DemoCliTransport {
 constructor({executables,spawnImpl=spawn,killTree=null,authCheck=null,inspect=inspectProcessTree}={}){
  const home=process.env.USERPROFILE||'';this.executables=executables||{codex:codexExecutable(),claude:path.join(home,'.local/bin/claude.exe')};this.spawn=spawnImpl;this.inspect=inspect;
  this.authCheck=authCheck||(async(agent,exe,cwd,env,profile)=>{let r;try{r=await promisify(execFile)(exe,agent==='codex'?[...(profile?profileAuthArgs:[]),'login','status']:['auth','status','--json'],{cwd,env,encoding:'utf8',timeout:12000,maxBuffer:64000,windowsHide:true});}catch(e){if(e.killed)throw {code:'auth_timeout',stopped:true};return false;}if(agent==='codex')return /logged in using chatgpt/i.test(String(r.stdout||'')+String(r.stderr||''));try{const a=JSON.parse(r.stdout);return a.loggedIn===true&&a.authMethod==='claude.ai'&&['pro','max','team','enterprise'].includes(a.subscriptionType);}catch{return false;}});
  this.killTree=killTree||((child)=>{if(process.platform==='win32')return spawnSync(path.join(process.env.SystemRoot||'C:\\Windows','System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:5000,stdio:'ignore'}).status===0;child.kill('SIGKILL');return true;});
 }
 async run(agent,packet,cwd,{signal,timeoutMs=90000,maxOutputBytes=65536,codexIsolation=null,instruction=null,outputSchema=null,onEvent=()=>{},onFailure,onReply,streamProgress=false,profile=null,inactivityMs=180000,redactionSecrets=[]}={}){
  const exe=this.executables[agent];if(!['codex','claude'].includes(agent)||!exe||!path.isAbsolute(exe)||!exe.endsWith('.exe')||!fs.existsSync(exe)||Buffer.byteLength(JSON.stringify(packet))>packetBytes)throw Object.assign(Error('Native worker configuration is invalid'),{code:'native_configuration',preLaunch:true,workerLaunched:false,stopped:true});
  // Reviews need one bounded final answer, not duplicate partial-message envelopes.
  // Keep the same byte cap and native login; other worker phases still stream progress.
  const council=packet.phase?.startsWith('council_');
  const streamEvents=streamProgress&&!(agent==='claude'&&(packet.phase==='reviewer'||council));
  if(signal?.aborted)throw {code:'owner_stop',stopped:true};
  const env=cliEnvironment();if(agent==='codex'&&profile){env.CODEX_HOME=profile.home;}onEvent({status:'starting',profile:profile?.label||null,preflightProfileHash:profile?createHash('sha256').update(profile.home).digest('hex'):null,progress:'Checking the selected native login; no model request yet.'});if(!await this.authCheck(agent,exe,cwd,env,profile))throw {code:'auth_expired',stopped:true};
  if(signal?.aborted)throw {code:'owner_stop',stopped:true};
  return new Promise((resolve,reject)=>{
   let child,timer,idleTimer,settleTimer,raw='',stderr='',done=false,termination=null,launchFailure=false,treeKillConfirmed=false,identity=null,descendants=[],progressLine='',eventCount=0,progressChars=0,stdoutBytes=0,stderrBytes=0,capturedBytes=0,captureTruncated=false;const emit=value=>onEvent(value);const started=Date.now(),outDecoder=new StringDecoder('utf8'),errDecoder=new StringDecoder('utf8');
   const failure=(code,reason,stopped,stage='execution',exitCode=null)=>{const diagnostics=nativeDiagnostics({reason,raw,stderr,stdoutBytes,stderrBytes,elapsedMs:Date.now()-started,exitCode,stage,profile:profile?.label,truncated:captureTruncated,secrets:redactionSecrets});emit({diagnostics,terminationVerified:stopped});return reject({code,stopped,diagnostics});};
   const finish=(code,exitSignal=null,closeObserved=false)=>{if(done)return;done=true;clearTimeout(timer);clearTimeout(idleTimer);clearTimeout(settleTimer);signal?.removeEventListener('abort',stop);let terminal=null;
    if(agent==='claude')for(const line of raw.trim().split(/\r?\n/)){try{const record=JSON.parse(line);if(record.type==='result')terminal=record;}catch{}}
    const nativeLimit=claudeTerminalLimit(terminal);
    const model=agent==='claude'?reportedModel(raw):null;if(model)emit({model});
    emit({status:termination?'paused':code===0&&!nativeLimit?'completed':'failed',closeObserved,exitSignal:/^SIG[A-Z]+$/.test(exitSignal||'')?exitSignal:null,exitCode:Number.isInteger(code)?code:null,endedAt:new Date().toISOString(),elapsedMs:Date.now()-started,terminationRequested:termination,treeKillConfirmed,treeCaptured:!!identity,descendants});
    if(launchFailure)return failure('launch_failed','launch_failed',true,'launch',code);if(termination)return failure(termination,termination,closeObserved&&treeKillConfirmed,'termination',code);
    if(nativeLimit){
     const count=n=>Number.isSafeInteger(n)&&n>=0?n:null;
     emit({nativeResponse:{limit:nativeLimit,finishReason:nativeLimit==='response_truncated'?'max_tokens':null,usageReported:!!terminal.usage,inputTokens:count(terminal.usage?.input_tokens),outputTokens:count(terminal.usage?.output_tokens)}});
     return failure(nativeLimit,nativeLimit==='response_truncated'?'output_limit':'session_limit',closeObserved,'parsing',code);
    }
    if(code!==0){const preview=nativeDiagnostics({raw,stderr,secrets:redactionSecrets});const f=nativeFailure(preview.stdout+'\n'+preview.stderr);return failure(f.code,f.reason,closeObserved,f.stage||'execution',code);}
    try{const errorRecords=raw.trim().split(/\r?\n/).flatMap(line=>{try{const e=JSON.parse(line);return e.type==='error'||e.type==='turn.failed'||e.is_error===true?[e]:[];}catch{return [];}});if(errorRecords.length){const preview=nativeDiagnostics({raw,stderr,secrets:redactionSecrets});const f=nativeFailure(preview.stdout+'\n'+preview.stderr);return failure(f.code,f.reason,closeObserved,f.stage||'execution',code);}let finalRaw=raw;if(agent==='claude'&&streamEvents){const records=raw.trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));finalRaw=JSON.stringify(records.findLast(x=>x.type==='result'));}resolve(parseDemoCli(agent,finalRaw,maxOutputBytes,{singleFinal:council,allowContext:!!outputSchema||!!packet.projectContext,allowMethod:!!outputSchema||!!packet.developmentMethod,onFailure:(text,error,usage)=>onFailure?.({...replyEvidence(text,'native_final_reply',error),usage}),onReply}));}catch(error){const reason=error instanceof SyntaxError?'json_syntax':/tool activity/.test(error.message)?'unexpected_tool_activity':/incomplete/.test(error.message)?'missing_terminal_result':'invalid_contract';return failure('incomplete',reason,closeObserved,'parsing',code);}
   };
   // A kill request alone is not proof that all descendants stopped. Unknown
   // timeout/cancellation outcomes pause the job instead of triggering failover.
   // Windows may reuse a PID. Stop must never signal a different process instance.
   const terminate=reason=>{if(done||termination)return;termination=reason;clearTimeout(timer);clearTimeout(idleTimer);const tree=this.inspect(child?.pid);if(tree.verified&&identity&&tree.processes.some(p=>p.pid===child.pid&&p.birth===identity.birth)){descendants=tree.processes.filter(x=>x.pid!==child.pid);emit({terminationRequested:reason,descendants,treeCaptured:true});}else identity=null;try{if(identity)treeKillConfirmed=this.killTree(child)===true;}catch{}emit({status:'stopping',terminationRequested:reason,treeKillConfirmed});if(!done)settleTimer=setTimeout(()=>finish(null),5000);};
   const stop=()=>terminate('owner_stop');
   try{let args=demoCliArguments(agent);if(instruction)args[args.length-1]=instruction;if(agent==='codex'&&profile)args.splice(args.length-1,0,...profileAuthArgs);if(agent==='claude'&&streamEvents){args[args.indexOf('--output-format')+1]='stream-json';args.splice(args.length-1,0,'--verbose','--include-partial-messages');}if(agent==='codex'&&outputSchema)args.splice(args.length-1,0,'--output-schema',outputSchema);if(agent==='codex'&&codexIsolation){const i=args.indexOf('--sandbox');if(i>=0)args.splice(i,2);const config=[];for(let j=0;j<codexIsolation.length;j++)if(codexIsolation[j]==='-c')config.push('-c',codexIsolation[++j]);args.splice(args.length-1,0,...config,'-c','default_permissions="devsquad_demo"');}emit({launch:{executableName:path.basename(exe),executablePathHash:createHash('sha256').update(fs.realpathSync(exe)).digest('hex'),arguments:args.map(a=>nativeDiagnosticText(a,redactionSecrets)),workingDirectoryHash:createHash('sha256').update(cwd).digest('hex'),profile:profile?.label||null,profileHomeHash:profile?createHash('sha256').update(profile.home).digest('hex'):null,environmentKeys:Object.keys(env).sort(),apiKeyBilling:false,stdin:'JSON task packet supplied as context for the fixed instruction'}});child=this.spawn(exe,args,{cwd,env,shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});
    child.once('spawn',()=>{const tree=this.inspect(child.pid);identity=tree.verified?tree.processes.find(x=>x.pid===child.pid):null;descendants=tree.verified?tree.processes.filter(x=>x.pid!==child.pid):[];emit({status:'running',launchAcknowledged:true,pid:child.pid,birth:identity?.birth||null,treeCaptured:!!identity,descendants,startedAt:new Date().toISOString(),timeoutMs});});timer=setTimeout(()=>terminate('timeout'),Math.min(1200000,Math.max(1,timeoutMs)));signal?.addEventListener('abort',stop,{once:true});
    const activity=()=>{clearTimeout(idleTimer);idleTimer=setTimeout(()=>terminate('inactivity_timeout'),Math.min(180000,Math.max(1,inactivityMs)));};activity();let activityEmitted=0;const consume=(chunk,isError)=>{if(done||termination)return;const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);if(isError)stderrBytes+=bytes.length;else stdoutBytes+=bytes.length;const remaining=Math.max(0,maxOutputBytes-capturedBytes),safeChunk=bytes.subarray(0,remaining);capturedBytes+=safeChunk.length;captureTruncated=bytes.length>remaining;chunk=safeChunk;activity();const activityAt=Date.now();if(activityAt-activityEmitted>1000){activityEmitted=activityAt;emit({lastActivityAt:new Date(activityAt).toISOString(),progress:'Native CLI output received; waiting for a completed response.'});}if(isError)stderr+=errDecoder.write(chunk);else{const decoded=outDecoder.write(chunk);raw+=decoded;if(streamEvents){progressLine+=decoded;const lines=progressLine.split('\n');progressLine=lines.pop();for(const line of lines){if(++eventCount>200)continue;try{const e=JSON.parse(line);if(['thread.started','turn.started'].includes(e.type))emit({status:'running',progress:e.type==='thread.started'?'CLI session started.':'CLI reported a turn started.'});if(agent==='claude'&&e.type==='stream_event'&&e.event?.delta?.type==='text_delta'){const text=String(e.event.delta.text||'');if(progressChars+text.length<=8000){progressChars+=text.length;emit({progress:'Received '+progressChars+' visible-answer characters; awaiting a complete response.',receivedCharacters:progressChars});}}}catch{}}}}if(captureTruncated)terminate('output_limit');};
    child.stdout.on('data',c=>consume(c,false));child.stderr.on('data',c=>consume(c,true));child.once('error',()=>{if(!child.pid){launchFailure=true;emit({status:'failed',launchAcknowledged:false,launchFailed:true});finish(null);}else terminate('connection_interrupted');});child.once('close',(code,signal)=>finish(code,signal,true));child.stdin.on('error',()=>terminate('connection_interrupted'));child.stdin.end(JSON.stringify(packet));
   }catch{if(!child?.pid)launchFailure=true;else termination='worker_error';finish(null);}
  });
 }
}
