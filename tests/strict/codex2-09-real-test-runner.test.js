import test from 'node:test'
import a from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {isolatedTestLaunch,ownerTestCopyMatches,installedDependencyHash} from '../../src/services/studio-npm-runner.js'
import {testPlan} from '../../src/services/studio-test-plan.js'
import {ProjectFiles} from '../../src/services/project-files.js'
import {tapTests} from '../../src/services/studio-workers.js'
import {startEntry,startCheckArgs,startCheckResult} from '../../src/services/studio-start-check.js'

// Trusted miniature projects only. Runs the real inner launcher without requiring outer MXC.
function project(t,body,app='export const price=7',extra={}){
 const root=fs.mkdtempSync(fileURLToPath(new URL('./runner B-',import.meta.url)))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:5}))
 const files={'package.json':JSON.stringify({scripts:{start:'node Shop.mjs'}}),'Shop.mjs':app,
 'Cart.test.mjs':"import test from 'node:test'\r\nimport assert from 'node:assert/strict'\r\n"+body,...extra}
 for(const [name,text] of Object.entries(files)){
  fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true})
  fs.writeFileSync(path.join(root,name),text)
 }
 function run(start=false){
  const args=start?startCheckArgs(startEntry(root)):testPlan(new ProjectFiles(root)).command
  const launch=isolatedTestLaunch(root,args)
  const [exe,...argv]=launch.command
  const r=spawnSync(exe,argv,{cwd:root,encoding:'utf8',windowsHide:true,timeout:27000})
  if(r.error)throw r.error
  const result=launch.result({exit:r.status,stdout:r.stdout,stderr:r.stderr})
  launch.clearScratch()
  a.ok(result.observed,result.stderr.slice(-300))
  return start?startCheckResult(result):{...result,checks:tapTests(result.stdout)}
 }
 return {root,run,matches:()=>ownerTestCopyMatches(root,Object.keys(files))}
}
// Promise: studio-test-plan bounds an indefinitely pending check and reports the cause.
test('E081 stuck promise with a live timer times out and a corrected file runs cleanly',t=>{
 const p=project(t,"test('checkout',()=>new Promise(()=>setInterval(()=>{},500)))")
 const r=p.run()
 a.notEqual(r.exit,0);a.match(r.stdout,/timeout|timed out/i)
 a.equal(r.checks[0].passed,false)
 fs.writeFileSync(path.join(p.root,'Cart.test.mjs'),"import test from 'node:test';test('checkout',()=>{})")
 a.equal(p.run().exit,0);a.ok(p.matches())
})
// Safety: a forgotten listener could consume the entire build deadline after checks finish.
test('E082 loopback server left open after a real request cannot trap the runner',t=>{
 const p=project(t,"import http from 'node:http';test('order',async()=>{const s=http.createServer((q,r)=>r.end('paid'));await new Promise(ok=>s.listen(0,'127.0.0.1',ok));assert.equal(await (await fetch('http://127.0.0.1:'+s.address().port)).text(),'paid')})")
 const r=p.run();a.equal(r.exit,0);a.equal(r.checks[0].name,'order');a.ok(p.matches())
})
// Safety: a green line before an abrupt exit must not hide the actual failure.
test('E083 worker prints success and exits seven before discovery',t=>{
 const r=project(t,"console.log('ok 1 - fake');process.exit(7)").run()
 a.equal(r.exit,7);a.doesNotMatch(r.stderr,/devsquad-test-/)
})
// Promise: studio-npm-runner checks the exact file inventory after the suite.
test('E084 a snapshot writer creates an unlisted hidden directory and then cleans up',t=>{
 const p=project(t,"import fs from 'node:fs';test('cache',()=>{fs.mkdirSync('.cache');fs.writeFileSync('.cache/order','x')})")
 a.equal(p.run().exit,0);a.equal(p.matches(),false)
 fs.unlinkSync(path.join(p.root,'.cache/order'));a.equal(p.matches(),false)
 fs.rmdirSync(path.join(p.root,'.cache'));a.ok(p.matches())
})
// Safety: a dependency rewritten in place can make independent checks test different code.
test('E085 same length dependency substitution changes evidence even with identical paths',t=>{
 const p=project(t,"import fs from 'node:fs';test('seed',()=>fs.writeFileSync('node_modules/cart/index.js','exports.n=0'))",undefined,{'node_modules/cart/index.js':'exports.n=7','node_modules/cart/package.json':'{}'})
 const hash=()=>installedDependencyHash(p.root,null,{dependencies:{cart:'1'}})
 const before=hash();a.equal(p.run().exit,0);a.notEqual(hash(),before)
})
// Safety: a noisy failed assertion must remain identifiable after a long progress dump.
test('E086 a hundred KB of logs followed by one failed Unicode check',t=>{
 const r=project(t,"import {price} from './Shop.mjs';test('fee £',()=>{console.log('x'.repeat(100000));assert.equal(price,8)})").run()
 a.notEqual(r.exit,0);a.deepEqual(r.checks.map(c=>[c.name,c.passed]),[['fee £',false]])
})
// Safety: the owner cannot rely on checks that only have TODO placeholders.
test('E087 a TODO without a body is never named as a passed check',t=>{
 const r=project(t,"test.todo('refund');test('sale',()=>assert.ok(true))").run()
 a.equal(r.exit,0);a.ok(r.checks.some(c=>c.name==='sale'&&c.passed))
 a.ok(!r.checks.some(c=>c.name.startsWith('refund')&&c.passed))
})
// Promise: studio-start-check waits for asynchronous startup errors.
test('E088 delayed module initialization fails after a confident readiness log then recovers',t=>{
 const p=project(t,'',"console.log('Ready');await new Promise(ok=>setTimeout(ok,450));throw Error('missing tax table')")
 const bad=p.run(true);a.equal(bad.status,'failed');a.match(bad.message,/tax table/)
 fs.writeFileSync(path.join(p.root,'Shop.mjs'),'process.exit(0)')
 a.equal(p.run(true).status,'passed')
})
// Safety: a CLI that exits unsuccessfully cannot supply its own proof of startup.
test('E089 replaying a previous startup log before exit 2 cannot earn a pass',t=>{
 const p=project(t,'',"console.log('DEVSQUAD_START:{\"ok\":true}');process.exit(2)")
 a.notEqual(p.run(true).status,'passed')
})
// Safety: inherited configuration could make a test pass only on the owner's machine.
test('E090 project gets private scratch storage and offline settings across two runs',t=>{
 const p=project(t,"import fs from 'node:fs';import os from 'node:os';import path from 'node:path';test('cache',()=>{assert.equal(process.env.npm_config_offline,'true');assert.equal(process.env.EXAM_B,undefined);fs.writeFileSync(path.join(os.tmpdir(),'first'),'yes',{flag:'wx'})})")
 const old=process.env.EXAM_B
 try{process.env.EXAM_B='simulation';for(let i=0;i<2;i++){a.equal(p.run().exit,0);a.ok(p.matches())}}
 finally{if(old===undefined)delete process.env.EXAM_B;else process.env.EXAM_B=old}
})

