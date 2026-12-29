import test from 'node:test'
import a from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {ProjectFiles} from '../../src/services/project-files.js'
import {mergeBlueprint,builtBlueprint,governanceProblems,projectContents} from '../../src/services/studio-blueprint.js'
import {changedChecks} from '../../src/services/studio-check-guard.js'
import {temp} from './exam-support.js'

function project(t,entries){
 const dir=temp(t),repo=new ProjectFiles(dir)
 function write(file,content){
  const [change]=repo.changes([{path:file,content}]);repo.apply(change)
 }
 for(const [file,content] of Object.entries(entries))write(file,content)
 const check=(plan=null,stepsDone=Infinity)=>governanceProblems(plan,projectContents(repo),{stepsDone,final:true})
 return {repo,write,check,load:()=>import(pathToFileURL(path.join(dir,'main.mjs')).href)}
}
// Promise: studio-blueprint.js checks promises when due and accepts corrections by file.
test('C91 move a dependency to a later step, then require its public alias and verify repair',t=>{
 const {check,write}=project(t,{'main.mjs':"import {open} from './store.mjs'"})
 const prior=mergeBlueprint(null,[{file:'store.mjs',step:1,provides:['open()']}],3)
 const plan=mergeBlueprint(prior,[{file:'./store.mjs',step:3}],3)
 a.deepEqual(check(plan,2),[]);a.match(check(plan,3).join(' '),/store\.mjs/)
 write('store.mjs','export function start(){}')
 a.match(check(plan,3).join(' '),/open/)
 write('store.mjs','function start(){}; export {start as open}')
 a.deepEqual(check(plan,3),[])
})
// Promise: studio-blueprint.js adds unlisted production code while keeping explicit promises.
test('C92 corrected plan drops a retired file and discovers unlisted exports without test helpers',t=>{
 const {repo}=project(t,{'main.mjs':'export const run=1','lib/math.cjs':'module.exports={sum(){}, tax: 2}',
 'verification/helper.js':'exports.fake=1','lib/math.test.mjs':'export const mock=1','generated/old.js':'exports.old=1'})
 const old=mergeBlueprint(null,[{file:'old.js',step:1},{file:'main.mjs',step:2,provides:['run'],purpose:'Entry'}])
 const plan=mergeBlueprint(old,[{file:'old.js',removed:true},{file:'main.mjs',purpose:'Start here'}])
 const built=builtBlueprint(plan,projectContents(repo))
 a.deepEqual(built.files.map(x=>x.file).sort(),['lib/math.cjs','main.mjs'])
 a.deepEqual(built.files.find(x=>x.file==='main.mjs'),{file:'main.mjs',step:2,provides:['run'],purpose:'Start here'})
 a.deepEqual(built.files.find(x=>x.file==='lib/math.cjs').provides.sort(),['sum','tax'])
})
// Safety: an unreferenced promised module cannot pass by dropping every export.
test('C93 replacing a promised ESM export with a private function breaks the blueprint',t=>{
 const {check,write}=project(t,{'api.mjs':'export function save(){}'})
 const plan=mergeBlueprint(null,[{file:'api.mjs',provides:['save'],step:1}])
 a.deepEqual(check(plan),[])
 write('api.mjs','function save(){return import.meta.url}')
 a.match(check(plan).join(' '),/save/)
})
// Promise: studio-wiring.js reports only definite problems. Node validates this legal export.
test('C94 quoted export alias consumed under an ordinary local name works in Node',async t=>{
 const p=project(t,{'lib.mjs':'const value=42; export {value as "answer"}',
 'main.mjs':"import {answer as result} from './lib.mjs'; export default result"})
 a.equal((await p.load()).default,42);a.deepEqual(p.check(),[])
})
// Safety: a replaced CommonJS export must not give false confidence in a removed API.
test('C95 a later module.exports replacement invalidates the original method',async t=>{
 const p=project(t,{'api.cjs':'exports.save=()=>42; module.exports={load(){return 1}}',
 'main.mjs':"import {createRequire} from 'node:module'; const require=createRequire(import.meta.url); const api=require('./api.cjs'); export default api.save()"})
 await a.rejects(p.load(),/save is not a function/)
 a.match(p.check().join(' '),/save/)
})
// Promise: studio-wiring.js ignores literal examples and checks real imports and calls.
test('C96 nested templates distinguish a missing call from identical looking prose and regex',async t=>{
 const p=project(t,{'lib.mjs':'export const ok=()=>42',
 'main.mjs':"import * as api from './lib.mjs'; const re=/api.fake()/; export default `api.mock() ${`nested ${api.missing()}`}`"})
 await a.rejects(p.load(),/missing is not a function/)
 const issues=p.check().join(' ')
 a.match(issues,/missing/);a.doesNotMatch(issues,/fake|mock/)
 p.write('lib.mjs','export const missing=()=>42')
 a.deepEqual(p.check(),[])
})

const spec='tests/checkout.spec.mjs'
const header="import assert from 'node:assert/strict'\nimport test from 'node:test'\n"
function guard(t,before,after,extra=[],exercise=false){
 const {repo}=project(t,{[spec]:header+before,'app.js':'export const price=10'})
 if(exercise){
  // Only these self-contained exam fixtures are executed, in a separate process.
  for(const [source,code] of [[before,1],[after,0]]){
   const run=spawnSync(process.execPath,['--input-type=module'],{input:header+source,encoding:'utf8',windowsHide:true,cwd:repo.root,timeout:5000})
   a.equal(run.status,code)
   if(code)a.match(run.stdout,/ERR_ASSERTION/)
   else a.match(run.stdout,/pass 1/)
  }
 }
 const hashes=repo.fileHashes()
 const result=changedChecks(repo,[{path:spec,content:header+after},...extra])
 a.deepEqual(repo.fileHashes(),hashes)
 return result
}
function flagged(result,only){
 a.deepEqual(result.changed.map(x=>x.file),[spec]);a.equal(result.onlyChecks,only)
}
// Promise: studio-check-guard.js notices removal even when another copy of the same check remains.
test('C97 one of two equal checks disappears alongside a real application change',t=>{
 const line='assert.equal(total,10)\n'
 const before='function check(total){\n'+line+'total=refresh()\n'+line+'}'
 flagged(guard(t,before,before.replace(line,''),[{path:'app.js',content:'export const price=11'}]),false)
})
// Safety: a no-op application patch cannot disguise a test-only skip.
test('C98 skipping a suite with unchanged app bytes is still checks only',t=>{
 const before="test('total',()=>{assert.equal(1,1)})"
 flagged(guard(t,before,before.replace('test(','test.skip('),[{path:'app.js',content:'export const price=10'}]),true)
})
// Safety: commenting out a failing assertion must not turn a broken build green.
test('C99 commenting out the only assertion preserves spelling but removes enforcement',t=>{
 const before="test('total',()=>{\n assert.equal(1,2)\n})"
 flagged(guard(t,before,before.replace(' assert',' // assert'),[],true),true)
})
// Safety: multiline assertions must not be weakened by editing just the expected value.
test('C100 changing the second argument of a multiline assertion must be reported',t=>{
 const before="test('total',()=>{\n assert.equal(\n  1,\n  2\n )\n})"
 flagged(guard(t,before,before.replace('  2','  1'),[],true),true)
})


