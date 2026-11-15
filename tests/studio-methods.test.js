import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';
import {chooseDevelopmentMethod} from '../src/services/studio-methods.js';

const criteria=['Users can export an authenticated report.','The dashboard shows the saved report.'],longPlan={requirements:['Large multi-part delivery'],acceptanceCriteria:criteria,steps:Array.from({length:10},(_,index)=>'Batch '+(index+1))},multiPlan={requirements:['Authenticated report export'],acceptanceCriteria:criteria,steps:['Store reports','Build the dashboard','Implement export']};
const plans={
 'bmad-style':{requirements:['Authenticated report export'],acceptanceCriteria:criteria,steps:['Implement the reporting portal']},
 debugging:{reproduction:{status:'planned',attempt:'Call total with a negative discount.',expected:'Reject a negative discount.',observed:'The current code accepts it.',rootCause:'The lower bound is missing.'}},
};

test('an explicitly named primary goal takes precedence over a secondary symptom',()=>{
 const method=chooseDevelopmentMethod('The old save button crashes. My primary goal is to build a full-stack reporting portal. Also fix the old button.', ['app.mjs']);
 assert.equal(method.id,'bmad-style');
 assert.equal(chooseDevelopmentMethod('When I click Save, nothing happens.', ['app.mjs']).id,'debugging');
 assert.equal(chooseDevelopmentMethod('Rename the Error label to Notice.', ['app.mjs']).id,'lightweight');
 assert.equal(chooseDevelopmentMethod('Fix the crash when I rename the Error label.', ['app.mjs']).id,'debugging');
});
function fixture(t,{failTester=false,pauseTester=false,blocked=false,omitPlan=false,verification=false,missingOnce=false,alwaysApprove=false,multi=false,long=false,pauseSecond=false,toolFirst=false,askOnce=false,onCall=null}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-methods-'));
 const calls=[],runs=[];let pausedSecond=false;
 const workers={
  async call(agent,packet){
   calls.push({agent,packet});
   const override=await onCall?.(packet,calls.length);
   if(override)return override;
   const method=packet.developmentMethod?.id;if(askOnce&&packet.phase===(askOnce===true?'builder':askOnce)&&!calls.some(c=>c.packet.ownerAnswer))return {report:'Need an owner decision before building.',files:[],review:null,methodEvidence:null,ownerQuestion:{text:'Which accent color should the dashboard use?',why:'The design reference allows two equally suitable accents.',choices:['Amber','Blue'],type:askOnce==='tester'?'multiple':'single',recommended:'Blue'}};if(toolFirst&&packet.phase==='builder'&&!calls.some(c=>c.packet.phase==='builder'&&c.packet.toolResults))return {report:'Need the approved Node version first.',files:[],review:null,methodEvidence:null,toolRequests:[{command:'node',args:['--version']}]};if(pauseSecond&&packet.plan?.id==='item-2'&&!pausedSecond){pausedSecond=true;throw {code:'worker_error',stopped:true};}
   if(packet.phase==='builder'&&!omitPlan)return {report:'Simulation Builder',files:[{path:'app.mjs',content:'export const total = n=>Math.max(0,n);'+(packet.plan?' // '+packet.plan.id:'')},{path:'builder.test.mjs',content:'// smoke check'}],methodEvidence:{...(blocked?{reproduction:{status:'blocked',attempt:'The fixture depends on an unavailable service.',expected:'Reject the invalid value.',observed:'No connection.',rootCause:'The lower bound may be missing.'}}:(long?longPlan:multi?multiPlan:plans[method])),mainCheck:'main workflow',dataBoundary:verification||method==='bmad-style'?'Private account data must stay with its owner.':'This utility changes no private data boundary.'}};
   if(packet.phase==='builder')return {report:'Simulation implementation',files:[{path:'app.mjs',content:'export const total = n=>Math.max(0,n);'+(packet.plan?' // '+packet.plan.id:'')}],methodEvidence:omitPlan?null:blocked?{reproduction:{status:'blocked',attempt:'The fixture depends on an unavailable service.',expected:'Reject the invalid value.',observed:'No connection.',rootCause:'The lower bound may be missing.'}}:(long?longPlan:multi?multiPlan:plans[method])};
   if(packet.phase==='tester'){
    if(failTester&&calls.filter(c=>c.packet.phase==='tester').length===1)throw {code:'usage_limit',stopped:true};
    if(pauseTester&&calls.filter(c=>c.packet.phase==='tester').length===1)throw {code:'worker_error',stopped:true};
    return {report:'Simulation independent Tester',files:[{path:'app.test.mjs',content:'// independent fixture'}],methodEvidence:{testPlan:'Check the original requirements independently.',regressionTest:method==='debugging'?'rejects invalid discount':null,failureCheck:'rejects invalid discount',securityCheck:missingOnce&&calls.filter(c=>c.packet.phase==='tester').length===1?null:'denies another account'}};
   }
   const finding=missingOnce&&!alwaysApprove&&calls.filter(c=>c.packet.phase==='reviewer').length===1?'Add and run an independent check that another account cannot read private data.':null;
   return {report:'Simulation Reviewer',files:[],review:{...packet.reviewBinding,decision:finding?'changes_requested':'approved',summary:'Inspected saved implementation and actual test evidence.',findings:finding?[finding]:[]}};
  },
  availability:async agent=>({ok:agent==='codex-school'}),
  async tests(_root,_signal,_record,options){
   runs.push(options);
   if(verification&&options.builderSmoke)_record({kind:'execution_finished',content:{command:['node','--test','builder.test.mjs'],exit:0,stdout:'SIMULATED TAP - main workflow passed',stderr:''}});
   if(!options.baseline)return {executed:true,passed:true,count:3,failed:0,exitCode:0,names:['main workflow','rejects invalid discount','denies another account'].map(name=>({name,passed:true})),summary:'Simulated runner records the named checks.'};
   return options.baseline?{executed:true,passed:false,count:1,failed:1,exitCode:1,names:[{name:'rejects invalid discount',passed:false}],summary:'The named test failed before the fix.'}:{executed:true,passed:true,count:1,failed:0,exitCode:0,names:[{name:'rejects invalid discount',passed:true}],summary:'The named test passed.'};
  }
 };
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'db.sqlite'),WORKSPACE_DIR:path.join(dir,'projects'),BACKUP_DIR:path.join(dir,'backups')}),{fetchImpl:async()=>{throw Error('No provider network');},messengerAutoPoll:false,studioOptions:{workers,schedule:()=>{}}});
 const studio=runtime.team.studio,project=studio.project({name:'Method fixture'}),repo=studio.root(project.id);
 t.after(async()=>{await studio.close();runtime.team.messenger.close();runtime.team.preview.close();runtime.team.fileActions.close();if(runtime.db.isOpen)runtime.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const before='export const total = n=>n;';
 fs.writeFileSync(repo.resolve('app.mjs'),before);
 async function send(goal){
  const chat=studio.create(project.id,'',true),proposal=studio.runScope.sendProposal(chat.id),requestId=crypto.randomUUID();
  const job=studio.start(project.id,{chatId:chat.id,requestId,expectedVersion:proposal.version,proposalHash:proposal.hash,message:{text:goal,submissionId:requestId}},{requireTeamProposal:true});
  if(job.status==='running')await studio.drive(job.id,studio.active.get(job.id));
  return studio.detail(job.id);
 }
 return {studio,project,repo,before,calls,runs,send,runtime,dir};
}

test('a Builder tool request runs an allowlisted command and returns the result to the same role',async t=>{
 const f=fixture(t,{toolFirst:true}),job=await f.send('Build a full-stack reporting portal.');
 assert.equal(job.status,'awaiting_owner');
 assert.equal(f.calls.filter(c=>c.packet.phase==='builder'&&c.packet.toolResults).length,1);
 assert.ok(job.events.some(e=>e.kind==='tool_results'&&e.content.results[0].status==='passed'));
 const toolCall=f.calls.find(c=>c.packet.phase==='builder'&&c.packet.toolResults);
 assert.match(toolCall.packet.toolResults[0].output.map(x=>x.text).join(''),/v\d+\./);
});test('an agent owner question pauses and resumes the same role with the answer',async t=>{
 const f=fixture(t,{askOnce:true}),paused=await f.send('Build a full-stack reporting portal with authentication and saved reports.');
 assert.equal(paused.status,'paused');
 const question=paused.state.ownerQuestion;assert.ok(question);assert.match(question.text,/accent color/i);assert.deepEqual(question.choices,['Amber','Blue']);
 assert.throws(()=>f.studio.answerQuestion(paused.id,{questionId:'stale-question',answer:'Amber'}),e=>e.status===409);
 const resumed=f.studio.answerQuestion(paused.id,{questionId:question.id,answer:'Blue'});
 assert.throws(()=>f.studio.answerQuestion(paused.id,{questionId:question.id,answer:'Amber'}),e=>e.status===409);
 assert.equal(resumed.request_id,paused.request_id);
 await f.studio.drive(resumed.id,f.studio.active.get(resumed.id));
 const done=f.studio.detail(paused.id);
 assert.equal(done.status,'awaiting_owner');
 const answered=f.calls.find(c=>c.packet.phase==='builder'&&c.packet.ownerAnswer);
 assert.equal(answered.packet.ownerAnswer.answer,'Blue');
 assert.equal(f.calls.filter(c=>c.packet.phase==='builder').length,2);
 assert.equal(new Set(done.events.filter(e=>e.kind==='owner_question').map(e=>e.content.id||e.content.ownerQuestion?.id)).size,1);
 assert.equal(done.events.filter(e=>e.kind==='owner_answer').length,1);
 assert.ok(done.events.some(e=>e.kind==='owner_answer'&&e.content.ownerAnswer?.answer==='Blue'));
});
test('a genuinely new owner question still pauses after an earlier answer',async t=>{
 let secondAsked=false;
 const f=fixture(t,{onCall:async packet=>{
  if(packet.phase!=='builder')return null;
  if(!packet.ownerAnswer)return {report:'Need the first owner decision.',files:[],review:null,methodEvidence:null,ownerQuestion:{text:'Include Reset?',why:'Confirm the requested behavior.',choices:['Yes','No'],type:'single'}};
  if(!secondAsked){secondAsked=true;return {report:'Need a new owner decision.',files:[],review:null,methodEvidence:null,ownerQuestion:{text:'Use a compact layout?',why:'A separate design choice is required.',choices:['Compact','Spacious'],type:'single'}};}
  return null;
 }}),first=await f.send('Build the counter page.');
 assert.equal(first.status,'paused');
 const resumed=f.studio.answerQuestion(first.id,{questionId:first.state.ownerQuestion.id,answer:'Yes'});
 assert.equal(resumed.request_id,first.request_id);
 await f.studio.drive(resumed.id,f.studio.active.get(resumed.id));
 const second=f.studio.detail(first.id);
 assert.equal(f.calls.find(c=>c.packet.ownerAnswer).packet.ownerAnswer.answer,'Yes');
 assert.equal(second.status,'paused');
 assert.equal(second.state.ownerQuestion.text,'Use a compact layout?');
 assert.equal(new Set(second.events.filter(e=>e.kind==='owner_question').map(e=>e.content.id||e.content.ownerQuestion?.id)).size,2);
});test('one Send saves every durable plan item and automatically continues the Builder batches',async t=>{
 const f=fixture(t,{multi:true}),job=await f.send('Build a full-stack reporting portal with authentication, saved reports, and CSV exports.');
 assert.equal(job.status,'awaiting_owner');
 const builders=f.calls.filter(c=>c.packet.phase==='builder');
 assert.equal(builders.length,3);
 assert.deepEqual(builders.map(c=>c.packet.plan?.index),[undefined,2,3]);
 assert.equal(job.events.filter(e=>e.kind==='plan_created').length,1);
 assert.equal(job.events.filter(e=>e.kind==='plan_item_completed').length,3);
 assert.equal(job.state.plan.complete,true);
 assert.equal(job.state.plan.items.length,3);
 assert.ok(job.state.plan.items.every(item=>item.status==='complete'&&/^[a-f0-9]{64}$/.test(item.checkpointHash)));
 assert.ok(job.state.plan.items[0].checkpointHash!==job.state.plan.items[1].checkpointHash);
 assert.equal(f.calls.filter(c=>c.packet.phase==='tester').length,1);
 assert.equal(f.calls.filter(c=>c.packet.phase==='reviewer').length,1);
});test('a paused plan resumes at the next incomplete item without redoing the saved batch',async t=>{
 const f=fixture(t,{multi:true,pauseSecond:true}),paused=await f.send('Build a full-stack reporting portal with authentication, saved reports, and CSV exports.');
 assert.equal(paused.status,'paused');
 assert.equal(paused.state.plan.current,1);
 assert.equal(paused.state.plan.items[0].status,'complete');
 assert.equal(paused.state.plan.items[1].status,'pending');
 const firstCheckpoint=paused.state.plan.items[0].checkpointHash;
 const retry=f.studio.retry(paused.id,{requestId:'plan-resume',expectedVersion:paused.version,prompt:'Continue the saved plan.',mode:'resume'});
 await f.studio.drive(retry.id,f.studio.active.get(retry.id));
 const done=f.studio.detail(paused.id);
 assert.equal(done.status,'awaiting_owner');
 assert.equal(done.state.plan.complete,true);
 assert.equal(done.state.plan.items[0].checkpointHash,firstCheckpoint);
 assert.equal(done.state.plan.items.filter(item=>item.id==='item-1').length,1);
 assert.equal(done.events.filter(e=>e.kind==='plan_item_completed'&&e.content.planItemId==='item-1').length,1);
 assert.equal(f.calls.filter(c=>c.packet.phase==='builder').length,4);
});test('a ten-item plan continues automatically past the former eight-item ceiling',async t=>{
 const f=fixture(t,{long:true}),job=await f.send('Build a full-stack reporting portal with ten implementation areas.');
 assert.equal(job.status,'awaiting_owner');
 assert.equal(job.state.plan.items.length,10);
 assert.equal(job.state.plan.complete,true);
 assert.equal(job.events.filter(e=>e.kind==='plan_item_completed').length,10);
 assert.equal(f.calls.filter(c=>c.packet.phase==='builder').length,10);
});test('one assignment completes plan batches, a correction, independent retest and owner review',async t=>{
 const f=fixture(t,{multi:true,verification:true,missingOnce:true}),job=await f.send('Build a full-stack dashboard with login, private account storage, saved reports, and CSV exports.');
 assert.equal(job.status,'awaiting_owner');
 assert.equal(job.state.plan.complete,true);
 assert.equal(job.state.plan.items.length,3);
 assert.equal(job.state.corrections,1);
 assert.equal(job.state.review.decision,'approved');
 assert.equal(job.state.tests.passed,true);
 assert.equal(job.events.filter(e=>e.kind==='plan_item_completed').length,3);
 assert.equal(job.events.filter(e=>e.kind==='correction_started').length,1);
 assert.equal(f.calls.filter(c=>c.packet.phase==='builder').length,4);
});test('substantial Send hands the saved Builder criteria to both independent roles',async t=>{
 const f=fixture(t),job=await f.send('Build a full-stack reporting portal with authentication, saved reports, and CSV exports.');
 assert.equal(job.status,'awaiting_owner');
 assert.deepEqual(f.calls.map(c=>c.packet.developmentMethod?.id),['bmad-style','bmad-style','bmad-style']);
 assert.deepEqual(f.calls[1].packet.methodEvidence.acceptanceCriteria,criteria);
 assert.deepEqual(f.calls[2].packet.methodEvidence.acceptanceCriteria,criteria);
 assert.ok(job.events.some(e=>e.kind==='method_selected'&&e.content.method.reason));
 assert.equal(f.runs.length,2);
});

test('debugging verifies the named regression before and after the fix, even after a Tester fallback',async t=>{
 const f=fixture(t,{failTester:true}),job=await f.send('Fix the discount bug: negative discounts are accepted. Also add a CSV export.');
 assert.equal(job.status,'awaiting_owner');
 assert.ok(f.calls.every(c=>c.packet.developmentMethod?.id==='debugging'));
 assert.deepEqual(f.calls.filter(c=>c.packet.phase==='tester').map(c=>c.agent),['codex-personal','codex-school']);
 assert.equal(f.runs[1].baseline.edits[0].content,f.before);
 assert.equal(f.runs[2].baseline,undefined);
 assert.equal(job.state.tests.debugging.status,'verified');
 assert.equal(f.calls.at(-1).packet.testResults.debugging.status,'verified');
});

test('lightweight and ambiguous requests avoid planning calls and missing goals stay local',async t=>{
 const f=fixture(t),small=await f.send('Rename the Save button to Download.');
 assert.equal(small.status,'awaiting_owner');
 assert.equal(small.state.developmentMethod.id,'lightweight');
 assert.equal(f.calls.length,3);
 const ambiguous=await f.send('Add accessible keyboard shortcuts.');
 assert.equal(ambiguous.state.developmentMethod.id,'lightweight');
 assert.match(ambiguous.state.developmentMethod.reason,/default/i);
 const calls=f.calls.length,unclear=await f.send('Fix it');
 assert.equal(unclear.status,'ready');
 assert.equal(f.calls.length,calls);
 assert.ok(unclear.events.some(e=>e.kind==='method_clarification'&&/should change/i.test(e.content.question)));
});

test('a same-task retry keeps the debugging method even when the retry wording sounds lightweight',async t=>{
 const f=fixture(t,{pauseTester:true}),paused=await f.send('Fix the crash when saving the report.');
 assert.equal(paused.status,'paused');
 const retry=f.studio.retry(paused.id,{requestId:'retry-same-method',expectedVersion:paused.version,prompt:'Rename the validation label.',mode:'resume'});
 await f.studio.drive(retry.id,f.studio.active.get(retry.id));
 const done=f.studio.detail(paused.id);
 assert.equal(done.status,'awaiting_owner');
 assert.equal(done.state.developmentMethod.id,'debugging');
 assert.equal(done.events.filter(e=>e.kind==='method_selected').length,1);
 assert.equal(f.calls.filter(c=>c.packet.phase==='builder').length,1);
 assert.ok(f.calls.every(c=>c.packet.developmentMethod.id==='debugging'));
});

test('a blocked reproduction records the attempt and gives the Reviewer provisional evidence',async t=>{
 const f=fixture(t,{blocked:true}),done=await f.send('Diagnose the backend error when saving.');
 assert.equal(done.status,'awaiting_owner');
 assert.equal(f.runs.length,2);
 assert.equal(f.runs[1].baseline,undefined);
 assert.equal(done.state.tests.debugging.status,'provisional');
 assert.match(f.calls.at(-1).packet.methodEvidence.reproduction.attempt,/unavailable service/);
 assert.match(f.calls.at(-1).packet.methodInstructions,/provisional/);
});

test('a substantial run with missing criteria pauses before applying the patch or dispatching Tester',async t=>{
 const f=fixture(t,{omitPlan:true}),done=await f.send('Implement a full-stack reporting portal.');
 assert.equal(done.status,'paused');
 assert.equal(done.state.failure.code,'method_evidence_missing');
 assert.equal(f.calls.length,1);
 assert.equal(fs.readFileSync(f.repo.resolve('app.mjs'),'utf8'),f.before);
});

test('security-sensitive Send verifies the Builder main check and the independent failure and boundary checks',async t=>{
 const f=fixture(t,{verification:true}),job=await f.send('Build a full-stack dashboard with login and private account storage.');
 assert.equal(job.status,'awaiting_owner');
 assert.deepEqual(f.runs[0].testFiles,['builder.test.mjs']);
 assert.deepEqual(f.runs[1].testFiles,['app.test.mjs']);
 const reviewer=f.calls.at(-1).packet;
 assert.equal(reviewer.builderVerification.check,'main workflow');
 assert.equal(reviewer.builderVerification.executed,true);
 assert.match(reviewer.builderVerification.outputExcerpt[0].stdout,/main workflow passed/);
 assert.equal(reviewer.builderVerification.names[0].name,'main workflow');
 assert.equal(reviewer.testResults.verification.failure.passed,true);
 assert.equal(reviewer.testResults.verification.security.passed,true);
});

test('Reviewer returns a specific missing boundary check and later evidence clears the owner gate',async t=>{
 const f=fixture(t,{verification:true,missingOnce:true}),job=await f.send('Build a full-stack dashboard with login and private account storage.');
 const reviews=f.calls.filter(call=>call.packet.phase==='reviewer');
 assert.equal(reviews.length,2);
 assert.match(reviews[0].packet.verificationGaps.join(' '),/cross the access boundary/);
 assert.equal(reviews[0].packet.testResults.verification.security.passed,false);
 assert.deepEqual(reviews[1].packet.verificationGaps,[]);
 assert.ok(job.events.some(event=>event.kind==='independent_review'&&event.content.findings.some(finding=>finding.includes('another account'))));
 assert.equal(job.status,'awaiting_owner');
});

test('an approving Reviewer cannot send a run with missing required access evidence to owner acceptance',async t=>{
 const f=fixture(t,{verification:true,missingOnce:true,alwaysApprove:true}),job=await f.send('Build a full-stack dashboard with login and private account storage.');
 assert.equal(job.status,'paused');
 assert.equal(job.state.phase,'tester');
 assert.match(job.state.alert,/cross the access boundary/);
 assert.throws(()=>f.studio.accept(job.id),/passing tests/);
});

for (const condition of ['changed checkpoint', 'expired approval', 'competing workspace claim']) {
 test('owner answer preserves the paused question on '+condition,async t=>{
  const f=fixture(t,{askOnce:true});
  const paused=await f.send('Build a full-stack reporting portal.');
  const question=paused.state.ownerQuestion;
  assert.ok(question);
  if(condition==='changed checkpoint')fs.appendFileSync(f.repo.resolve('app.mjs'),'\n// Owner edit');
  if(condition==='expired approval')f.studio.change(paused.id,'paused',{runApproval:{...paused.state.runApproval,expiresAt:'2000-01-01T00:00:00Z'}},'fixture');
  if(condition==='competing workspace claim'){
   const other=f.studio.create(f.project.id,'Other fixture');
   f.studio.claimWorkspace(other.id,f.repo.root);
  }
  const before=f.studio.get(paused.id);
  assert.throws(()=>f.studio.answerQuestion(paused.id,{questionId:question.id,answer:'Blue'}),e=>e.status===409);
  assert.deepEqual(f.studio.get(paused.id),before);
  assert.equal(f.calls.length,1);
 });
}

test('an incomplete plan still rejects a changed checkpoint or changed approved terms',async t=>{
 const f=fixture(t,{multi:true,pauseSecond:true});
 const failed=await f.send('Build a full-stack reporting portal with authentication, saved reports, and CSV exports.');
 // Replay the dispatch state before the failure appended its diagnostic finding.
 const paused={...failed,state:{...failed.state,problems:[]}};
 assert.equal(paused.state.plan.current,1);
 assert.ok(f.studio.runScope.check(paused,paused.request_id));
 const changed={...paused,state:{...paused.state,runApproval:{...paused.state.runApproval,maxCalls:999}}};
 assert.throws(()=>f.studio.runScope.check(changed,changed.request_id),e=>e.status===409);
 fs.appendFileSync(f.repo.resolve('app.mjs'),'\n// Owner changed the saved batch');
 assert.throws(()=>f.studio.runScope.check(paused,paused.request_id),e=>e.status===409);
 assert.equal(f.calls.length,2);
});

test('active instructions are idempotent and a compatible edit becomes a tested and reviewed plan batch',async t=>{
 let f,originalRequest;
 f=fixture(t,{multi:true,onCall(packet,count){
  if(count!==1)return;
  const active=f.studio.get(packet.chatId);
  originalRequest=active.request_id;
  const submit={text:'Also add light mode.',submissionId:'active-queue-first'};
  f.studio.message(active.id,submit);
  f.studio.message(active.id,submit);
  f.studio.message(active.id,{text:'Replace the framework.',submissionId:'active-queue-second'});
  const [first,second]=f.studio.detail(active.id).instructionQueue;
  assert.equal(first.status,'queued');
  const other=f.studio.create(f.project.id,'Separate conversation');
  assert.throws(()=>f.studio.editInstruction(other.id,first.id,{version:0,cancel:true}),e=>e.status===409);
  f.studio.editInstruction(active.id,first.id,{version:0,text:'Also add dark mode.'});
  assert.throws(()=>f.studio.editInstruction(active.id,first.id,{version:0,cancel:true}),e=>e.status===409);
  f.studio.editInstruction(active.id,second.id,{version:0,cancel:true});
  assert.equal(f.studio.get(active.id).status,'running');
 }});
 const done=await f.send('Build a full-stack reporting portal.');
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.request_id,originalRequest);
 assert.equal(done.state.plan.items.length,4);
 assert.equal(done.state.plan.items.at(-1).title,'Also add dark mode.');
 assert.equal(f.calls.filter(call=>call.packet.phase==='builder').length,4);
 assert.deepEqual(f.calls.slice(-2).map(call=>call.packet.phase),['tester','reviewer']);
 assert.deepEqual(done.instructionQueue.map(item=>item.status),['completed','cancelled']);
 assert.equal(done.events.filter(e=>e.kind==='message_queued').length,2);
});

