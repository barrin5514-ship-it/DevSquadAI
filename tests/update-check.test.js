import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {UpdateCheck} from '../src/services/update-check.js';
import {signOut} from '../src/services/sign-out.js';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

const repo=fileURLToPath(new URL('../',import.meta.url));
function folder(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-update-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:200}));
 fs.mkdirSync(path.join(root,'src','dashboard'),{recursive:true});fs.writeFileSync(path.join(root,'src','a.js'),'one');fs.writeFileSync(path.join(root,'src','dashboard','page.js'),'one');
 return root;
}
const write=(root,name,text)=>fs.writeFileSync(path.join(root,'src',name),text);

test('changed, added and removed code all count as an update, and undoing the change does not',t=>{
 const root=folder(t),u=new UpdateCheck({root});
 assert.equal(u.status().older,false);
 write(root,'a.js','two');assert.equal(u.status().older,true);
 write(root,'a.js','one');assert.equal(u.status().older,false);
 write(root,'b.js','new');assert.equal(u.status().older,true);
 fs.rmSync(path.join(root,'src','b.js'));assert.equal(u.status().older,false);
 fs.rmSync(path.join(root,'src','a.js'));assert.equal(u.status().older,true);
});
test('page files never need a restart',t=>{
 const root=folder(t),u=new UpdateCheck({root});
 write(root,'dashboard/page.js','two');assert.equal(u.status().older,false);
});
test('half-finished work is reported as being changed and cannot be loaded',async t=>{
 const root=folder(t),u=new UpdateCheck({root,restart(){},check:async()=>true});
 write(root,'a.js','two');signOut(root,{who:'Codex',task:'an update'});
 assert.equal(u.status().changing,true);
 await assert.rejects(u.begin(),e=>e.status===409&&/still working on the update/.test(e.message));
});
test('a running build or reply is never cut off, even one that starts during the check',async t=>{
 const root=folder(t);let busy=true;
 const u=new UpdateCheck({root,restart(){},busy:()=>busy,check:async()=>{busy=true;return true;}});
 await assert.rejects(u.begin(),/busy with a build/);
 busy=false;await assert.rejects(u.begin(),/busy with a build/);
 busy=false;u.check=async()=>true;assert.equal((await u.begin()).restarting,true);
 await assert.rejects(u.begin(),/already restarting/);
});
test('code that does not load leaves the working version running, and a fixed one can be tried again',async t=>{
 const root=folder(t);let good=false;const u=new UpdateCheck({root,restart(){},check:async()=>good});
 await assert.rejects(u.begin(),/does not start properly/);
 good=true;assert.equal((await u.begin()).restarting,true);
});
test('restart needs this page\'s own token, and a restart-aware start',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-update-app-'));
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'db.sqlite'),WORKSPACE_DIR:path.join(dir,'workspace'),BACKUP_DIR:path.join(dir,'backups')}));
 const server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));runtime.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port,post=headers=>fetch(base+'/api/console/update/restart',{method:'POST',headers:{'content-type':'application/json',...headers},body:'{}'});
 const now=(await(await fetch(base+'/api/console/update')).json()).data;
 assert.equal(now.older,false);assert.equal(now.canRestart,false);
 assert.equal((await post({})).status,403);
 const token=(await(await fetch(base+'/api/console/session')).json()).data.token,response=await post({'x-dashboard-token':token});
 assert.equal(response.status,409);assert.match((await response.json()).error.message,/open it again from your desktop/);
 const page=await(await fetch(base+'/team')).text();
 assert.match(page,/id="update-restart"/);assert.match(page,/src="\/team-update\.js"/);assert.equal((await fetch(base+'/team-update.js')).status,200);
});
test('a real Dev Squad notices new code, restarts into it, and refuses code that is broken',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-update-real-'));
 fs.cpSync(path.join(repo,'src'),path.join(root,'src'),{recursive:true});fs.mkdirSync(path.join(root,'scripts'));
 fs.copyFileSync(path.join(repo,'scripts','start.js'),path.join(root,'scripts','start.js'));fs.copyFileSync(path.join(repo,'package.json'),path.join(root,'package.json'));
 fs.symlinkSync(path.join(repo,'node_modules'),path.join(root,'node_modules'),'junction');
 const probe=net.createServer().listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));
 const child=spawn(process.execPath,['scripts/start.js'],{cwd:root,stdio:'ignore',env:{...process.env,HOST:'127.0.0.1',PORT:String(port),DATABASE_PATH:path.join(root,'data','db.sqlite'),WORKSPACE_DIR:path.join(root,'workspaces'),BACKUP_DIR:path.join(root,'backups')}}),exited=once(child,'exit');
 t.after(async()=>{child.kill();await exited;fs.rmSync(path.join(root,'node_modules'),{force:true,recursive:false});fs.rmSync(root,{recursive:true,force:true,maxRetries:20,retryDelay:250});});
 const base='http://127.0.0.1:'+port,look=async()=>(await(await fetch(base+'/api/console/update')).json()).data;
 const until=async good=>{for(let i=0;i<150;i++){try{const now=await look();if(good(now))return now;}catch{/* starting */}await new Promise(r=>setTimeout(r,200));}throw Error('Dev Squad did not answer in time');};
 const restart=async()=>{const token=(await(await fetch(base+'/api/console/session')).json()).data.token;return fetch(base+'/api/console/update/restart',{method:'POST',headers:{'content-type':'application/json','x-dashboard-token':token},body:'{}'});};
 const first=await until(()=>true);assert.equal(first.older,false);assert.equal(first.canRestart,true);
 const file=path.join(root,'src','services','update-check.js'),original=fs.readFileSync(file,'utf8');
 fs.writeFileSync(file,original+'\n// newer\n');assert.equal((await look()).older,true);
 assert.equal((await restart()).status,202);
 const second=await until(now=>now.runId!==first.runId);assert.equal(second.older,false);assert.equal(second.canRestart,true);
 fs.writeFileSync(file,'this is not code (');
 const refused=await restart();assert.equal(refused.status,409);assert.match((await refused.json()).error.message,/does not start properly/);
 assert.equal((await look()).runId,second.runId);
});
