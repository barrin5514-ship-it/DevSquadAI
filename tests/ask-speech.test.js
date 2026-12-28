import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

// SIMULATION: a stand-in program returns fixed words. No real speech is recognized here.
const program=fileURLToPath(new URL('./fixtures/fake-speech.mjs',import.meta.url));
function wav({seconds=1,loud=3000,rate=16000}={}){
 const n=Math.round(rate*seconds),b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);
 for(let i=0;i<n;i++)b.writeInt16LE(Math.round(Math.sin(i/10)*loud),44+i*2);return b;
}
async function fixture(t,{mode='',installed=true,options={}}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-speech-')),folder=path.join(dir,'speech'),outside=[];
 if(installed)for(const file of ['whisper/Release/whisper-cli.exe','ggml-small.en-q5_1.bin']){fs.mkdirSync(path.dirname(path.join(folder,file)),{recursive:true});fs.writeFileSync(path.join(folder,file),'');}
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'data','db.sqlite'),WORKSPACE_DIR:path.join(dir,'workspace'),BACKUP_DIR:path.join(dir,'backups'),...(installed===null?{}:{SPEECH_ENGINE_FOLDER:folder})}),{fetchImpl:async url=>{outside.push(url);throw TypeError('blocked');},speechOptions:{command:[process.execPath,program],env:{FAKE_SPEECH_MODE:mode},...options}});
 const server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.db.close();/* Let a stopped program finish leaving the folder first. */for(let i=0;;i++){await new Promise(resolve=>setTimeout(resolve,100));try{fs.rmSync(dir,{recursive:true,force:true});break;}catch(error){if(i>30)throw error;}}});
 const base='http://127.0.0.1:'+server.address().port,token=(await(await fetch(base+'/api/console/session')).json()).data.token;
 const say=async(body=wav(),extra={})=>{const response=await fetch(base+'/api/ask/speech',{method:'POST',headers:{'content-type':'audio/wav','x-dashboard-token':token},body,...extra}),result=await response.json();return {status:response.status,text:result.data?.text,error:result.error?.message};};
 return {dir,base,outside,say,ready:async()=>(await(await fetch(base+'/api/ask/speech',{headers:{'x-dashboard-token':token}})).json()).data.ready};
}
const files=dir=>fs.readdirSync(dir,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()).map(f=>path.join(f.parentPath,f.name)).sort();

test('a recording becomes clean text, and nothing is saved or sent out',async t=>{
 const f=await fixture(t),before=files(f.dir);assert.equal(await f.ready(),true);
 const r=await f.say();assert.equal(r.status,200);assert.equal(r.text,'How do I change a flat tire?');
 assert.deepEqual(files(f.dir),before);assert.deepEqual(f.outside,[]);
});
test('the speech program gets the sound directly and no secrets',async t=>{
 process.env.FAKE_SECRET_KEY='do-not-share';t.after(()=>{delete process.env.FAKE_SECRET_KEY;});
 const f=await fixture(t,{mode:'report'}),sound=wav(),{text}=await f.say(sound);
 assert.match(text,new RegExp('"bytes":'+sound.length+','));assert.match(text,/"-f","-"/);assert.doesNotMatch(text,/FAKE_SECRET_KEY/);
});
test('silence and made-up phrases are reported as nothing heard',async t=>{
 const quiet=await(await fixture(t)).say(wav({loud:40}));assert.equal(quiet.status,422);assert.match(quiet.error,/no speech/i);
 for(const mode of ['invented','noise']){const r=await(await fixture(t,{mode})).say();assert.equal(r.status,422,mode);assert.match(r.error,/no speech/i);}
});
test('things that are not a recording are refused',async t=>{
 const f=await fixture(t);
 for(const body of [Buffer.from('hello'),Buffer.alloc(5000),wav({rate:44100})])assert.equal((await f.say(body)).status,400);
 assert.equal((await f.say(wav({seconds:200}))).status,413);
 assert.equal((await fetch(f.base+'/api/ask/speech',{method:'POST',headers:{'content-type':'audio/wav'},body:wav()})).status,403);
});
test('without the speech program the button stays hidden and a request is explained',async t=>{
 for(const installed of [null,false]){const f=await fixture(t,{installed});assert.equal(await f.ready(),false);const r=await f.say();assert.equal(r.status,409);assert.match(r.error,/not set up/i);}
});
test('a crash or a hang is explained and the next recording is accepted',async t=>{
 const crash=await fixture(t,{mode:'crash'});for(let i=0;i<2;i++){const r=await crash.say();assert.equal(r.status,502);assert.match(r.error,/try again/i);}
 const hang=await fixture(t,{mode:'hang',options:{limitMs:200}});assert.equal((await hang.say()).status,502);assert.equal((await hang.say()).status,502);
});
test('a second recording waits, and leaving the page frees the program',async t=>{
 const f=await fixture(t,{mode:'hang'}),leave=new AbortController(),first=f.say(wav(),{signal:leave.signal}).catch(()=>'left');
 await new Promise(resolve=>setTimeout(resolve,300));assert.equal((await f.say()).status,409);
 leave.abort();assert.equal(await first,'left');await new Promise(resolve=>setTimeout(resolve,300));
 const again=new AbortController(),next=f.say(wav(),{signal:again.signal}).catch(()=>'left'),early=await Promise.race([next,new Promise(resolve=>setTimeout(resolve,400,'working'))]);again.abort();assert.equal(early,'working');await next;
});
test('Ask and Build both load the microphone button',async t=>{
 const f=await fixture(t);
 for(const page of ['/ask','/team'])assert.match(await(await fetch(f.base+page)).text(),/<script src="\/microphone\.js" defer>/);
 const code=await(await fetch(f.base+'/microphone.js')).text();assert.match(code,/devSquadMic/);assert.doesNotMatch(code,/https?:\/\//);
});