test('a conflicting instruction remains visible and cannot silently alter the approved plan',async t=>{
 let f;
 f=fixture(t,{multi:true,onCall(packet,count){
  if(count===1)f.studio.message(packet.chatId,{text:'Also add dark mode.',submissionId:'conflicting-instruction'});
 }});
 const done=await f.send('Build a full-stack reporting portal without dark mode.');
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.state.plan.items.length,3);
 assert.equal(done.instructionQueue[0].status,'needs_clarification');
});

test('a saved answer can recover before dispatch without restarting the original request',async t=>{
 const f=fixture(t,{askOnce:true});
 const paused=await f.send('Build a full-stack reporting portal.');
 f.studio.answerQuestion(paused.id,{questionId:paused.state.ownerQuestion.id,answer:'Blue'});
 // Simulate loss of the in-memory scheduler before it can reserve another call.
 f.studio.active.delete(paused.id);
 f.studio.handoffs.recoverInterrupted();
 assert.ok(f.studio.active.has(paused.id));
 await f.studio.drive(paused.id,f.studio.active.get(paused.id));
 const done=f.studio.detail(paused.id);
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.request_id,paused.request_id);
 assert.equal(f.calls.filter(call=>call.packet.ownerAnswer&&call.packet.phase==='builder').length,1);
});

