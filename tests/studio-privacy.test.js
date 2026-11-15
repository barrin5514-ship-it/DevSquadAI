import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';
import {saveMessage} from '../src/services/studio-conversations.js';
import {StudioProjectContext} from '../src/services/studio-project-context.js';
import {StudioWorkers} from '../src/services/studio-workers.js';

const key='offline-fixture/for-provider',callback='offline-fixture-for-callback';
const labelled='offline-fixture-for-setting',authorization='offline-fixture-for-header';
const credentialText=`SERVICE_API_KEY=${labelled}\nAuthorization: Bearer ${authorization}`;
const encoded=Buffer.from(key).toString('base64');
const webhook='https://hooks.zapier.com/hooks/catch/offline/fixture';

function fixture(t,{env,...options}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-privacy-'));
 const config=loadConfig({DATABASE_PATH:path.join(root,'main.sqlite'),WORKSPACE_DIR:path.join(root,'projects'),BACKUP_DIR:path.join(root,'backup'),DEEPSEEK_API_KEY:key,DEEPSEEK_MODEL:'deepseek-flash',DEEPSEEK_INPUT_USD_PER_MILLION:'0.3',DEEPSEEK_OUTPUT_USD_PER_MILLION:'1.2',STUDIO_ZAPIER_CALLBACK_TOKEN:callback,...env});
 const runtime=createApp(config,{fetchImpl:async()=>{throw Error('Unexpected provider request');},messengerAutoPoll:false,...options});
 const studio=runtime.team.studio,project=studio.project({name:'Offline privacy fixture'}),repo=studio.root(project.id);
 t.after(async()=>{await studio.close();runtime.team.messenger.close();runtime.team.preview.close();runtime.team.fileActions.close();runtime.db.close();fs.rmSync(root,{recursive:true,force:true});});
 return {runtime,studio,project,repo};
}

function assertPrivate(value){
 const raw=JSON.stringify(value);
 for(const marker of [key,encoded,callback,labelled,authorization,webhook,'offline-fixture-hidden-reasoning'])assert.ok(!raw.includes(marker),'synthetic private value escaped its boundary');
}

test('message saves reject labelled credentials and encoded keys before recording attachments or references',t=>{
 const {runtime,studio,project,repo}=fixture(t),chat=studio.create(project.id,'',true);
 fs.writeFileSync(repo.resolve('notes.md'),credentialText);
 for(const message of [{attachments:[{name:'notes.txt',content:credentialText}]},{references:['notes.md']},{attachments:[{name:'notes.txt',content:encoded}]},{text:callback}]){
  assert.throws(()=>saveMessage(studio,chat.id,{text:'Use the notes',submissionId:randomUUID(),...message}),/credential/i);
 }
 const rows=runtime.db.prepare('SELECT content FROM studio_events WHERE chat_id=?').all(chat.id);
 assert.equal(rows.length,1);
 assertPrivate(rows);
 assert.equal(studio.get(chat.id).state.goal,'');
});

test('project context blocks labelled credential content on initial, search and follow-up reads',t=>{
 const {studio,repo}=fixture(t);
 fs.writeFileSync(repo.resolve('settings.txt'),credentialText+'\nprivate config marker');
 fs.writeFileSync(repo.resolve('ordinary.txt'),'function greeting() { return "hello from ordinary context"; }');
 const context=new StudioProjectContext(studio,repo,repo.fileHashes());
 const initial=context.initial(2);
 assert.deepEqual(initial.files.map(file=>file.path),['ordinary.txt']);
 assertPrivate(initial);
 const [read,search,safe]=context.respond([{operation:'read',path:'settings.txt',offset:14},{operation:'search',query:'private config marker'},{operation:'read',path:'ordinary.txt'}]);
 assert.equal(typeof read.error,'string');
 assert.deepEqual(search.matches,[]);
 assert.match(safe.content,/hello from ordinary context/);
 assertPrivate({read,search,safe});
});

test('saved execution output redacts labelled text, encoded keys and the Studio handoff credential',t=>{
 const {runtime,studio,project,repo}=fixture(t),chat=studio.create(project.id,'Exercise private diagnostics.');
 const execution=studio.executions.create({...chat,request_id:randomUUID()},'application-tests','tests',repo.root,repo.fingerprint());
 studio.executions.record(execution,{stderr:[credentialText,encoded,callback,'Keep this diagnostic.'].join('\n')});
 const rows=runtime.db.prepare('SELECT evidence FROM studio_executions WHERE id=?').all(execution);
 const events=runtime.db.prepare('SELECT content FROM studio_events WHERE chat_id=?').all(chat.id);
 assert.match(rows[0].evidence,/Keep this diagnostic/);
 assertPrivate({rows,events});
});

