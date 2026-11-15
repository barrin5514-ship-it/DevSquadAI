import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';
import {hashText} from '../src/services/project-files.js';

test('owner rollback restores only a verified saved revision and refuses unrelated edits',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-rollback-')),runtime=createApp(loadConfig({DATABASE_PATH:path.join(root,'data/main.sqlite'),WORKSPACE_DIR:path.join(root,'projects'),BACKUP_DIR:path.join(root,'backup')}),{studioOptions:{schedule:()=>{}}}),studio=runtime.team.studio,project=studio.project({name:'Rollback fixture'}),chat=studio.create(project.id,'Rollback fixture'),repo=studio.root(project.id),file=repo.resolve('app.mjs');
 fs.writeFileSync(file,'next');const next=hashText('next'),previous=hashText('previous');
 runtime.db.prepare("INSERT INTO studio_revisions VALUES (?,?,?,?,?,?,?,?)").run('rev-1',chat.id,'app.mjs','previous','next',previous,next,new Date().toISOString());
 runtime.db.prepare("UPDATE studio_chats SET status='paused' WHERE id=?").run(chat.id);
 const restored=studio.rollback(chat.id,{revisionId:'rev-1',confirm:true});
 assert.equal(restored.restored,true);assert.equal(fs.readFileSync(file,'utf8'),'previous');assert.equal(studio.detail(chat.id).state.lastRollback.revisionId,'rev-1');
 fs.writeFileSync(file,'owner changed this after the revision');
 assert.throws(()=>studio.rollback(chat.id,{revisionId:'rev-1',confirm:true}),/unrelated owner work|changed after/i);
 assert.equal(fs.readFileSync(file,'utf8'),'owner changed this after the revision');
 await studio.close();runtime.team.messenger.close();runtime.team.preview.close();runtime.team.fileActions.close();runtime.db.close();fs.rmSync(root,{recursive:true,force:true});
});
