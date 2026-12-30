// SIMULATION ONLY. Real engine, recovery rules and answer readers; scripted AI answers.
// H051-H060: pressing Retry and Rebuild on paused builds, several times, with trouble
// that comes back in another place.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {faultLab,broken} from '../helpers/fault-lab.js';

const windows={skip:process.platform!=='win32'};
const DS='deepseek',CX='codex-personal',CL='claude-code';
const team={builder:DS,tester:CX,reviewer:CL};

// A worker that is wrong in a different way each time, as real AIs are.
const differently=(phase,...names)=>{let n=0;return packet=>packet.phase===phase?names[Math.min(n++,names.length-1)]:null;};

// The owner's next button must really work: a paused build with a true reason
// resumes to a finished build, and the saved files on disk match the database.
async function pressRetry(t,f,label){
 const again=await f.retry();
 assert.deepEqual(broken(again),[],label+'\n'+f.log.join('\n'));
 assert.equal(again.status,'awaiting_owner',label+'\n'+again.alert+'\n'+f.log.join('\n'));
 assert.equal(again.done,4,label+'\n'+f.log.join('\n'));
 assert.deepEqual(again.missing,[],label);
 return again;
}

// Drive one Retry without healing the other workers, so trouble can come back
// in another place. Returns the settled state of the chat.
async function retryAsIs(f){
 const studio=f.studio(),j=studio.get(f.chatId());
 try{studio.retry(f.chatId(),{requestId:randomUUID(),expectedVersion:j.version,mode:'resume',availabilityFallback:true});}
 catch(error){return {refused:error.message,status:j.status,alert:j.state.alert||'',done:0};}
 const until=Date.now()+20000;
 while(Date.now()<until){
  const now=studio.get(f.chatId());
  if(!['running','stopping'].includes(now.status)&&!studio.active.has(f.chatId()))
   return {status:now.status,alert:now.state.alert||'',done:now.state.plan?now.state.plan.items.filter(i=>i.status==='complete').length:0};
  await new Promise(r=>setTimeout(r,15));
 }
 return {status:'timeout',alert:'',done:0};
}

test('SIMULATED H051: a build paused because no independent team remains finishes when the owner presses Retry, and the saved files are all there',windows,async t=>{
 // Both strong testers are out of usage, so the Builder's lost answer cannot be
 // covered and the build pauses for the owner.
 const f=await faultLab({sick:{[DS]:'dropped',[CX]:'usageLimit',[CL]:'usageLimit'},roles:team,fallback:true,backup:true,waitMs:40000,maxCalls:80});
 t.after(()=>f.close());
 const first=await f.run();
 assert.deepEqual(broken(first),[],f.log.join('\n'));
 assert.equal(first.status,'paused',first.alert+'\n'+f.log.join('\n'));
 assert.match(first.alert,/DeepSeek|Codex|Claude|Nemotron|unknown/);
 assert.equal(first.done,0);
 const again=await pressRetry(t,f,'after Retry');
 assert.equal(again.calls>first.calls,true);
 // The saved files on disk are the ones the database says are done.
 const repo=f.studio().root(f.studio().get(f.chatId()).project_id);
 for(const name of ['src/module-1.mjs','src/module-2.mjs','src/module-3.mjs','src/module-4.mjs'])assert.equal(fs.existsSync(path.join(repo.root,name)),true,name);
});

test('SIMULATED H052: trouble that comes back in another place after Retry is still paused with a true reason, and a second Retry finishes',windows,async t=>{
 // First the Builder loses its answer while both strong testers are out of
 // usage. When the owner presses Retry the Builder is fine but the Tester is
 // the one that cannot be reached.
 let healed=false;const only=(...phases)=>p=>phases.includes(p.phase)?'refused':null;
 const sick={[DS]:p=>p.phase==='builder'&&!healed?'refused':p.phase==='tester'?'refused':null,[CX]:only('builder','tester'),[CL]:only('builder','tester')};
 const f=await faultLab({sick,roles:team,fallback:true,backup:false,waitMs:40000,maxCalls:90});
 t.after(()=>f.close());
 const first=await f.run();
 assert.deepEqual(broken(first),[],f.log.join('\n'));
 assert.equal(first.status,'paused',first.alert+'\n'+f.log.join('\n'));
 assert.match(first.alert,/DeepSeek|Codex|Claude|Nemotron|unknown/);
 // Heal only the Builder; the Tester is still unreachable.
 healed=true;
 const second=await retryAsIs(f);
 assert.equal(second.refused,undefined,second.refused);
 assert.equal(second.status,'paused',second.alert+'\n'+f.log.join('\n'));
 assert.match(second.alert,/DeepSeek|Codex|Claude/);
 assert.equal(second.done,4,'the Builder work was not lost');
 const again=await pressRetry(t,f,'after second Retry');
 assert.equal(again.done,4);
});

