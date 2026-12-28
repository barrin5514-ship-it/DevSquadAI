import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

const firstPrompt='Build a tiny browser page with exactly one button labeled Change color. Clicking it changes the background color. Use one index.html with inline CSS and JavaScript, no packages or network. Keep implementation under 1000 characters. The independent Tester must supply small compatible node:test tests that exercise the actual implementation with a small DOM fixture. Keep test source under 1800 characters. The Reviewer must review the implementation and actual test evidence. Return for owner acceptance. Keep the button label exactly Change color.';
const secondPrompt='Update this existing tiny page: change the button label to Try me, and make clicking it set the background to blue. Preserve the existing app, use no packages or network. Keep implementation under 1000 characters. Independent Tester: update small node:test tests against the actual implementation for both the label and the blue click behavior, using a small DOM fixture. Keep test source under 1800 characters. Reviewer: inspect the updated implementation and actual test evidence. Return for owner acceptance.';
const quiet=process.argv.includes('--quiet');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'autotest-100-'));
let calls=0;
const methodEvidence={requirements:['A tiny browser page'],acceptanceCriteria:['Button label and click behavior'],steps:['Implement the page'],regressionTest:null,reproduction:null,mainCheck:'builder smoke',dataBoundary:'Disposable AutoTest files only',securityRelevant:false,testPlan:'Independent tests',failureCheck:'missing button',securityCheck:'no private data'};
const workers={
 preflight:async()=>null,
 availability:async()=>({ok:true}),
 call:async(agent,packet)=>{
  if(packet.phase==='builder')return {report:'Simulated builder',files:[{path:'index.html',content:packet.goal.includes('Try me')?'<button id="b">Try me</button><script>document.getElementById("b").onclick=()=>{document.body.style.background="blue"}</script>':'<button id="b">Change color</button><script>document.getElementById("b").onclick=()=>{document.body.style.background="red"}</script>'},{path:'builder.test.mjs',content:'// builder smoke'}],methodEvidence};
  if(packet.phase==='tester')return {report:'Simulated independent tester',files:[{path:'verification/cycle.test.mjs',content:'// independent fixture test '+calls++}],methodEvidence:{testPlan:'Independent browser checks',failureCheck:'failure check',securityCheck:'security check'}};
  return {report:'Simulated reviewer',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Inspected the saved implementation and tests.',findings:[]}};
 },
 tests:async()=>({executed:true,passed:true,count:4,failed:0,skipped:0,summary:'4 tests; 0 failed.',failures:[],exitCode:0,outputHash:'fixture',outputExcerpt:[{command:['simulated'],exit:0,stdout:'passed',stderr:''}],names:[{name:'builder smoke',passed:true,durationMs:1},{name:'failure check',passed:true,durationMs:1},{name:'security check',passed:true,durationMs:1},{name:'independent check',passed:true,durationMs:1}]})
};
const runtime=createApp(loadConfig({DATABASE_PATH:path.join(root,'data/main.sqlite'),WORKSPACE_DIR:path.join(root,'projects'),BACKUP_DIR:path.join(root,'backup')}),{fetchImpl:async()=>{throw Error('No network in simulation')},studioOptions:{workers}}),studio=runtime.team.studio;
const results=[];
for(let cycle=1;cycle<=100;cycle++){
 let chat;
 try{
  const project=studio.project({name:'AutoTest simulated '+cycle});
  chat=studio.create(project.id,'',true);
  const proposal=studio.runScope.sendProposal(chat.id),requestId=randomUUID();
  let job=studio.start(project.id,{chatId:chat.id,requestId,expectedVersion:proposal.version,proposalHash:proposal.hash,message:{text:firstPrompt,submissionId:requestId}});
  await new Promise(setImmediate);await studio.wait(job.id);job=studio.get(chat.id);
  if(job.status!=='awaiting_owner')throw Error('first build '+job.status+' '+(job.state.alert||''));
  const retry=studio.retry(chat.id,{requestId:randomUUID(),prompt:secondPrompt,expectedVersion:job.version,mode:'new'});
  await new Promise(setImmediate);await studio.wait(retry.id);const done=studio.get(chat.id);
  if(done.status!=='awaiting_owner')throw Error('second build '+done.status+' '+(done.state.alert||''));
  const builders=studio.detail(chat.id).executions.filter(e=>e.phase==='builder'&&e.status==='completed');
  if(builders.length!==2)throw Error('builder executions '+builders.length);
  if(!done.state.tests?.executed||!done.state.tests?.passed||done.state.tests.testedRevisionHash!==studio.root(project.id).fingerprint())throw Error('test evidence mismatch');
  results.push({cycle,passed:true});
  if(!quiet&&cycle%10===0)console.log('cycle',cycle,'ok');
 }catch(error){results.push({cycle,passed:false,error:error.message});if(!quiet)console.log('cycle',cycle,'FAIL',error.message);}
}
const passed=results.filter(r=>r.passed).length;
console.log(JSON.stringify({requested:100,passed,failed:100-passed,failures:results.filter(r=>!r.passed).slice(0,10)},null,2));
await studio.close();runtime.team.messenger.close();runtime.team.fileActions.close();runtime.team.preview.close();runtime.db.close();fs.rmSync(root,{recursive:true,force:true});
process.exit(passed===100?0:1);
