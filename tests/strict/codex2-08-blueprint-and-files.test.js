import test from 'node:test'
import a from 'node:assert/strict'
import {mergeBlueprint,governanceProblems,builtBlueprint,projectContents} from '../../src/services/studio-blueprint.js'
import {ProjectFiles} from '../../src/services/project-files.js'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'

// Check only these trusted, hand-written fixtures against Node's actual loader.
function check(files,plan,stepsDone=Infinity,entry,shouldRun){
 const root=fs.mkdtempSync(fileURLToPath(new URL('./wiring-',import.meta.url)))
 try{
  for(const [name,text] of Object.entries(files)){
   const file=path.join(root,name)
   fs.mkdirSync(path.dirname(file),{recursive:true})
   fs.writeFileSync(file,text)
  }
  if(entry){
   const r=spawnSync(process.execPath,[entry],{cwd:root,windowsHide:true,timeout:3000,encoding:'utf8'})
   if(r.error)throw r.error
   if(shouldRun)a.equal(r.status,0,r.stderr)
   else {a.notEqual(r.status,0);a.match(r.stderr,/does not provide an export|is not a function/)}
  }
  return governanceProblems(plan,projectContents(new ProjectFiles(root)),{final:true,stepsDone})
 }finally{fs.rmSync(root,{recursive:true,force:true,maxRetries:5})}
}
const shop=()=>mergeBlueprint(null,[{file:'Lib\\Tax.mjs',step:2,provides:['total(cart)']},{file:'Cart.mjs',step:1}],3)
// Safety: fixing the tax function while breaking the receipt must not clear the entire repair.
test('E071 three shop batches with a regression in the last patch',()=>{
 const plan=shop(),files={'Cart.mjs':"import {total} from './Lib/Tax.mjs';export const pay=total"}
 a.deepEqual(check(files,plan,1),[])
 files['Lib/Tax.mjs']='export const total=x=>x*1.2, receipt=String'
 a.deepEqual(check(files,plan,2),[])
 files['Print.mjs']="import {receipt as render} from './Lib/Tax.mjs';render(5)"
 files['Lib/Tax.mjs']='export function total(x){return Math.round(x*120)/100}'
 const errors=check(files,plan,3);a.match(errors.join(),/receipt/)
 files['Lib/Tax.mjs']+='\r\nexport const receipt=String'
 a.deepEqual(check(files,plan),[])
})
// Promise: studio-wiring reports only certain mismatches.
test('E072 CLI optional formatting with a destructuring default works without a plugin',()=>{
 const files={'cli.cjs':"const {paint=String}=require('./theme.cjs'); console.log(paint(1))",'theme.cjs':'module.exports={bold:true}'}
 a.deepEqual(check(files,null,Infinity,'cli.cjs',true),[])
})
// Safety: two game scripts use different score names behind an export alias.
test('E073 a barrel rename cannot hide a broken re-export even when the UI name exists',()=>{
 const files={'ui.mjs':"import {score} from './api.mjs'",'api.mjs':"export {points as score} from './game.mjs'",'game.mjs':'export let wins=0'}
 a.match(check(files).join(),/points/)
 files['api.mjs']="export {wins as score} from './game.mjs'"
 a.deepEqual(check(files,null,Infinity,'ui.mjs',true),[])
})
// Safety: a sale-price helper written with no space after import is still required.
test('E074 compressed browser module loads a missing named export',()=>{
 const f={'a.mjs':"import{sale}from'./prices.mjs';sale(2)",'prices.mjs':'export const tax=1'}
 a.match(check(f,null,Infinity,'a.mjs',false).join(),/sale/)
 f['prices.mjs']+=';export const sale=x=>x'
 a.deepEqual(check(f),[])
})
// Promise: studio-wiring skips uncertain calls when the code handles absence itself.
test('E075 browser game falls back when optional sound is unavailable',()=>{
 const files={'ui.mjs':"import * as sound from './sound.mjs'; if (!sound.play) console.log('silent'); else sound.play()",'sound.mjs':'export const volume=1'}
 a.deepEqual(check(files,null,Infinity,'ui.mjs',true),[])
})
// Safety: a missing game level in a lazy import breaks only the last screen.
test('E076 late level destructured with an alias and a percent encoded folder',()=>{
 const f={'game.mjs':"const {boss:spawn}=await import('./Last%20Level/map.mjs');spawn()",'Last Level/map.mjs':'export function spawn(){}'}
 a.match(check(f).join(),/boss/)
 f['Last Level/map.mjs']+=';export {spawn as boss}'
 a.deepEqual(check(f),[])
})
// Safety: a CLI module can expose new functionality through an attached property.
test('E077 CommonJS command callable with a separately attached help method',()=>{
 const f={'run.cjs':"require('./cmd.cjs').help()",'cmd.cjs':'function run(){};run.help=()=>42;module.exports=run'}
 a.deepEqual(check(f),[])
 f['cmd.cjs']='module.exports={run(){}}'
 a.match(check(f,null,Infinity,'run.cjs',false).join(),/help/)
})
// Promise: studio-blueprint rechecks earlier promises after subsequent builder saves.
test('E078 private default class does not fulfill a named class contract after refactoring',()=>{
 const p=mergeBlueprint(shop(),[{file:'Lib/Tax.mjs',provides:['Tax']}],3)
 const f={'Cart.mjs':'','Lib/Tax.mjs':'export default class Tax {}'}
 a.match(check(f,p,2).join(),/Tax/)
 f['Lib/Tax.mjs']+=';export {Tax}'
 a.deepEqual(check(f,p,2),[])
})
// Safety: the game builder must not rely on functions that exist only inside a test.
test('E079 nested verification helpers stay out of the map while a real feature named contest remains',()=>{
 const f=new Map([['Game/contest/Score.mjs','export function* tally(){}'],['Game/verification/mock.js','exports.fake=1'],['Game/Score.test.cjs','exports.fake=2']])
 const b=builtBlueprint(shop(),f)
 a.deepEqual(b.files.slice(2),[{file:'Game/contest/Score.mjs',provides:['tally']}])
 a.match(check(Object.fromEntries(f),b,2).join(),/Lib\/Tax/)
})
// Safety: a builder may leave a stale alias live after replacing the CommonJS export object.
test('E080 CLI writes help to discarded exports after module replacement',()=>{
 const f={'cli.cjs':"const cmd=require('./commands.cjs');cmd.help()",'commands.cjs':'module.exports={run(){}};\r\nexports.help=()=>1'}
 a.match(check(f,null,Infinity,'cli.cjs',false).join(),/help/)
 f['commands.cjs']=f['commands.cjs'].replace('exports.help','module.exports.help')
 a.deepEqual(check(f),[])
})



