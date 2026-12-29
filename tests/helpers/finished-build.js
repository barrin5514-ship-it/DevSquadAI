import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../../src/app.js';
import {loadConfig} from '../../src/config/index.js';

// Simulation: every worker and test result here is a fixture. No real AI is contacted.
export const roles={builder:'claude-code',tester:'codex-personal',reviewer:'deepseek'},check='verification/app.test.mjs';
export async function finished(t,{files=[]}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hand-edits-')),sent=[],ran=[];let result=()=>null,fail=null,called=()=>{};
 const names=['main check','failure check','security check'].map(name=>({name,passed:true,durationMs:1}));
 const workers={preflight:async()=>null,call:async(agent,packet)=>{
  sent.push({agent,phase:packet.phase,handEdits:packet.handEdits,returningVisitors:packet.returningVisitors,skills:packet.skills,goal:packet.goal});called(packet.phase);if(fail===packet.phase)throw {code:'connection_error',stopped:true,writeAccessEnded:true};
  if(packet.phase==='builder')return {report:'Built.',methodEvidence:{mainCheck:'main check',dataBoundary:'The page only.'},files:[{path:'page.txt',content:'v'+sent.length},{path:'smoke.test.mjs',content:'// smoke'},...(sent.length===1?files:[])]};
  if(packet.phase==='tester')return {report:'Tested.',methodEvidence:{testPlan:'Check the page.',failureCheck:'failure check',securityCheck:'security check'},files:[{path:check,content:'// checks '+sent.length}]};
  return {report:'Reviewed.',files:[],review:{...packet.reviewBinding,decision:'approved',summary:'Fine.',findings:[]}};
 },tests:async(root,signal,onRecord,options)=>{ran.push(options);return result(options)||{executed:true,passed:true,count:3,failed:0,exitCode:0,summary:'3 passed',names,failures:[]};}};
 const r=createApp(loadConfig({DATABASE_PATH:path.join(dir,'data/db.sqlite'),WORKSPACE_DIR:path.join(dir,'projects'),BACKUP_DIR:path.join(dir,'backup')}),{fetchImpl:async()=>{throw Error('No network');},studioOptions:{workers}}),s=r.team.studio;
 t.after(async()=>{await s.close();r.team.messenger.close();r.team.fileActions.close();r.team.preview.close();r.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const p=s.project({name:'Hand edits'});
 const chat=s.create(p.id,'Change the page text.'),settle=async()=>{await new Promise(setImmediate);await s.wait(chat.id);return s.detail(chat.id);};
 r.db.prepare('UPDATE studio_chats SET state=json_set(state,?,json(?)) WHERE id=?').run('$.roles',JSON.stringify(roles),chat.id);
 const proposal=s.runScope.sendProposal(chat.id);s.start(p.id,{chatId:chat.id,requestId:crypto.randomUUID(),expectedVersion:proposal.version,proposalHash:proposal.hash});
 const done=await settle();assert.equal(done.status,'awaiting_owner',done.state.alert);
 const root=s.root(p.id).root,write=(name,text)=>fs.writeFileSync(path.join(root,name),text);
 return {s,r,id:chat.id,done,sent,ran,settle,root,write,setResult:fn=>{result=fn;},failAt:phase=>{fail=phase;},onCall:fn=>{called=fn;},ask:(extra={})=>s.retry(chat.id,{requestId:crypto.randomUUID(),mode:'check',expectedVersion:s.get(chat.id).version,...extra})};
}
