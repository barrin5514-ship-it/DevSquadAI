// Runs the strict exams in tests/strict, one file at a time, and gives each a score.
// npm run exam            both exams
// npm run exam -- codex   only the files whose name contains "codex"
// Workers in these tests are simulations. No real AI is contacted.
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('..',import.meta.url)),wanted=process.argv[2]||'';
const files=fs.readdirSync(new URL('../tests/strict/',import.meta.url)).filter(name=>name.endsWith('.test.js')&&name.includes(wanted)).sort();
const exams=new Map(),failed=[];
for(const file of files){
 const exam=file.split('-')[0],score=exams.get(exam)||{passed:0,total:0};exams.set(exam,score);
 const expected=(fs.readFileSync(root+'/tests/strict/'+file,'utf8').match(/^test\(/gm)||[]).length;
 const run=spawnSync(process.execPath,['--test','--test-isolation=none','--test-reporter=tap','tests/strict/'+file],{cwd:root,encoding:'utf8',timeout:180000,windowsHide:true,maxBuffer:50e6});
 // A test that never reported, was skipped or was left for later earns nothing.
 const results=[...run.stdout.matchAll(/^(not ok|ok) \d+ - (.*)$/gm)].map(([,ok,name])=>({name,good:ok==='ok'&&!/ # (?:SKIP|TODO)\b/i.test(name)}));
 const good=results.filter(r=>r.good).length;score.passed+=good;score.total+=expected;
 failed.push(...results.filter(r=>!r.good).map(r=>file+': '+r.name));
 if(results.length<expected)failed.push(file+': '+(expected-results.length)+' tests did not finish');
 console.log((good===expected?'PASS ':'FAIL ')+good+'/'+expected+'  '+file);
}
for(const [exam,{passed,total}] of exams)console.log('\n'+exam+': '+passed+' out of '+total);
if(failed.length)console.log('\nFailed:\n'+failed.map(line=>' - '+line).join('\n'));
process.exitCode=files.length&&!failed.length?0:1;
