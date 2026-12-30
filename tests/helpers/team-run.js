import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../../src/app.js';
import {loadConfig} from '../../src/config/index.js';

// Simulation: a whole run started the way Build it starts one, with the repair
// council and takeovers on. Only worker replies and test results are scripted.
const passed=['main check','failure check','security check'].map(name=>({name,passed:true,durationMs:1}));
export const good={
 builder:n=>({report:'Built.',methodEvidence:{requirements:['Show a page'],acceptanceCriteria:['The page opens'],steps:['Write the page'],blueprint:[{file:'page.txt',step:1,provides:[],purpose:'The page'}],mainCheck:'main check',dataBoundary:'The page only.'},files:[{path:'page.txt',content:'ready '+n},{path:'smoke.test.mjs',content:'// smoke'}]}),
 tester:()=>({report:'Tested.',methodEvidence:{testPlan:'Check the page.',failureCheck:'failure check',securityCheck:'security check'},files:[{path:'verification/app.test.mjs',content:'// independent'}]}),
 reviewer:p=>({report:'Reviewed.',files:[],review:{...p.reviewBinding,decision:'approved',summary:'Fine.',findings:[]}})
};
export async function teamRun(t,{roles,available=['deepseek','codex-personal','claude-code','nemotron'],worker,tests=()=>null,council,wait=true}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'team-run-')),calls=[],up=new Set(available);
 const workers={preflight:async()=>null,availability:async id=>({ok:up.has(id),code:up.has(id)?undefined:'auth_missing'}),nemotron:{status:()=>({ok:up.has('nemotron')}),refresh:async()=>({ok:up.has('nemotron'),code:'provider_unavailable'})},
  async call(agent,p,root){
   calls.push({agent,phase:p.phase,problems:p.problems,packet:p});
   const n=calls.filter(c=>c.agent===agent&&c.phase===p.phase).length;
   if(p.phase.startsWith('council_')){
    const said=council?.(agent,p,n);if(said)return {report:JSON.stringify(said),files:[],review:null};
    return {report:JSON.stringify(p.phase==='council_synthesis'?{causeKey:'same-cause',fixKey:'same-fix',supports:p.diagnoses.map(d=>d.executionId),plan:'Do the step again as asked.',why:'All agree.'}:{causeKey:'same-cause',fixKey:'same-fix',cause:'The step went wrong.',fix:'Do it again.',confidence:'high'}),files:[],review:null};
   }
   const reply=await worker?.({agent,phase:p.phase,n,p,root,s:r.team.studio}); // s.stop(p.chatId) works from here
   return reply??good[p.phase](p.phase==='builder'?n:p);
  },
  tests:async(root,signal,record,o)=>tests(o,root,record)||{executed:true,passed:true,count:3,failed:0,exitCode:0,summary:'3 passed',names:passed,failures:[]}};
 const r=createApp(loadConfig({DATABASE_PATH:path.join(dir,'data/db.sqlite'),WORKSPACE_DIR:path.join(dir,'projects'),BACKUP_DIR:path.join(dir,'backup'),DEEPSEEK_API_KEY:'fixture-'+'d'.repeat(20),DEEPSEEK_MODEL:'deepseek-flash',OPENROUTER_API_KEY:'fixture-'+'o'.repeat(20),OPENROUTER_FREE_CONFIRMED:'true'}),{fetchImpl:async()=>{throw Error('Offline');},messengerAutoPoll:false,studioOptions:{workers}}),s=r.team.studio;
 t.after(async()=>{await s.close();r.team.messenger.close();r.team.preview.close();r.team.fileActions.close();r.db.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:5});});
 const project=s.project({name:'Team run'}),chat=s.create(project.id,'Make a page that says ready.');
 r.db.prepare("UPDATE studio_chats SET state=json_set(state,'$.roles',json(?)) WHERE id=?").run(JSON.stringify(roles),chat.id);
 const settle=async()=>{await new Promise(setImmediate);await s.wait(chat.id);return s.detail(chat.id);};
 const proposal=s.runScope.sendProposal(chat.id);if(proposal.issues.length)throw Error(proposal.issues.join(' '));
 s.start(project.id,{chatId:chat.id,requestId:crypto.randomUUID(),expectedVersion:proposal.version,proposalHash:proposal.hash,...(proposal.availabilityFallback?{availabilityFallback:true}:{}),...(proposal.limits.council?{repairCouncil:true}:{})});
 const count=(phase,agent)=>calls.filter(c=>(phase==='council'?c.phase.startsWith('council_'):c.phase===phase)&&(!agent||c.agent===agent)).length;
 return {s,r,calls,count,up,settle,id:chat.id,projectId:project.id,root:()=>s.root(project.id).root,done:wait?await settle():null,
  retry:async(extra={})=>{s.retry(chat.id,{requestId:crypto.randomUUID(),mode:'resume',expectedVersion:s.get(chat.id).version,availabilityFallback:true,...extra});return settle();}};
}
