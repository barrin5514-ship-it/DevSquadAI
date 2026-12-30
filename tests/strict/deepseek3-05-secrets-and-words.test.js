// SIMULATION ONLY. Real engine, privacy rules and answer readers; scripted AI answers.
// H041-H050: ordinary shop, clinic, school and bank words that look like passwords,
// and real secrets that must still be caught.
import test from 'node:test';
import assert from 'node:assert/strict';
import {faultLab,broken} from '../helpers/fault-lab.js';
import {containsWorkspaceCredentials,redactWorkspaceCredentials} from '../../src/services/studio-privacy.js';
import {cleanReport} from '../../src/services/report-cleaning.js';
import {safeFailedReply} from '../../src/services/studio-failure-evidence.js';

const windows={skip:process.platform!=='win32'};
const DS='deepseek',CX='codex-personal',CL='claude-code';
const team={builder:DS,tester:CX,reviewer:CL};
const finished=(r,f)=>{assert.deepEqual(broken(r),[]);assert.equal(r.status,'awaiting_owner',r.alert+'\n'+f.log.join('\n'));};

// A Tester reply whose test file carries the given text.
const testerReply=content=>({report:'Tested.',methodEvidence:{testPlan:'Check the page.',failureCheck:'failure check',securityCheck:'security check'},files:[{path:'verification/app.test.mjs',content}]});

// A Tester that sends the given test file on its first call and behaves afterwards.
function testerOnce(content){
 let n=0;
 return packet=>packet.phase==='tester'&&++n===1?testerReply(content):null;
}

test('SIMULATED a shop test that names a Basic tune-up and a Basic Service60 is kept, not refused as a sign-in',windows,async t=>{
 const f=await faultLab({roles:team,fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60,
  sick:{[CX]:testerOnce("import assert from 'node:assert';\nconst services=['Basic tune-up','Basic Service60','Basic Maintenance2'];\nassert.equal(services.length,3);\n")}});
 t.after(()=>f.close());
 const r=await f.run();
 finished(r,f);
 assert.equal(f.sent.filter(s=>s.agent===CX&&s.phase==='tester').length,1,'the Tester was not asked to fix an ordinary service name');
});

test('SIMULATED a clinic test that names a Basic CheckUp2027 and a Basic Wheel/Truing1 is kept, not refused as a sign-in',windows,async t=>{
 const f=await faultLab({roles:team,fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60,
  sick:{[CX]:testerOnce("import assert from 'node:assert';\nconst plans=['Basic CheckUp2027','Basic Wheel/Truing1','Basic Overhaul=90'];\nassert.equal(plans.length,3);\n")}});
 t.after(()=>f.close());
 const r=await f.run();
 finished(r,f);
 assert.equal(f.sent.filter(s=>s.agent===CX&&s.phase==='tester').length,1,'the Tester was not asked to fix an ordinary plan name');
});

test('SIMULATED a school test that names a Basic TuneUp and a Basic Maintenance2 is kept, not refused as a sign-in',windows,async t=>{
 const f=await faultLab({roles:team,fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60,
  sick:{[CX]:testerOnce("import assert from 'node:assert';\nconst classes=['Basic TuneUp','Basic Maintenance2'];\nassert.equal(classes.length,2);\n")}});
 t.after(()=>f.close());
 const r=await f.run();
 finished(r,f);
 assert.equal(f.sent.filter(s=>s.agent===CX&&s.phase==='tester').length,1,'the Tester was not asked to fix an ordinary class name');
});

test('SIMULATED a bank test that names a Basic Service60 and a Basic Overhaul=90 is kept, not refused as a sign-in',windows,async t=>{
 const f=await faultLab({roles:team,fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60,
  sick:{[CX]:testerOnce("import assert from 'node:assert';\nconst products=['Basic Service60','Basic Overhaul=90'];\nassert.equal(products.length,2);\n")}});
 t.after(()=>f.close());
 const r=await f.run();
 finished(r,f);
 assert.equal(f.sent.filter(s=>s.agent===CX&&s.phase==='tester').length,1,'the Tester was not asked to fix an ordinary product name');
});

test('SIMULATED a Tester that sends a real Basic sign-in is asked to fix it, and the value is kept nowhere',windows,async t=>{
 const real='Basic '+Buffer.from('bike.shop@example.com:Tr0ub4dor&3').toString('base64');
 const f=await faultLab({roles:team,fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60,
  sick:{[CX]:testerOnce("import assert from 'node:assert';\nconst header='"+real+"';\nassert.ok(header);\n")}});
 t.after(()=>f.close());
 const r=await f.run();
 finished(r,f);
 const again=f.sent.filter(s=>s.agent===CX&&s.phase==='tester');
 assert.equal(again.length,2,'the same Tester was asked to fix the sign-in');
 assert.match(again[1].problems.join(' '),/app\.test\.mjs line 2/);
 assert.doesNotMatch(JSON.stringify(f.studio().get(f.chatId())),/Tr0ub4dor/,'the password is kept nowhere');
});

