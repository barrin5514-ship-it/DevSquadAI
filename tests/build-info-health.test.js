import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

test('the loaded application health identifies the adaptive-stream and plan-batch build',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'build-health-')),runtime=createApp(loadConfig({DATABASE_PATH:path.join(root,'data/main.sqlite'),WORKSPACE_DIR:path.join(root,'projects'),BACKUP_DIR:path.join(root,'backup')}),{studioOptions:{schedule:()=>{}}}),server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{runtime.team.studio.close();server.closeAllConnections();server.close();runtime.db.close();fs.rmSync(root,{recursive:true,force:true});});
 const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/health'),body=await response.json();
 assert.equal(response.status,200);assert.equal(body.data.status,'ok');assert.match(body.data.build.fingerprint,/^[a-f0-9]{64}$/);assert.equal(body.data.build.features.adaptiveDeepSeekStreaming,true);assert.equal(body.data.build.features.durablePlanBatches,true);
});
