// SIMULATED workers. The sign-out sheet, folders, database and command are real.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {readSignOut,signOut,signIn} from '../src/services/sign-out.js';
import {faultLab} from './helpers/fault-lab.js';

const script=fileURLToPath(new URL('../scripts/sign-out.js',import.meta.url));
const folder=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sign-out-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
const cli=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',windowsHide:true});

test('one tool holds a folder until it signs back in with its own ticket',t=>{
 const root=folder(t),first=signOut(root,{who:'Codex',task:'Break-it test'});
 assert.equal(first.ok,true);
 const second=signOut(root,{who:'Codex',task:'The same job by accident'});
 assert.equal(second.ok,false);
 assert.equal(second.claim.task,'Break-it test');
 assert.throws(()=>signIn(root,'wrong-ticket'),/ticket/);
 assert.ok(readSignOut(root));
 assert.equal(signIn(root,first.claim.id),true);
 assert.equal(readSignOut(root),null);
 assert.deepEqual(fs.readdirSync(root),[]);
});

test('the sheet never shows up as a change in Git',t=>{
 const root=folder(t);
 if(spawnSync('git',['init',root],{windowsHide:true}).status!==0)return t.skip('Git is not available');
 signOut(root,{who:'Claude',task:'Fixes'});
 assert.equal(spawnSync('git',['-C',root,'status','--porcelain'],{encoding:'utf8',windowsHide:true}).stdout,'');
});

test('a damaged sheet still counts as taken',t=>{
 const root=folder(t);signOut(root,{who:'Claude',task:'Fixes'});
 fs.writeFileSync(path.join(root,'.devsquad-sign-out','claim.json'),'{broken');
 assert.equal(signOut(root,{who:'Codex',task:'Other'}).ok,false);
 assert.match(readSignOut(root).who,/unknown/i);
});

test('two tools asking at the same moment: exactly one gets the folder',async t=>{
 const root=folder(t);
 const ask=who=>new Promise(resolve=>{const child=spawn(process.execPath,[script,'take','--folder',root,'--who',who,'--task','Race'],{windowsHide:true});child.once('close',resolve);});
 const codes=await Promise.all(['Codex','Claude','DeepSeek','Other'].map(ask));
 assert.deepEqual(codes.sort(),[0,1,1,1]);
});

test('the command says who has the folder and refuses a second tool',t=>{
 const root=folder(t),took=cli('take','--folder',root,'--who','Codex','--task','Break-it test');
 assert.equal(took.status,0,took.stderr);
 const ticket=/--id (\S+)/.exec(took.stdout)[1];
 const refused=cli('take','--folder',root,'--who','Claude','--task','Fixes');
 assert.equal(refused.status,1);
 assert.match(refused.stdout,/Codex/);
 assert.equal(cli('check','--folder',root).status,1);
 assert.equal(cli('done','--folder',root,'--id',ticket).status,0);
 assert.equal(cli('check','--folder',root).status,0);
 assert.equal(cli('take','--who','Codex').status,2);
});

test('Dev Squad will not start in a folder another tool has, and names it',async()=>{
 const lab=await faultLab();
 try{
  const s=lab.studio(),project=s.project({name:'SIMULATED taken'}),id=s.create(project.id,'',true).id,root=s.root(project.id).root;
  const held=signOut(root,{who:'Codex',task:'Break-it test'});
  const send=()=>{const p=s.runScope.sendProposal(id),requestId=randomUUID();return s.start(project.id,{chatId:id,requestId,expectedVersion:p.version,proposalHash:p.hash,repairCouncil:true,message:{text:'Build a complete new full-stack shop web app with a database, staff sign-in, a server API, order pages and search reports. Use plain Node, no packages.',submissionId:requestId}});};
  assert.throws(send,/Codex.*Break-it test/);
  assert.equal(lab.sent.length,0);
  assert.equal(s.lock(id),null);
  assert.equal(s.get(id).status,'ready');
  assert.equal(readSignOut(root).id,held.claim.id);
  const shown=s.list().projects.find(p=>p.id===project.id).signedOut;
  assert.equal(shown.who,'Codex');
  // The owner can clear it, but only the entry that was on the screen.
  assert.throws(()=>s.clearSignOut(project.id,{approvedBy:'owner',confirm:true,id:'older'}),/changed/);
  assert.throws(()=>s.clearSignOut(project.id,{approvedBy:'worker',confirm:true,id:held.claim.id}),/owner/i);
  s.clearSignOut(project.id,{approvedBy:'owner',confirm:true,id:held.claim.id});
  send();for(let i=0;i<800&&(s.active.has(id)||s.get(id).status==='running');i++)await new Promise(r=>setTimeout(r,25));
  assert.equal(s.get(id).status,'awaiting_owner');
 }finally{await lab.close();}
});

test('Dev Squad signs its folder out while it works and back in when it finishes',async()=>{
 const lab=await faultLab(),s=lab.studio(),during=[];
 const call=s.workers.call;
 s.workers.call=async(...args)=>{const root=s.root(s.get(lab.chatId()).project_id).root;during.push(readSignOut(root)?.who,signOut(root,{who:'Claude',task:'Barging in'}).ok);return call(...args);};
 try{
  const r=await lab.run();
  assert.equal(r.status,'awaiting_owner');
  assert.ok(during.length>=12);
  assert.deepEqual([...new Set(during)],['Dev Squad',false]);
  const root=s.root(s.get(lab.chatId()).project_id).root;
  assert.equal(readSignOut(root),null);
  assert.equal(s.list().projects.every(p=>!p.signedOut),true);
 }finally{await lab.close();}
});

test('a leftover Dev Squad entry with no running work does not block Dev Squad',async()=>{
 const lab=await faultLab();
 try{
  const s=lab.studio(),project=s.project({name:'SIMULATED leftover'}),id=s.create(project.id,'',true).id,root=s.root(project.id).root;
  s.claimWorkspace(id,root);
  s.db.prepare('DELETE FROM studio_locks WHERE chat_id=?').run(id); // as after a rolled-back start
  assert.ok(readSignOut(root));
  s.recoverStaleWrites();
  assert.equal(readSignOut(root),null);
  s.claimWorkspace(id,root);
  s.db.prepare('DELETE FROM studio_locks WHERE chat_id=?').run(id);
  const other=s.create(project.id,'',true).id;
  s.claimWorkspace(other,root);
  assert.equal(readSignOut(root).id,other);
  s.dropWorkspaceClaim(other);
  assert.equal(readSignOut(root),null);
 }finally{await lab.close();}
});