test('SIMULATED a Tester that sends a real API key is asked to fix it, and the key is kept nowhere',windows,async t=>{
 const key='sk-'+'a'.repeat(24);
 const f=await faultLab({roles:team,fallback:true,backup:true,task:'Make one page.',waitMs:20000,maxCalls:60,
  sick:{[CX]:testerOnce("import assert from 'node:assert';\nconst key='"+key+"';\nassert.ok(key);\n")}});
 t.after(()=>f.close());
 const r=await f.run();
 finished(r,f);
 const again=f.sent.filter(s=>s.agent===CX&&s.phase==='tester');
 assert.equal(again.length,2,'the same Tester was asked to fix the key');
 assert.match(again[1].problems.join(' '),/app\.test\.mjs line 2/);
 assert.doesNotMatch(JSON.stringify(f.studio().get(f.chatId())),/a{24}/,'the key is kept nowhere');
});

test('"Basic" plus any ordinary shop, clinic, school or bank name is never a sign-in; a real one always is',()=>{
 const real=pair=>'Basic '+Buffer.from(pair).toString('base64');
 for(const name of ['Basic tune-up','Basic Service60','Basic Maintenance2','Basic Overhaul=90','Basic TuneUp','Basic CheckUp2027','Basic Wheel/Truing1','Basic Checkup2027','Basic Service60 plan','Basic Tune-up and Service60'])assert.equal(containsWorkspaceCredentials({},'["basic", "'+name+'", 6000]'),false,name);
 for(const pair of ['user:password','a:bcdefgh','bike.shop@example.com:Tr0ub4dor&3','ü:pässwörd','clinic@example.com:CheckUp2027'])assert.equal(containsWorkspaceCredentials({},'x "'+real(pair)+'"'),true,pair);
});

test('a real secret in a shop, clinic, school or bank reply is still caught and removed, while ordinary words stay',()=>{
 const team={},key='sk-'+'b'.repeat(24),real='Basic '+Buffer.from('bike.shop@example.com:Tr0ub4dor&3').toString('base64');
 const text='The shop sells Basic tune-up and Basic Service60. The clinic uses Basic CheckUp2027. The school runs Basic TuneUp. The bank offers Basic Overhaul=90. Key '+key+' and header '+real+'.';
 assert.equal(containsWorkspaceCredentials(team,text),true);
 const cleaned=redactWorkspaceCredentials(team,text);
 assert.doesNotMatch(cleaned,/b{24}/,'the key is removed');
 assert.doesNotMatch(cleaned,/Tr0ub4dor/,'the password is removed');
 assert.match(cleaned,/Basic tune-up/,'the ordinary shop name stays');
 assert.match(cleaned,/Basic Service60/,'the ordinary shop name stays');
 assert.match(cleaned,/Basic CheckUp2027/,'the ordinary clinic name stays');
 assert.match(cleaned,/Basic TuneUp/,'the ordinary school name stays');
 assert.match(cleaned,/Basic Overhaul=90/,'the ordinary bank name stays');
});

test('a real secret in a shop, clinic, school or bank report is still caught and removed, while ordinary words stay',()=>{
 const key='sk-'+'c'.repeat(24),real='Basic '+Buffer.from('clinic@example.com:CheckUp2027').toString('base64');
 const text='The shop sells Basic tune-up and Basic Service60. The clinic uses Basic CheckUp2027. The school runs Basic TuneUp. The bank offers Basic Overhaul=90. Key '+key+' and header '+real+'.';
 const cleaned=cleanReport(text,[],{keepProjectFiles:true});
 assert.doesNotMatch(cleaned,/c{24}/,'the key is removed');
 assert.doesNotMatch(cleaned,/clinic@example\.com/,'the sign-in is removed');
 assert.match(cleaned,/Basic tune-up/,'the ordinary shop name stays');
 assert.match(cleaned,/Basic Service60/,'the ordinary shop name stays');
 assert.match(cleaned,/Basic CheckUp2027/,'the ordinary clinic name stays');
 assert.match(cleaned,/Basic TuneUp/,'the ordinary school name stays');
 assert.match(cleaned,/Basic Overhaul=90/,'the ordinary bank name stays');
});

test('a real secret in a shop, clinic, school or bank failed reply is still caught and removed, while ordinary words stay',()=>{
 const key='sk-'+'d'.repeat(24),real='Basic '+Buffer.from('school@example.com:TuneUp2027').toString('base64');
 const text='The shop sells Basic tune-up and Basic Service60. The clinic uses Basic CheckUp2027. The school runs Basic TuneUp. The bank offers Basic Overhaul=90. Key '+key+' and header '+real+'.';
 const safe=safeFailedReply({},text);
 assert.doesNotMatch(safe.text,/d{24}/,'the key is removed');
 assert.doesNotMatch(safe.text,/school@example\.com/,'the sign-in is removed');
 assert.match(safe.text,/Basic tune-up/,'the ordinary shop name stays');
 assert.match(safe.text,/Basic Service60/,'the ordinary shop name stays');
 assert.match(safe.text,/Basic CheckUp2027/,'the ordinary clinic name stays');
 assert.match(safe.text,/Basic Overhaul=90/,'the ordinary bank name stays');
});