test('provider payloads and local records keep synthetic credentials private across Retry and worker fallback',async t=>{
 const provider=[],handoffs=[],native=[];
 let real;
 const workers={
  async availability(agent){return {ok:agent==='codex-school'};},
  async call(agent,packet,...args){
   if(agent==='deepseek')return real.call(agent,packet,...args);
   native.push({agent,packet});
   if(agent==='codex-personal')throw Object.assign(Error(credentialText),{code:'usage_limit',stopped:true});
   if(packet.phase==='tester')return {report:'Simulated Tester authored an independent check.',methodEvidence:{testPlan:'Verify greeting and a failure case independently.',failureCheck:'fixture verification'},files:[{path:'app.test.mjs',content:'// Independent offline fixture.'}]};
   return {report:'Simulated Reviewer read the recorded result.',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Fixture review.',findings:[]}};
  },
  async tests(){return {executed:true,passed:true,exitCode:0,count:1,summary:'Simulated test result.',names:[{name:'fixture verification',passed:true}]};}
 };
 const {runtime,studio,project,repo}=fixture(t,{
  env:{STUDIO_ZAPIER_HANDOFFS:'true'},studioOptions:{workers},
  fetchImpl:async(url,request)=>{
   assert.equal(url,'https://api.deepseek.com/chat/completions');
   const body=JSON.parse(request.body),packet=JSON.parse(body.messages[1].content);
   provider.push({body,packet});
   const requestRead={report:'Read the settings and ordinary notes.',files:[],review:null,contextRequests:[{operation:'read',path:'settings.txt'},{operation:'read',path:'ordinary.txt'}]};
   const result={report:'Simulated Builder wrote the requested module.',methodEvidence:{mainCheck:'fixture verification',dataBoundary:'Only disposable greeting source is changed.'},files:[{path:'app.mjs',content:'export const greeting="hello";'},{path:'builder.test.mjs',content:'// simulated smoke source'}]};
   const content=provider.length===2?`Invalid JSON.\n${credentialText}\n${callback}\n${encoded}\n${webhook}`:JSON.stringify(packet.contextResults?result:requestRead);
   const sse={model:'deepseek-flash',choices:[{delta:{content,reasoning_content:'offline-fixture-hidden-reasoning'},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:5,total_tokens:25}};
   return new Response(`data: ${JSON.stringify(sse)}\n\ndata: [DONE]\n\n`);
  },
  webhookFetch:async(_url,request)=>{handoffs.push(JSON.parse(request.body));return new Response(null,{status:503});}
 });
 real=new StudioWorkers(runtime.team);
 runtime.team.webhook.configure({url:webhook,enabled:true});
 fs.writeFileSync(repo.resolve('settings.txt'),credentialText);
 fs.writeFileSync(repo.resolve('ordinary.txt'),'Safe file context.');
 const chat=studio.create(project.id,'',true);
 saveMessage(studio,chat.id,{text:'Add the greeting module.',submissionId:randomUUID(),attachments:[{name:'requirements.txt',content:'Safe attachment context.'}],references:['ordinary.txt']});
 const proposal=studio.runScope.sendProposal(chat.id);
 studio.start(project.id,{chatId:chat.id,requestId:randomUUID(),proposalHash:proposal.hash,expectedVersion:proposal.version});
 await new Promise(setImmediate);
 await studio.wait(chat.id);
 const failed=studio.detail(chat.id);
 assert.equal(failed.status,'paused');
 assert.equal(provider.length,2);
 assert.ok(failed.executions.some(row=>row.evidence.failureEvidence?.reply?.text.includes('Invalid JSON.')));
 assertPrivate(failed);

 studio.retry(chat.id,{requestId:randomUUID(),expectedVersion:failed.version});
 await new Promise(setImmediate);
 await studio.wait(chat.id);
 const finished=studio.detail(chat.id);
 assert.equal(finished.status,'awaiting_owner',finished.state.failure?.code);
 assert.equal(provider.length,4);
 assert.deepEqual(provider.map(turn=>turn.packet.contextResults?.[0]?.map(entry=>entry.error?'blocked':entry.content)),[undefined,['blocked','Safe file context.'],undefined,['blocked','Safe file context.']]);
 assert.ok(provider.every(turn=>turn.packet.attachments.some(entry=>entry.content==='Safe attachment context.')));
 assert.deepEqual(native.map(({agent,packet})=>[agent,packet.phase]),[['codex-personal','tester'],['codex-school','tester'],['claude-code','reviewer']]);
 assert.ok(finished.events.some(event=>event.kind==='fallback_decision'&&event.content.allowed===true));
 assert.equal(handoffs.length,0);
 assert.deepEqual(finished.handoffs.map(handoff=>[handoff.phase,handoff.next_phase,handoff.status]),[['builder','tester','local'],['tester','reviewer','local']]);
 assertPrivate({provider,native,handoffs,finished});
 for(const table of ['studio_chats','studio_events','studio_executions','studio_handoffs','studio_retry_requests','studio_revisions']){
  assertPrivate(runtime.db.prepare(`SELECT * FROM ${table}`).all());
 }
});
