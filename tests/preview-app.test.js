import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {once} from 'node:events';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';

const SERVER=`const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
let secret='none';try{secret=fs.readFileSync(process.env.TEST_OUTSIDE||path.join(__dirname,'..','..','..','outside.txt'),'utf8');}catch(e){secret=e.code;}
let child='ran';try{require('node:child_process').execFileSync(process.execPath,['-v']);}catch(e){child=e.code;}
fs.mkdirSync('data',{recursive:true});let saved=0;
http.createServer((q,s)=>{if(q.method==='POST'){saved++;fs.writeFileSync('data/saved.txt',String(saved));}
 if(q.url==='/state'){s.setHeader('content-type','application/json');return s.end(JSON.stringify({saved,secret,child,env:Object.keys(process.env)}));}
 s.setHeader('content-type','text/html');s.end('<title>Shop</title>');}).listen(3000);`;
async function fixture(t,files){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'preview-app-')),runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'db.sqlite'),WORKSPACE_DIR:path.join(dir,'projects'),BACKUP_DIR:path.join(dir,'backups')}),{studioOptions:{schedule(){}}});
 const server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(done=>server.close(done));await runtime.team.studio.close();runtime.team.messenger.close();runtime.db.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100});});
 const hub='http://127.0.0.1:'+server.address().port,studio=runtime.team.studio,project=studio.project({name:'App fixture'}),root=studio.root(project.id).root;
 fs.writeFileSync(path.join(dir,'outside.txt'),'PRIVATE');
 for(const [name,text] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true});fs.writeFileSync(path.join(root,name),text);}
 const token=(await(await fetch(hub+'/api/console/session')).json()).data.token,route=hub+'/api/console/studio/projects/'+project.id+'/preview';
 const open=async(body={static:true})=>{const r=await fetch(route,{method:'POST',headers:{'content-type':'application/json','x-dashboard-token':token},body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
 return {runtime,root,hub,open,route};
}
const shop={'package.json':JSON.stringify({scripts:{start:'node src/server.js'}}),'src/server.js':SERVER,'public/index.html':'<p>a</p>','public/owner.html':'<p>b</p>'};
const gone=async url=>{for(let i=0;i<50;i++){try{await fetch(url);}catch{return true;}await new Promise(done=>setTimeout(done,100));}return false;};

test('See my page starts an app that has its own server, even with two pages and a fixed port',async t=>{
 const f=await fixture(t,shop),v=await f.open();
 assert.equal(v.status,200,JSON.stringify(v));assert.equal(v.data.state,'server_running');
 const frame=await(await fetch(f.hub+v.data.frame)).text();assert.match(frame,/<iframe/);
 const direct=await fetch(f.hub+v.data.external);assert.match(await direct.text(),/Shop/);
 // Trying the app leaves the project itself untouched.
 await fetch(v.data.url,{method:'POST'});assert.equal(fs.existsSync(path.join(f.root,'data')),false);
});
test('the running app cannot read other files, start programs, or see Dev Squad settings',async t=>{
 process.env.FAKE_TEST_KEY='fixture-only';t.after(()=>{delete process.env.FAKE_TEST_KEY;});
 const f=await fixture(t,{...shop,'src/server.js':SERVER.replace("process.env.TEST_OUTSIDE||path.join(__dirname,'..','..','..','outside.txt')",JSON.stringify(path.join(os.homedir(),'.gitconfig')))}),v=await f.open();
 const state=await(await fetch(v.data.url+'/state')).json();
 assert.equal(state.secret,'ERR_ACCESS_DENIED');assert.equal(state.child,'ERR_ACCESS_DENIED');assert.ok(!state.env.includes('FAKE_TEST_KEY'));
});
test('clicking again keeps the running app and its entries; changed files start a new one; revoking stops it',async t=>{
 const f=await fixture(t,shop),first=await f.open();await fetch(first.data.url,{method:'POST'});
 const again=await f.open();assert.equal(again.data.url,first.data.url);assert.equal((await(await fetch(again.data.url+'/state')).json()).saved,1);
 fs.appendFileSync(path.join(f.root,'src/server.js'),'\n// changed\n');
 const fresh=await f.open();assert.notEqual(fresh.data.url,first.data.url);assert.equal(await gone(first.data.url),true);
 await f.open({revoke:true});assert.equal(await gone(fresh.data.url),true);
});
test('an app that crashes while starting says why, and a second try works after a fix',async t=>{
 const f=await fixture(t,{...shop,'src/server.js':"throw new Error('the shop is missing its price list');"}),v=await f.open();
 assert.equal(v.status,422);assert.match(v.error.message,/stopped while starting.*missing its price list/);
 fs.writeFileSync(path.join(f.root,'src/server.js'),SERVER);assert.equal((await f.open()).status,200);
});
test('an app can use packages the project already has, and picking a page file still shows that file',async t=>{
 const f=await fixture(t,{...shop,'node_modules/price/package.json':'{"name":"price","main":"i.js"}','node_modules/price/i.js':"module.exports='Shop from package';",'src/server.js':"const text=require('price');require('node:http').createServer((q,s)=>s.end(text)).listen(process.env.PORT);"});
 const v=await f.open();assert.equal(v.status,200,JSON.stringify(v));assert.equal(await(await fetch(v.data.url)).text(),'Shop from package');
 assert.equal((await f.open({static:true,entry:'public/owner.html'})).data.entry,'public/owner.html');assert.equal(await gone(v.data.url),true);
});
test('the preview lists the app\'s own pages and opens only those',async t=>{
 const f=await fixture(t,{...shop,'public/index.html':'<title>Home &amp; shop</title>','public/owner.html':'<title>Owner</title>','node_modules/x/page.html':'<title>Not ours</title>'}),v=(await f.open()).data;
 assert.deepEqual(v.pages,[{path:'/',title:'Home & shop'},{path:'/owner.html',title:'Owner'}]);assert.equal(v.app,true);
 const frame=await(await fetch(f.hub+v.frame+'&page='+encodeURIComponent('/owner.html'))).text();assert.match(frame,/<iframe[^>]+src="[^"]+\/owner\.html"/);
 for(const page of ['/other.html','//evil.example/','https://evil.example/','/"><script>'])for(const link of [v.frame,v.external]){const r=await fetch(f.hub+link+'&page='+encodeURIComponent(page),{redirect:'manual'});assert.equal(r.status,403,page);}
 const direct=await fetch(f.hub+v.external+'&page='+encodeURIComponent('/owner.html'),{redirect:'manual'});assert.ok(direct.headers.get('location').endsWith('/owner.html'));
});

// A careful app: it refuses to be framed, and refuses visitors sent by another site.
const STRICT=`const http=require('node:http');let saved=0;
http.createServer((q,s)=>{const own='http://'+q.headers.host,site=q.headers['sec-fetch-site'];
 s.setHeader('X-Frame-Options','DENY');s.setHeader('Referrer-Policy','no-referrer');s.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; form-action 'self'");
 if(q.headers.origin&&q.headers.origin!==own||site&&!['same-origin','none'].includes(site)){s.statusCode=403;return s.end('Please open this site directly on this computer.');}
 if(q.method==='POST'){saved++;return s.end('saved '+saved);}
 if(!['/','/owner'].includes(q.url)){s.statusCode=404;return s.end();}
 s.setHeader('content-type','text/html');s.end('<title>Strict</title>');}).listen(process.env.PORT,'127.0.0.1');`;
const strict={'package.json':JSON.stringify({scripts:{start:'node server.js'}}),'server.js':STRICT,'index.html':'<title>Book</title>','owner.html':'<title>Owner</title>'};
// Node does not resolve *.localhost, so the browser's request is made by hand.
const visit=(url,{method='GET',headers={}}={})=>new Promise((ok,no)=>{const u=new URL(url),q=http.request({host:'127.0.0.1',port:u.port,path:u.pathname+u.search,method,headers:{host:u.host,...headers}},r=>{let text='';r.on('data',d=>{text+=d;});r.on('end',()=>ok({status:r.statusCode,headers:r.headers,text}));});q.on('error',no);q.end();});
test('an app that refuses to be framed is still shown in its own project preview, and can be used there',async t=>{
 const f=await fixture(t,strict),v=(await f.open()).data;assert.equal(v.state,'server_running',v.message);
 const origin=new URL(/<iframe[^>]+src="([^"]+)"/.exec(await(await fetch(f.hub+v.frame)).text())[1]).origin;
 const page=await visit(origin+'/',{headers:{referer:f.hub+'/','sec-fetch-site':'cross-site','sec-fetch-dest':'iframe'}});
 assert.equal(page.status,200);assert.match(page.text,/Strict/);assert.equal(page.headers['x-frame-options'],undefined);
 const policy=page.headers['content-security-policy'];assert.doesNotMatch(policy,/frame-ancestors 'none'/);assert.match(policy,new RegExp('frame-ancestors '+f.hub));assert.match(policy,/default-src 'self'; form-action 'self'/);
 assert.equal((await(await fetch(f.route)).json()).data.state,'ready');
 const saved=await visit(origin+'/',{method:'POST',headers:{origin,'sec-fetch-site':'same-origin'}});assert.equal(saved.text,'saved 1');
 for(const headers of [{},{referer:'https://evil.example/','sec-fetch-site':'cross-site'},{origin:'https://evil.example','sec-fetch-site':'cross-site'}])assert.equal((await visit(origin+'/',{method:'POST',headers})).status,403);
});
test('the new-tab arrow opens an app that refuses visitors sent by another site',async t=>{
 const f=await fixture(t,strict),v=(await f.open()).data,to=(await fetch(f.hub+v.external,{redirect:'manual'})).headers.get('location');
 const tab={'sec-fetch-dest':'document','sec-fetch-mode':'navigate'};
 const page=await visit(to,{headers:{...tab,referer:f.hub+'/','sec-fetch-site':'cross-site'}});assert.equal(page.status,200,page.text);assert.match(page.text,/Strict/);
 assert.equal((await visit(to,{headers:{...tab,'sec-fetch-site':'none'}})).status,200,'the address can be opened again by hand');
});
test('Connect with the address of the app already running keeps it running',async t=>{
 const f=await fixture(t,strict),v=(await f.open()).data;await fetch(v.url,{method:'POST'});
 for(const url of [v.url,v.url+'/']){const again=await f.open({url});assert.equal(again.status,200,JSON.stringify(again));assert.equal(again.data.state,'server_running',again.data.message);assert.equal(again.data.app,true);}
 assert.equal(await(await fetch(v.url,{method:'POST'})).text(),'saved 2');
});
test('pages the app serves without .html are offered too',async t=>{
 const f=await fixture(t,strict);assert.deepEqual((await f.open()).data.pages,[{path:'/',title:'Book'},{path:'/owner',title:'Owner'}]);
});