for(const phase of ['tester','reviewer'])test('an owner answer resumes the same '+phase+' with previously saved work',async t=>{
 const f=fixture(t,{askOnce:phase});
 const paused=await f.send('Build a full-stack reporting portal.');
 const question=paused.state.ownerQuestion;
 assert.equal(question.phase,phase);
 assert.equal(question.recommended,'Blue');
 if(phase==='tester')assert.throws(()=>f.studio.answerQuestion(paused.id,{questionId:question.id,selections:['Blue','Blue']}),e=>e.status===400);
 const answer=phase==='tester'?{selections:['Amber','Blue']}:{answer:'Use a muted blue'};
 f.studio.answerQuestion(paused.id,{questionId:question.id,...answer});
 await f.studio.drive(paused.id,f.studio.active.get(paused.id));
 const done=f.studio.detail(paused.id);
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.request_id,paused.request_id);
 assert.equal(f.calls.filter(call=>call.packet.phase==='builder').length,1);
 assert.equal(f.calls.filter(call=>call.packet.phase===phase).length,2);
 if(phase==='reviewer')assert.deepEqual(done.state.tests,paused.state.tests);
 else assert.deepEqual(done.state.ownerAnswer.selections,answer.selections);
});

test('a pending question and instruction survive a real backend process reopen and continue once',async t=>{
 let f;
 f=fixture(t,{multi:true,onCall(packet,count){
  if(count!==2)return;
  f.studio.message(packet.chatId,{text:'Also add dark mode.',submissionId:'restart-instruction'});
  return {report:'Need the owner to choose an accent.',files:[],review:null,ownerQuestion:{text:'Which accent?',why:'Choose the accent before saving this batch.',choices:['Blue','Amber']}};
 }});
 const paused=await f.send('Build a full-stack reporting portal.');
 const queue=paused.instructionQueue[0],question=paused.state.ownerQuestion;
 const firstCheckpoint=paused.state.plan.items[0].checkpointHash;
 const config={DATABASE_PATH:path.join(f.dir,'db.sqlite'),WORKSPACE_DIR:path.join(f.dir,'projects'),BACKUP_DIR:path.join(f.dir,'backups')};
 await f.studio.close();
 f.runtime.team.messenger.close();
 f.runtime.db.prepare('DELETE FROM team_runtime_lease').run();
 f.runtime.db.close();
 const app=pathToFileURL(path.resolve('src/app.js')).href,cfg=pathToFileURL(path.resolve('src/config/index.js')).href;
 const script=`import {createApp} from ${JSON.stringify(app)};import {loadConfig} from ${JSON.stringify(cfg)};
 let scheduled=0,dispatch;const calls=[];
 const workers={availability:async()=>({ok:true}),async call(agent,packet){
  calls.push(packet.phase==='builder'?packet.plan.id:packet.phase);
  if(packet.phase==='builder'){
   if(packet.ownerAnswer?.answer!=='Blue')throw Error('Missing saved answer');
   return {report:'Simulated Builder',files:[{path:'app.mjs',content:'export const value=1; // '+packet.plan.id},{path:'builder.test.mjs',content:'// smoke fixture'}],methodEvidence:{requirements:['Fixture'],acceptanceCriteria:['Works'],steps:['Existing batch'],mainCheck:'main workflow',dataBoundary:'Only disposable fixture files.'}};
  }
  if(packet.phase==='tester')return {report:'Simulated Tester',files:[{path:'independent.test.mjs',content:'// independent fixture'}],methodEvidence:{testPlan:'Check the saved revision.',failureCheck:'invalid value'}};
  return {report:'Simulated Reviewer',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Reviewed simulated test evidence.',findings:[]}};
 },async tests(){return {executed:true,passed:true,count:2,failed:0,exitCode:0,names:[{name:'main workflow',passed:true},{name:'invalid value',passed:true}],summary:'Simulated test runner.'};}};
 const r=createApp(loadConfig(${JSON.stringify(config)}),{fetchImpl:async()=>{throw Error('Provider network forbidden');},studioOptions:{workers,schedule:fn=>{scheduled++;dispatch=fn;}},messengerAutoPoll:false});
 const s=r.team.studio,before=s.detail(${JSON.stringify(paused.id)});const first=scheduled;
 const after=s.answerQuestion(before.id,{questionId:before.state.ownerQuestion.id,answer:'Blue'});
 dispatch();await s.wait(before.id);const done=s.detail(before.id);
 console.log(JSON.stringify({status:before.status,queue:before.instructionQueue[0].id,question:before.state.ownerQuestion.id,request:after.request_id,first,scheduled,calls,done:done.status,alert:done.state.alert,checkpoint:done.state.plan.items[0].checkpointHash,instructionStatus:done.instructionQueue[0].status}));r.db.close();`;
 const child=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',timeout:30000,windowsHide:true});
 assert.equal(child.status,0,child.stderr);
 const result=JSON.parse(child.stdout.trim().split(/\r?\n/).at(-1));
 assert.equal(result.done,'awaiting_owner',result.alert);
 assert.deepEqual({...result,alert:null},{status:'paused',queue:queue.id,question:question.id,request:paused.request_id,first:0,scheduled:1,calls:['item-2','item-3','instruction-'+queue.id,'tester','reviewer'],done:'awaiting_owner',alert:null,checkpoint:firstCheckpoint,instructionStatus:'completed'});
});

test('checkpoint pause saves the in-flight batch and resumes the same request once',async t=>{
 let f;
 f=fixture(t,{multi:true,onCall(packet,count){
  if(count!==2)return;
  const job=f.studio.get(packet.chatId);
  f.studio.requestCheckpointPause(job.id,{requestId:job.request_id});
  assert.equal(f.studio.get(job.id).status,'running');
 }});
 const paused=await f.send('Build a full-stack reporting portal.');
 assert.equal(paused.status,'paused',paused.state.alert);
 assert.equal(paused.state.plan.current,2);
 assert.equal(paused.state.checkpointPause.checkpointHash,f.repo.fingerprint());
 assert.equal(f.calls.length,2);
 const body={requestId:paused.request_id,version:paused.version};
 f.studio.resumeCheckpoint(paused.id,body);
 assert.throws(()=>f.studio.resumeCheckpoint(paused.id,body),e=>e.status===409);
 await f.studio.drive(paused.id,f.studio.active.get(paused.id));
 const done=f.studio.detail(paused.id);
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 assert.equal(done.request_id,paused.request_id);
 assert.equal(f.calls.filter(call=>call.packet.phase==='builder').length,3);
});
