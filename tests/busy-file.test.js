import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

// Windows can lock a file for a moment right after it is written, for example while it is scanned.
function fixture(t,failures){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-busy-')),r=createApp(loadConfig({DATABASE_PATH:path.join(dir,'data/db.sqlite'),WORKSPACE_DIR:path.join(dir,'workspace'),BACKUP_DIR:path.join(dir,'backups')}),{fetchImpl:async()=>{throw Error('No network');}});
 const real=fs.renameSync;let left=failures,tries=0;
 t.mock.method(fs,'renameSync',(from,to)=>{if(String(to).endsWith('.devsquad-init.json')){tries++;if(left-->0)throw Object.assign(Error('EPERM: operation not permitted, rename'),{code:'EPERM'});}return real(from,to);});
 t.after(()=>{t.mock.restoreAll();r.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 return {studio:r.team.studio,tries:()=>tries};
}
test('a file that is locked for a moment does not stop a project from being created',t=>{
 const f=fixture(t,3),project=f.studio.project({name:'Tip Calculator'});
 assert.equal(f.studio.list().projects[0].id,project.id);assert.ok(f.tries()>3);
});
test('a file that stays locked is still reported',t=>{
 const f=fixture(t,Infinity);
 assert.throws(()=>f.studio.project({name:'Tip Calculator'}),/EPERM/);assert.equal(f.studio.list().projects.length,0);
});
