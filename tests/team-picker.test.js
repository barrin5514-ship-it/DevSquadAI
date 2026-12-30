// SIMULATION ONLY where a build runs: scripted AI answers, real engine and real rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readJob,pickTeam,trackRecord} from '../src/services/team-picker.js';

const DS='deepseek',CX='codex-personal',CL='claude-code',NV='nemotron';
const all=[DS,CX,CL,NV].map(id=>({id,name:{[DS]:'DeepSeek',[CX]:'Codex (Personal)',[CL]:'Claude Code',[NV]:'NVIDIA Nemotron — free'}[id],configured:true}));
const pick=(plan,options={})=>pickTeam({plan,workers:all,...options});
const calculator={about:'A tip calculator page.',must:['Enter a bill and a tip','Show the total'],checks:['A $10 bill with 20% shows $12']};
const website={about:'A website for my bakery with a nice design.',must:['A home page','A photo gallery','Our colors are pink and brown','Opening hours'],checks:['The pages look right on a phone']};
const library={about:'A library system for our church.',must:['Staff sign in with a password','Books and members are saved in a database','A member can have three books','Only one person can borrow a copy at the same moment','An admin page'],checks:['A fourth book is refused']};
const tool={about:'A command line tool in Node.js that sorts a messy folder.',must:['--dry-run changes nothing','Moves files into subfolders'],checks:['Nothing is overwritten']};

test('the job is read for its kind and its difficulty',()=>{
 assert.deepEqual([calculator,website,library,tool].map(p=>{const j=readJob(p);return [j.kind,j.level];}),[['page','simple'],['website','simple'],['app','hard'],['tool','simple']]);
});
test('things the owner does not want do not make a job harder',()=>{
 const j=readJob({about:'A quiz page.',must:['No sign in','Without a database','Do not take payments','There is no admin page'],checks:[]});
 assert.equal(j.level,'simple');assert.deepEqual(j.signs,[]);
});
test('a word inside another word is not a sign of anything',()=>{
 assert.deepEqual(readJob({about:'A page about assignments and displays.',must:['Paint colors are listed'],checks:[]}).signs,[]);
});
test('odd or empty plans still get a team',()=>{
 for(const plan of [undefined,null,{},{about:7,must:'x',checks:null},{about:'',must:[null,3]}]){const t=pick(plan);assert.equal(new Set(Object.values(t.roles)).size,3);assert.ok(t.why);}
});
test('a simple job goes to DeepSeek, a hard one to Codex or Claude, and a website to Claude',()=>{
 assert.equal(pick(calculator).roles.builder,DS);
 assert.ok([CX,CL].includes(pick(library).roles.builder));
 assert.equal(pick(website).roles.builder,CL);
 assert.equal(pick(tool).roles.builder,CX);
});
test('the three seats always go to three different AIs, and never to two Codex accounts',()=>{
 const workers=[...all,{id:'codex-school',name:'Codex (School)',configured:true}];
 for(const plan of [calculator,website,library,tool]){const r=Object.values(pickTeam({plan,workers}).roles);assert.equal(new Set(r.map(id=>id.startsWith('codex-')?'codex':id)).size,3);}
});
test('an AI that is not set up is left out, and the free helper fills in as Reviewer',()=>{
 const workers=all.map(w=>w.id===DS?{...w,configured:false}:w),t=pickTeam({plan:calculator,workers});
 assert.ok(!Object.values(t.roles).includes(DS));assert.equal(t.roles.reviewer,NV);
});
test('with fewer than three AIs set up it says so instead of guessing',()=>{
 const t=pickTeam({plan:calculator,workers:all.map(w=>({...w,configured:w.id===CX}))});
 assert.equal(t.roles,null);assert.match(t.why,/three/i);
});
test('an AI that just ran out of usage is not given the work',()=>{
 const t=pick(website,{resting:{[CL]:'usage_limit'}});assert.ok(!Object.values(t.roles).includes(CL));assert.match(t.why,/Claude/);
});
test('it is still used when nobody else is left',()=>{
 const workers=all.filter(w=>w.id!==NV),t=pickTeam({plan:website,workers,resting:{[CL]:'usage_limit'}});assert.equal(new Set(Object.values(t.roles)).size,3);
});
test('past builds move the choice, but a couple of bad days do not',()=>{
 const poor=(good,total)=>({[DS]:{builder:{good,total}}});
 assert.equal(pick(calculator,{record:poor(0,1)}).roles.builder,DS,'one bad build is not enough');
 assert.notEqual(pick(calculator,{record:poor(2,20)}).roles.builder,DS,'eighteen bad builds out of twenty are');
});
test('a good record on easy jobs never makes a weak AI the Builder of a hard one',()=>{
 assert.notEqual(pick(library,{record:{[DS]:{builder:{good:40,total:40}},[NV]:{builder:{good:40,total:40}}}}).roles.builder,NV);
 assert.ok([CX,CL].includes(pick(library,{record:{[DS]:{builder:{good:40,total:40}}}}).roles.builder));
});
test('the reason names the job, the Builder and no code words',()=>{
 for(const plan of [calculator,website,library,tool]){const t=pick(plan);assert.match(t.why,/(DeepSeek|Codex|Claude)/);assert.doesNotMatch(t.why,/undefined|null|codex-personal|claude-code|NaN/);assert.ok(t.why.length<420,t.why);}
});
test('the same plan always gets the same team',()=>{assert.deepEqual(pick(library),pick(library));});
test('test results count for the Builder, and an outage counts against nobody',()=>{
 const events=[
  {chat:'a',kind:'build_saved',agent:DS},{chat:'a',kind:'test_results',passed:true},
  {chat:'b',kind:'build_saved',agent:DS},{chat:'b',kind:'test_results',passed:false},{chat:'b',kind:'build_saved',agent:CL},{chat:'b',kind:'test_results',passed:true},
  {chat:'c',kind:'test_results',passed:false}],
 steps=[{agent:CX,phase:'tester',status:'completed'},{agent:CX,phase:'tester',status:'failed',code:'usage_limit'},{agent:CX,phase:'tester',status:'failed',code:'invalid_response'},{agent:NV,phase:'reviewer',status:'unknown',code:'timeout'},{agent:CX,phase:'tests',status:'failed',code:'x'}];
 assert.deepEqual(trackRecord({events,steps}),{[DS]:{builder:{good:1,total:2}},[CL]:{builder:{good:1,total:1}},[CX]:{tester:{good:1,total:2}}});
});
