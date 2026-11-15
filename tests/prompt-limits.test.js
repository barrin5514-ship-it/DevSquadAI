import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

test('large multiline owner prompts are stored exactly and reject only the documented upper bound',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'prompt-limit-')),runtime=createApp(loadConfig({DATABASE_PATH:path.join(root,'data/main.sqlite'),WORKSPACE_DIR:path.join(root,'projects'),BACKUP_DIR:path.join(root,'backup')}),{studioOptions:{schedule:()=>{}}}),studio=runtime.team.studio,project=studio.project({name:'Prompt fixture'}),chat=studio.create(project.id,'Build the fixture.');
 const long='# Assignment\n\n'+Array.from({length:800},(_,i)=>'Line '+i+': keep `code`, Unicode ✅ and instructions intact.').join('\n');
 assert.ok(long.length>40000&&long.length<100000);
 const saved=studio.message(chat.id,{text:long,attachments:[],references:[],submissionId:crypto.randomUUID()}),detail=studio.detail(saved.id);
 const event=detail.events.find(e=>e.kind==='message'&&e.content.text===long);
 assert.ok(event);assert.equal(event.content.text,long);assert.ok(detail.state.goal.includes(long));
 assert.throws(()=>studio.message(chat.id,{text:'x'.repeat(100001),attachments:[],references:[],submissionId:crypto.randomUUID()}),/100,000|at most/i);const oversized=studio.create(project.id,'x'.repeat(30000)),proposal=studio.runScope.sendProposal(oversized.id);assert.ok(proposal.issues.some(issue=>/24,000-byte team input budget|full text remains saved/i.test(issue)));
 await studio.close();runtime.team.messenger.close();runtime.team.preview.close();runtime.team.fileActions.close();runtime.db.close();fs.rmSync(root,{recursive:true,force:true});
});
