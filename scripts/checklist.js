// Strict checklist. Every point is graded on one question: did the job finish
// without the owner having to rescue it? "Stopped safely" is a fail unless the
// point says stopping is right. SIMULATED workers: no network, keys or real AI.
// Usage: npm run checklist                 every list, one score each
//        node scripts/checklist.js <checklist.json> [part/parts] [only this id]
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {faultLab,broken} from '../tests/helpers/fault-lab.js';

export const smallTask='Build a simple one-page tip calculator. Show the tip, the total and what each person pays. Show a friendly message for a negative amount.';

// Two situations where stopping is the right answer, worked out from the recipe:
// a connection lost mid-answer is never sent again blindly, and one check that
// keeps failing after three repairs is stuck. Such a stop must say why, keep
// everything, and finish after one press by the owner.
export function expectation(point){
 if(point.expect)return point;
 const script=point.script||{},all=Object.values(script).flat();
 if(all.some(f=>['dropped','stalled','serverError'].includes(f)))return {...point,expect:'pauses',says:'outcome is unknown|no worker output'};
 const count=names=>[...(script.smoke||[]),...(script.tests||[])].filter(f=>names.includes(f)).length;
 return Math.max(count(['fail','failTwo']),count(['failOther','failTwo']))>3?{...point,expect:'pauses',says:'STUCK'}:{...point,expect:'finishes'};
}

export async function gradePoint(given){
 const point=expectation(given),faults=Object.values(point.script||{}).flat().filter(Boolean).length;
 const lab=await faultLab({script:point.script||{},...(point.size==='long'?{}:{task:smallTask}),maxCalls:30+8*faults,waitMs:60000});
 try{
  const result=await lab.run(),problems=broken(result),expected=point.expect;
  if(expected==='finishes'&&result.status!=='awaiting_owner')problems.unshift('stopped: '+(result.alert||result.status).slice(0,150));
  if(expected==='pauses'){
   if(result.status!=='paused')problems.unshift('should have paused but ended '+result.status);
   else if(point.says&&!new RegExp(point.says,'i').test(result.alert))problems.unshift('pause does not say why: '+result.alert.slice(0,150));
   const after=await lab.recover();
   problems.push(...broken(after).map(x=>'after one press: '+x));
   if(after.status!=='awaiting_owner')problems.push('one press did not finish it: '+(after.refused||after.alert||after.status).slice(0,150));
  }
  const planned=faults;
  if(expected==='finishes'&&point.mustUseAll&&result.fired<planned)problems.push('only '+result.fired+' of '+planned+' planned faults happened');
  return {id:point.id,title:point.title,passed:!problems.length,problems,calls:result.calls,repairs:result.repairs,fired:result.fired,planned,log:lab.log};
 }finally{await lab.close();}
}

// Lists 1 and 2 are builds that go wrong. List 3 is every other section.
async function everyList(){
 const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),tests=path.join(root,'tests');
 const run=args=>new Promise(resolve=>{let out='';const child=spawn(process.execPath,args,{cwd:root,windowsHide:true});child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>out+=d);child.on('close',()=>resolve(out));});
 const lists=[];let perfect=true;
 for(const file of fs.readdirSync(path.join(tests,'checklists')).filter(f=>f.endsWith('.json')).sort())lists.push([file.replace('.json',''),[0,1,2].map(i=>[fileURLToPath(import.meta.url),path.join(tests,'checklists',file),i+'/3'])]);
 const files=fs.readdirSync(path.join(tests,'break-it')).filter(f=>f.endsWith('.test.js')).map(f=>path.join('tests','break-it',f));
 lists.push(['other sections',[0,1].map(i=>['--test','--test-reporter=tap','--test-concurrency=1',...files.filter((_,n)=>n%2===i)])]);
 for(const [name,parts] of lists){
  const out=(await Promise.all(parts.map(run))).join('\n');let passed=0,total=0;
  for(const m of out.matchAll(/^SCORE (\d+) of (\d+)/gm)){passed+=+m[1];total+=+m[2];}
  for(const m of out.matchAll(/^# pass (\d+)/gm))passed+=+m[1];
  for(const m of out.matchAll(/^# tests (\d+)/gm))total+=+m[1];
  if(!total||passed!==total)perfect=false;
  console.log(name+': '+passed+' of '+total);
  for(const line of out.split('\n'))if(/^FAIL|^not ok/.test(line))console.log('  '+line.slice(0,300));
 }
 console.log(perfect?'EVERY POINT PASSED':'NOT PASSED');process.exit(perfect?0:1);
}

if(process.argv[1]?.replaceAll('\\','/').endsWith('scripts/checklist.js')){
 if(!process.argv[2])await everyList();
 const points=JSON.parse(fs.readFileSync(process.argv[2],'utf8')),[part,parts]=(process.argv[3]||'0/1').split('/').map(Number),only=process.argv[4];
 const mine=points.filter((p,i)=>only?p.id===only:i%parts===part);let passed=0;
 for(const point of mine){
  let r;try{r=await gradePoint(point);}catch(error){r={id:point.id,title:point.title,passed:false,problems:['checker error: '+error.message],calls:0,repairs:0,log:[]};}
  if(r.passed)passed++;
  console.log([r.passed?'PASS':'FAIL',r.id,r.title,'calls '+r.calls,'repairs '+r.repairs,'faults '+r.fired+'/'+r.planned,r.problems.join('; ')].join(' | '));
  if(only||!r.passed&&process.env.CHECKLIST_LOG)console.log('    '+r.log.join(' > '));
 }
 console.log('SCORE '+passed+' of '+mine.length);process.exit(passed===mine.length?0:1);
}
