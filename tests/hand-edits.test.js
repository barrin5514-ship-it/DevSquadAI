import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';
import {returningVisitors} from '../src/services/studio-rulebook.js';

// Simulation: every worker and test result here is a fixture. No real AI is contacted.
const roles={builder:'claude-code',tester:'codex-personal',reviewer:'deepseek'},check='verification/app.test.mjs';
async function finished(t,{files=[]}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hand-edits-')),sent=[],ran=[];let result=()=>null,fail=null;
 const names=['main check','failure check','security check'].map(name=>({name,passed:true,durationMs:1}));
 const workers={preflight:async()=>null,call:async(agent,packet)=>{
  sent.push({agent,phase:packet.phase,handEdits:packet.handEdits,returningVisitors:packet.returningVisitors,goal:packet.goal});if(fail===packet.phase)throw {code:'connection_error',stopped:true,writeAccessEnded:true};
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
 return {s,r,id:chat.id,done,sent,ran,settle,root,write,setResult:fn=>{result=fn;},failAt:phase=>{fail=phase;},ask:(extra={})=>s.retry(chat.id,{requestId:crypto.randomUUID(),mode:'check',expectedVersion:s.get(chat.id).version,...extra})};
}
test('finished work offers nothing to check until a file changes',async t=>{
 const f=await finished(t);
 assert.equal(f.done.handEdits,null);assert.throws(()=>f.ask(),/nothing has changed/i);
 f.write('page.txt','mine');f.write('extra.txt','new');fs.unlinkSync(path.join(f.root,'smoke.test.mjs'));
 assert.deepEqual(f.s.detail(f.id).handEdits.files.map(x=>x.path+' '+x.change),['extra.txt added','page.txt modified','smoke.test.mjs removed']);
 assert.throws(()=>f.s.accept(f.id),/review/i);
});
test('checking hand edits skips the Builder, tells both workers what changed, and Accept works again',async t=>{
 const f=await finished(t),before=f.sent.length;f.write('page.txt','mine');f.write('extra.test.mjs','// my own test');
 f.ask();const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);
 const later=f.sent.slice(before);assert.deepEqual(later.map(x=>x.phase),['tester','reviewer']);
 for(const x of later){assert.deepEqual(x.handEdits.files,['extra.test.mjs (added)','page.txt (modified)']);assert.equal(x.goal,'Change the page text.');}
 assert.deepEqual([...f.ran.at(-1).testFiles].sort(),['extra.test.mjs','smoke.test.mjs',check]);
 assert.equal(fs.readFileSync(path.join(f.root,'page.txt'),'utf8'),'mine');assert.equal(done.handEdits,null);assert.equal(done.state.handEdits,null);
 const own=f.r.db.prepare("SELECT previous_content,next_content FROM studio_revisions WHERE chat_id=? AND relative_path='page.txt' ORDER BY rowid DESC LIMIT 1").get(f.id);assert.equal(own.next_content,'mine');assert.equal(own.previous_content,'v1');
 assert.equal(f.s.accept(f.id).status,'accepted');
});
test('a real problem in a hand edit goes to the Builder like any other failing test',async t=>{
 const f=await finished(t),before=f.sent.length;f.write('page.txt','broken');
 f.setResult(o=>!o.builderSmoke&&fs.readFileSync(path.join(f.root,'page.txt'),'utf8')==='broken'?{executed:true,passed:false,exitCode:1,count:3,failed:1,summary:'1 failed',failures:['the page is broken']}:null);
 f.ask();const done=await f.settle();
 assert.equal(done.status,'awaiting_owner',done.state.alert);assert.deepEqual(f.sent.slice(before).map(x=>x.phase),['tester','builder','tester','reviewer']);
});
test('a dropped connection during the check can be retried, even when a file was removed by hand',async t=>{
 const f=await finished(t);
 f.write('page.txt','mine');fs.unlinkSync(path.join(f.root,'smoke.test.mjs'));f.failAt('tester');f.ask();let now=await f.settle();
 assert.equal(now.status,'paused');assert.equal(now.resume.available,true,now.resume.reason);
 f.failAt(null);f.s.retry(f.id,{requestId:crypto.randomUUID(),expectedVersion:now.version});now=await f.settle();
 assert.equal(now.status,'awaiting_owner',now.state.alert);
});
test('a check is refused while work is running or paused, and a double press starts one',async t=>{
 const f=await finished(t),before=f.sent.length;f.write('page.txt','mine');
 const requestId=crypto.randomUUID();f.ask({requestId});assert.throws(()=>f.ask(),/running|active/i);await f.settle();
 f.write('page.txt','mine again');f.ask({requestId});await f.settle();
 assert.equal(f.sent.length-before,2);
});
test('workers are told about returning visitors only when the app saves something on the device',async t=>{
 const plain=await finished(t);assert.ok(plain.sent.every(x=>x.returningVisitors===undefined));
 const saved=await finished(t,{files:[{path:'sw.js',content:"self.addEventListener('install',e=>e.waitUntil(caches.open('v1')));"}]});
 const tester=saved.sent.find(x=>x.phase==='tester');
 assert.deepEqual(tester.returningVisitors.files,['sw.js']);assert.match(tester.returningVisitors.check,/old/i);assert.ok(saved.sent.find(x=>x.phase==='reviewer').returningVisitors);assert.match(returningVisitors([{path:'sw.js',content:'caches.open(1)'}]).check,/older version must get the new one/);
});
test('saved copies and saved data are recognised, tests and notes are not',()=>{
 const found=files=>returningVisitors(files.map(([path,content])=>({path,content})))?.files;
 assert.deepEqual(found([['app.js',"localStorage.setItem('a',1)"],['db.js','indexedDB.open("x")'],['sw.js','caches.open("v1")']]),['app.js','db.js','sw.js']);
 assert.equal(found([['app.test.mjs',"localStorage.setItem('a',1)"],['README.md','uses localStorage'],['app.js','const cached=1;']]),undefined);
});
test('a file that cannot be read for a moment does not stop the chat from opening',async t=>{
 const f=await finished(t),root=f.s.root,seen=f.s.root(f.done.project_id);f.write('page.txt','mine');
 f.s.root=id=>Object.assign(Object.create(root.call(f.s,id)),{root:seen.root,fileHashes(){throw Object.assign(Error('busy'),{code:'EBUSY'});}});
 try{const now=f.s.detail(f.id);assert.equal(now.status,'awaiting_owner');assert.equal(now.handEdits,null);assert.throws(()=>f.ask(),/busy/);}finally{f.s.root=root;}
 assert.equal(f.s.detail(f.id).handEdits.files.length,1);
});