test('SIMULATED H053: Rebuild after a pause goes back to the Builder from the saved files and finishes without redoing completed steps',windows,async t=>{
 // The Tester is wrong in every way and both strong reviewers are out of usage,
 // so the build pauses after the Builder has finished all four steps.
 const f=await faultLab({sick:{[CX]:'noFiles',[CL]:'usageLimit'},roles:team,fallback:true,backup:true,waitMs:40000,maxCalls:90});
 t.after(()=>f.close());
 const first=await f.run();
 assert.deepEqual(broken(first),[],f.log.join('\n'));
 assert.equal(first.status,'paused',first.alert+'\n'+f.log.join('\n'));
 assert.equal(first.done,4,'the Builder finished before the Tester failed');
 const again=await f.rebuild();
 assert.deepEqual(broken(again),[],f.log.join('\n'));
 assert.equal(again.status,'awaiting_owner',again.alert+'\n'+f.log.join('\n'));
 assert.equal(again.done,4);
 // Rebuild hands the finished files to the Builder once. It does not start the four steps again.
 const builderCalls=f.sent.filter(s=>s.agent===DS&&s.phase==='builder').length;
 assert.ok(builderCalls<=5,'the completed Builder steps are not repeated');
});

test('SIMULATED H054: Retry then Rebuild, with the trouble moving from the Tester to the Reviewer, ends finished',windows,async t=>{
 // The Tester is wrong and both strong reviewers are out of usage. After the
 // owner presses Retry the Tester is fine but the Reviewer is the one that
 // cannot be reached.
 let healed=false;
 const sick={[CX]:p=>!healed&&p.phase==='tester'?'noFiles':p.phase==='reviewer'?'refused':null,[CL]:p=>p.phase==='reviewer'||!healed?'refused':null};
 const f=await faultLab({sick,roles:team,fallback:true,backup:false,waitMs:40000,maxCalls:90});
 t.after(()=>f.close());
 const first=await f.run();
 assert.deepEqual(broken(first),[],f.log.join('\n'));
 assert.equal(first.status,'paused',first.alert+'\n'+f.log.join('\n'));
 // Heal the Tester only; the Reviewer is still broken.
 healed=true;
 const second=await retryAsIs(f);
 assert.equal(second.refused,undefined,second.refused);
 assert.equal(second.status,'paused',second.alert+'\n'+f.log.join('\n'));
 assert.match(second.alert,/Codex|Claude/);
 const again=await f.rebuild();
 assert.deepEqual(broken(again),[],f.log.join('\n'));
 assert.equal(again.status,'awaiting_owner',again.alert+'\n'+f.log.join('\n'));
 assert.equal(again.done,4);
});

test('SIMULATED H055: pressing Retry three times in a row on the same paused build never goes in circles and ends finished',windows,async t=>{
 // The Tester is wrong in a different way each time it is asked, and both
 // strong reviewers are out of usage, so the build pauses.
 const f=await faultLab({sick:{[CX]:differently('tester','noFiles','emptyTests','noFiles'),[CL]:'usageLimit'},roles:team,fallback:true,backup:false,waitMs:40000,maxCalls:120});
 t.after(()=>f.close());
 const first=await f.run();
 assert.deepEqual(broken(first),[],f.log.join('\n'));
 assert.equal(first.status,'paused',first.alert+'\n'+f.log.join('\n'));
 let result=first;
 for(let i=0;i<3&&result.status!=='awaiting_owner';i++)result=await f.retry();
 assert.deepEqual(broken(result),[],f.log.join('\n'));
 assert.equal(result.status,'awaiting_owner',result.alert+'\n'+f.log.join('\n'));
 assert.equal(result.done,4);
 assert.equal(result.runaway,false);
});

test('SIMULATED H056: a Retry that is refused because the saved files changed says so in plain words and leaves the saved work intact',windows,async t=>{
 // The Builder loses its answer while both strong testers are out of usage.
 const f=await faultLab({sick:{[CX]:'refused',[CL]:'usageLimit'},roles:team,fallback:true,backup:true,waitMs:40000,maxCalls:80});
 t.after(()=>f.close());
 const first=await f.run();
 assert.deepEqual(broken(first),[],f.log.join('\n'));
 assert.equal(first.status,'paused',first.alert+'\n'+f.log.join('\n'));
 // The owner edits a saved file by hand while the build is paused.
 const studio=f.studio(),j=studio.get(f.chatId()),repo=studio.root(j.project_id);
 fs.writeFileSync(path.join(repo.root,'src','module-1.mjs'),'export const module1=99;\n');
 const again=await f.retry();
 assert.equal(again.status,'paused',again.alert+'\n'+f.log.join('\n'));
 assert.match(again.refused||again.alert,/changed|Review these files/i);
 // The owner's edit is still on disk; nothing was overwritten.
 assert.match(fs.readFileSync(path.join(repo.root,'src','module-1.mjs'),'utf8'),/module1=99/);
});

