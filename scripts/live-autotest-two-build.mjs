import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const base='http://127.0.0.1:3000/api/console';
const projectId=process.env.PROJECT_ID||'7beb0afa-6c83-4976-9040-4a129f9a573d';
const firstPrompt='Build a tiny browser page with exactly one button labeled Change color. Clicking it changes the background color. Use one index.html with inline CSS and JavaScript, no packages or network. Keep implementation under 1000 characters. The independent Tester must supply small compatible node:test tests that exercise the actual implementation with a small DOM fixture. Keep test source under 1800 characters. The Reviewer must review the implementation and actual test evidence. Return for owner acceptance. Keep the button label exactly Change color.';
const secondPrompt='Update this existing tiny page: change the button label to Try me, and make clicking it set the background to blue. Preserve the existing app, use no packages or network. Keep implementation under 1000 characters. Independent Tester: update small node:test tests against the actual implementation for both the label and the blue click behavior, using a small DOM fixture. Keep test source under 1800 characters. Reviewer: inspect the updated implementation and actual test evidence. Return for owner acceptance.';
const token=(await (await fetch(base+'/session')).json()).data.token;
const headers={'content-type':'application/json','x-dashboard-token':token,'origin':'http://127.0.0.1:3000'};
async function call(route,body,method='POST'){const r=await fetch(base+route,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});const j=await r.json();if(!r.ok)throw Error(route+' HTTP '+r.status+' '+JSON.stringify(j));return j.data;}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(chatId,label,limit=900000){
 const started=Date.now();let last=null;
 while(Date.now()-started<limit){const j=await call('/studio/chats/'+chatId,undefined,'GET');if(j.status!==last){last=j.status;console.log(label,'status',last,'phase',j.state.phase,'agent',j.state.currentAgent||'-');}if(['awaiting_owner','paused','accepted','stopped'].includes(j.status))return j;if(j.status==='running'||j.status==='stopping'){await sleep(3000);continue;}await sleep(1000);}throw Error(label+' timeout');}
const chat=await call('/studio/projects/'+projectId+'/chats',{task:firstPrompt});
console.log('chat',chat.id);fs.mkdirSync('docs/verification/autonomous-20261110/live-autotest',{recursive:true});
const proposal=await call('/studio/chats/'+chat.id+'/send-proposal',undefined,'GET');if(proposal.issues?.length)throw Error('proposal issues: '+proposal.issues.join(' | '));
const requestId=randomUUID();await call('/studio/projects/'+projectId+'/run',{chatId:chat.id,requestId,expectedVersion:proposal.version,proposalHash:proposal.hash,availabilityFallback:true});
const first=await wait(chat.id,'build1');console.log('build1',JSON.stringify({status:first.status,phase:first.state.phase,tests:first.state.tests&&{executed:first.state.tests.executed,passed:first.state.tests.passed,count:first.state.tests.count},review:first.state.review?.decision,alert:first.state.alert}));
if(first.status!=='awaiting_owner')throw Error('build1 did not reach awaiting_owner: '+first.status);
const retry=await call('/studio/chats/'+chat.id+'/retry',{requestId:randomUUID(),prompt:secondPrompt,expectedVersion:first.version,mode:'new',availabilityFallback:true});
const second=await wait(chat.id,'build2');console.log('build2',JSON.stringify({status:second.status,phase:second.state.phase,tests:second.state.tests&&{executed:second.state.tests.executed,passed:second.state.tests.passed,count:second.state.tests.count},review:second.state.review?.decision,alert:second.state.alert}));
const evidence={projectId,chatId:chat.id,firstRequestId:requestId,secondRequestId:retry.request_id||null,first:{status:first.status,version:first.version,tests:first.state.tests,review:first.state.review,executions:first.executions},second:{status:second.status,version:second.version,tests:second.state.tests,review:second.state.review,executions:second.executions}};
fs.writeFileSync('docs/verification/autonomous-20261110/live-autotest/two-build.json',JSON.stringify(evidence,null,2));
process.exit(second.status==='awaiting_owner'?0:1);
