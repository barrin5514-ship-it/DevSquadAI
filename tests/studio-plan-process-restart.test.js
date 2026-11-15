import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

test('a plan and its next incomplete item survive a real Node process restart',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'plan-process-')),db=path.join(root,'data/main.sqlite'),workspace=path.join(root,'projects'),backup=path.join(root,'backup'),runtime=createApp(loadConfig({DATABASE_PATH:db,WORKSPACE_DIR:workspace,BACKUP_DIR:backup}),{studioOptions:{schedule:()=>{}}}),studio=runtime.team.studio,project=studio.project({name:'Process restart fixture'}),chat=studio.create(project.id,'Build a multi-batch app.');
 const plan={version:1,createdAt:new Date().toISOString(),items:[{id:'item-1',title:'First batch',acceptance:'First',status:'complete',checkpointHash:'a'.repeat(64),executionId:'e1'},{id:'item-2',title:'Second batch',acceptance:'Second',status:'pending',checkpointHash:null,executionId:null}],current:1,complete:false,planHash:'b'.repeat(64)};
 const state={...studio.get(chat.id).state,plan};runtime.db.prepare("UPDATE studio_chats SET status='paused',state=? WHERE id=?").run(JSON.stringify(state),chat.id);runtime.db.prepare('DELETE FROM team_runtime_lease').run();runtime.db.close();
 const reader=path.join(root,'reader.mjs'),out=path.join(root,'out.json');
 fs.writeFileSync(reader,`import {createApp} from ${JSON.stringify(pathToFileURL(path.resolve('src/app.js')).href)};import {loadConfig} from ${JSON.stringify(pathToFileURL(path.resolve('src/config/index.js')).href)};const r=createApp(loadConfig({DATABASE_PATH:process.env.DATABASE_PATH,WORKSPACE_DIR:process.env.WORKSPACE_DIR,BACKUP_DIR:process.env.BACKUP_DIR}),{studioOptions:{schedule:()=>{}}});const d=r.team.studio.detail(process.env.CHAT_ID);console.log(JSON.stringify({status:d.status,current:d.state.plan.current,total:d.state.plan.items.length,complete:d.state.plan.complete,resumePhase:d.resume.phase}));r.db.close();`);
 const child=spawnSync(process.execPath,[reader],{env:{...process.env,DATABASE_PATH:db,WORKSPACE_DIR:workspace,BACKUP_DIR:backup,CHAT_ID:chat.id},encoding:'utf8',timeout:30000});
 assert.equal(child.status,0,child.stderr);const value=JSON.parse(child.stdout.trim().split(/\r?\n/).at(-1));
 assert.deepEqual(value,{status:'paused',current:1,total:2,complete:false,resumePhase:'builder'});
 fs.rmSync(root,{recursive:true,force:true});
});