test('SIMULATED H057: after a pause the owner can press Retry, then Rebuild, and the build ends finished with the same files',windows,async t=>{
 // The Reviewer is wrong and both strong testers are out of usage, so the
 // build pauses after the Builder has finished all four steps.
 const f=await faultLab({sick:{[CL]:'noFiles',[CX]:'usageLimit'},roles:team,fallback:true,backup:true,waitMs:40000,maxCalls:90});
 t.after(()=>f.close());
 const first=await f.run();
 assert.deepEqual(broken(first),[],f.log.join('\n'));
 assert.equal(first.status,'paused',first.alert+'\n'+f.log.join('\n'));
 assert.equal(first.done,4);
 const retried=await f.retry();
 assert.deepEqual(broken(retried),[],f.log.join('\n'));
 assert.equal(retried.status,'awaiting_owner',retried.alert+'\n'+f.log.join('\n'));
 assert.equal(retried.done,4);
 // The saved files on disk are the ones the database says are done.
 const studio=f.studio(),j=studio.get(f.chatId()),repo=studio.root(j.project_id);
 for(const name of ['src/module-1.mjs','src/module-2.mjs','src/module-3.mjs','src/module-4.mjs'])assert.equal(fs.existsSync(path.join(repo.root,name)),true,name);
});

test('SIMULATED H058: a pause caused by workers that cannot be reached is resumed by Retry without redoing the Builder',windows,async t=>{
 // The Builder is done; nobody else can be reached.
 const f=await faultLab({sick:{[CX]:'refused',[CL]:'usageLimit'},roles:team,fallback:true,backup:true,waitMs:40000,maxCalls:80});
 t.after(()=>f.close());
 const first=await f.run();
 assert.deepEqual(broken(first),[],f.log.join('\n'));
 assert.equal(first.status,'paused',first.alert+'\n'+f.log.join('\n'));
 const before=f.sent.filter(s=>s.agent===DS&&s.phase==='builder').length;
 const again=await pressRetry(t,f,'after Retry');
 const after=f.sent.filter(s=>s.agent===DS&&s.phase==='builder').length;
 assert.equal(after,before,'no completed Builder step is repeated');
 assert.equal(again.done,4);
});

test('SIMULATED H059: a build paused by a Tester that cannot be reached finishes when the owner presses Retry, and the Tester is not asked to test its own work',windows,async t=>{
 // The Tester cannot be reached and both strong reviewers are out of usage.
 const f=await faultLab({sick:{[CX]:'refused',[CL]:'usageLimit'},roles:team,fallback:true,backup:true,waitMs:40000,maxCalls:90});
 t.after(()=>f.close());
 const first=await f.run();
 assert.deepEqual(broken(first),[],f.log.join('\n'));
 assert.equal(first.status,'paused',first.alert+'\n'+f.log.join('\n'));
 assert.match(first.alert,/Codex|Claude/);
 const again=await pressRetry(t,f,'after Retry');
 assert.equal(again.done,4);
 // Nobody tests or reviews their own work: the Tester is never the Builder.
 const testerCalls=f.sent.filter(s=>s.phase==='tester');
 assert.equal(testerCalls.every(s=>s.agent!==DS),true,'the Builder never tests its own work');
});

test('SIMULATED H060: Rebuild after a pause caused by a Reviewer that cannot be reached finishes and the Reviewer is not the Builder',windows,async t=>{
 // The Reviewer cannot be reached and both strong testers are out of usage.
 const f=await faultLab({sick:{[CL]:'refused',[CX]:'usageLimit'},roles:team,fallback:true,backup:true,waitMs:40000,maxCalls:90});
 t.after(()=>f.close());
 const first=await f.run();
 assert.deepEqual(broken(first),[],f.log.join('\n'));
 assert.equal(first.status,'paused',first.alert+'\n'+f.log.join('\n'));
 assert.match(first.alert,/Claude/);
 const again=await f.rebuild();
 assert.deepEqual(broken(again),[],f.log.join('\n'));
 assert.equal(again.status,'awaiting_owner',again.alert+'\n'+f.log.join('\n'));
 assert.equal(again.done,4);
 const reviewerCalls=f.sent.filter(s=>s.phase==='reviewer');
 assert.equal(reviewerCalls.every(s=>s.agent!==DS),true,'the Builder never reviews its own work');
});
