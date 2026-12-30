// SIMULATION ONLY. Real engine, real answer readers, real error classifiers; scripted AI replies.
// H021-H030: error texts from Codex, Claude, DeepSeek and OpenRouter, and the plain reason and next step that follow.
import test from 'node:test';
import assert from 'node:assert/strict';
import {faultLab,broken} from '../helpers/fault-lab.js';

const windows={skip:process.platform!=='win32'};
const DS='deepseek',CX='codex-personal',CL='claude-code';
const team={builder:DS,tester:CX,reviewer:CL};
const onePage='Make one page.';

// A worker that is wrong in a different way each time, as real AIs are.
const differently=(phase,...names)=>{let n=0;return packet=>packet.phase===phase?names[Math.min(n++,names.length-1)]:null;};

// The owner must never be shown a raw CLI envelope, a token, a path or an email.
const rawLeak=/access_token|refresh_token|id_token|api_key|authorization|Bearer |sk-[A-Za-z0-9]|gh[pousr]_|eyJ[A-Za-z0-9._-]{12,}|[A-Za-z]:[\\/]|\/(?:Users|home|mnt|tmp|var)\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i;
function plain(alert){
 assert.ok(alert && alert.trim(), 'the owner must be given a reason');
 assert.doesNotMatch(alert, rawLeak, 'the reason must not carry raw CLI output, tokens, paths or emails');
 assert.doesNotMatch(alert, /^\s*[{[]/, 'the reason must not be a raw JSON envelope');
}

// Every able AI is in trouble, so no independent team remains and the owner
// must be given a plain reason and a working Retry.
const allSick=(fault,extra={})=>({sick:{[DS]:fault,[CX]:fault,[CL]:fault},roles:team,task:onePage,waitMs:20000,maxCalls:60,...extra});

test('H021 SIMULATED Codex prints a usage-limit envelope with a token and a path; the owner gets a plain reason and Retry finishes',windows,async t=>{
 // Promise: studio-recovery.failureMessage and native-diagnostics promise a plain reason without raw CLI output; the owner's Retry must work.
 const f=await faultLab({sick:{[CX]:'usageLimit',[CL]:'usageLimit'},roles:team,task:onePage,fallback:true,waitMs:20000,maxCalls:60});t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused',r.alert+'\n'+f.log.join('\n'));
 plain(r.alert);
 assert.match(r.alert,/Codex|Claude/);
 assert.match(r.alert,/usage or rate limit/i);
 assert.match(r.alert,/saved/i);
 const again=await f.retry();
 assert.deepEqual(broken(again),[]);
 assert.equal(again.status,'awaiting_owner',again.alert);
 assert.deepEqual(again.missing,[]);
});

test('H022 SIMULATED Claude prints its limit in a result envelope; the owner gets a plain reason and Retry finishes',windows,async t=>{
 // Promise: studio-recovery.failureMessage and native-diagnostics promise a plain reason without raw CLI output; the owner's Retry must work.
 const f=await faultLab({sick:{[CL]:'usageLimit'},roles:team,task:onePage,fallback:true,waitMs:20000,maxCalls:60});t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused',r.alert+'\n'+f.log.join('\n'));
 plain(r.alert);
 assert.match(r.alert,/Claude Code/);
 assert.match(r.alert,/usage or rate limit/i);
 assert.match(r.alert,/saved/i);
 const again=await f.retry();
 assert.deepEqual(broken(again),[]);
 assert.equal(again.status,'awaiting_owner',again.alert);
 assert.deepEqual(again.missing,[]);
});

test('H023 SIMULATED DeepSeek answers 402 Insufficient Balance; the owner gets a plain reason and Retry finishes',windows,async t=>{
 // Promise: studio-recovery.failureMessage and native-diagnostics promise a plain reason without raw CLI output; the owner's Retry must work.
 const f=await faultLab(allSick('usageLimit'));t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused',r.alert+'\n'+f.log.join('\n'));
 plain(r.alert);
 assert.match(r.alert,/DeepSeek/);
 assert.match(r.alert,/prepaid account/i);
 assert.match(r.alert,/saved/i);
 const again=await f.retry();
 assert.deepEqual(broken(again),[]);
 assert.equal(again.status,'awaiting_owner',again.alert);
 assert.deepEqual(again.missing,[]);
});

test('H024 SIMULATED a 429 rate limit with retry-after is a plain reason, not a raw header dump, and Retry finishes',windows,async t=>{
 // Promise: studio-recovery.failureMessage and native-diagnostics promise a plain reason without raw CLI output; the owner's Retry must work.
 const f=await faultLab(allSick('rateLimited',{retryAfter:1}));t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused',r.alert+'\n'+f.log.join('\n'));
 plain(r.alert);
 assert.match(r.alert,/DeepSeek/);
 assert.match(r.alert,/rate limit/i);
 assert.match(r.alert,/saved/i);
 const again=await f.retry();
 assert.deepEqual(broken(again),[]);
 assert.equal(again.status,'awaiting_owner',again.alert);
 assert.deepEqual(again.missing,[]);
});

test('H025 SIMULATED a 503 provider outage is a plain reason, not a raw server error, and Retry finishes',windows,async t=>{
 // Promise: studio-recovery.failureMessage and native-diagnostics promise a plain reason without raw CLI output; the owner's Retry must work.
 const f=await faultLab(allSick('serverError'));t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused',r.alert+'\n'+f.log.join('\n'));
 plain(r.alert);
 assert.match(r.alert,/DeepSeek/);
 assert.match(r.alert,/provider outage/i);
 assert.match(r.alert,/saved/i);
 const again=await f.retry();
 assert.deepEqual(broken(again),[]);
 assert.equal(again.status,'awaiting_owner',again.alert);
 assert.deepEqual(again.missing,[]);
});

test('H026 SIMULATED a refused connection is a plain reason, not a raw fetch error, and Retry finishes',windows,async t=>{
 // Promise: studio-recovery.failureMessage and native-diagnostics promise a plain reason without raw CLI output; the owner's Retry must work.
 const f=await faultLab(allSick('refused'));t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused',r.alert+'\n'+f.log.join('\n'));
 plain(r.alert);
 assert.match(r.alert,/DeepSeek/);
 assert.match(r.alert,/connection/i);
 assert.match(r.alert,/saved/i);
 const again=await f.retry();
 assert.deepEqual(broken(again),[]);
 assert.equal(again.status,'awaiting_owner',again.alert);
 assert.deepEqual(again.missing,[]);
});

test('H027 SIMULATED a dropped stream is a plain reason, not a raw partial body, and the way on finishes',windows,async t=>{
 // Promise: studio-recovery.failureMessage and native-diagnostics promise a plain reason without raw CLI output; the owner's Retry must work.
 const f=await faultLab(allSick('dropped'));t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused',r.alert+'\n'+f.log.join('\n'));
 plain(r.alert);
 assert.match(r.alert,/unknown/i);
 assert.match(r.alert,/saved/i);
 const again=await f.recover();
 assert.deepEqual(broken(again),[]);
 assert.equal(again.status,'awaiting_owner',again.alert);
 assert.deepEqual(again.missing,[]);
});

test('H028 SIMULATED a cut-off answer is a plain reason, not a raw partial body, and Retry finishes',windows,async t=>{
 // Promise: studio-recovery.failureMessage and native-diagnostics promise a plain reason without raw CLI output; the owner's Retry must work.
 const f=await faultLab(allSick('cutOff'));t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused',r.alert+'\n'+f.log.join('\n'));
 plain(r.alert);
 assert.match(r.alert,/STUCK|limit/);
 assert.match(r.alert,/saved/i);
 const again=await f.retry();
 assert.deepEqual(broken(again),[]);
 assert.equal(again.status,'awaiting_owner',again.alert);
 assert.deepEqual(again.missing,[]);
});

test('H029 SIMULATED a Tester that is wrong in two different ways is replaced, not stuck, and the owner gets a plain reason',windows,async t=>{
 // Promise: studio-recovery.failureMessage and native-diagnostics promise a plain reason without raw CLI output; the owner's Retry must work.
 const f=await faultLab({sick:{[CX]:differently('tester','noFiles','emptyTests'),[CL]:'usageLimit'},roles:team,task:onePage,fallback:true,waitMs:20000,maxCalls:60});t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused',r.alert+'\n'+f.log.join('\n'));
 plain(r.alert);
 assert.doesNotMatch(r.alert,/could not continue safely/);
 assert.match(r.alert,/Codex|Claude/);
 assert.match(r.alert,/saved/i);
 const again=await f.retry();
 assert.deepEqual(broken(again),[]);
 assert.equal(again.status,'awaiting_owner',again.alert);
 assert.deepEqual(again.missing,[]);
});

test('H030 SIMULATED a Reviewer that is wrong in two different ways is replaced, not stuck, and the owner gets a plain reason',windows,async t=>{
 // Promise: studio-recovery.failureMessage and native-diagnostics promise a plain reason without raw CLI output; the owner's Retry must work.
 const f=await faultLab({sick:{[CL]:differently('reviewer','reviewMissing','reviewsOldVersion')},roles:team,task:onePage,fallback:true,waitMs:20000,maxCalls:60});t.after(()=>f.close());
 const r=await f.run();
 assert.deepEqual(broken(r),[]);
 assert.equal(r.status,'paused',r.alert+'\n'+f.log.join('\n'));
 plain(r.alert);
 assert.doesNotMatch(r.alert,/could not continue safely/);
 assert.match(r.alert,/Claude Code/);
 assert.match(r.alert,/saved/i);
 const again=await f.retry();
 assert.deepEqual(broken(again),[]);
 assert.equal(again.status,'awaiting_owner',again.alert);
 assert.deepEqual(again.missing,[]);
});
