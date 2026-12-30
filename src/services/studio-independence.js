import fs from 'node:fs';
import {ApiError} from '../middleware/errors.js';
import {hashText} from './project-files.js';
import {provesNothing} from './studio-check-guard.js';
import {installedDependencyHash} from './studio-npm-runner.js';

// Two logins for Codex are still the same AI family, not independent reviewers.
export const workerFamily = id => id?.startsWith('codex-') ? 'codex' : id==='nemotron'?'nvidia':id;
export function independentRoles(roles) {
  if (workerFamily(roles.builder) === workerFamily(roles.tester))
    throw new ApiError(409, 'The Tester must be independent of the Builder, including its model family.');
  if (workerFamily(roles.tester) === workerFamily(roles.reviewer))
    throw new ApiError(409, 'The Reviewer must be independent of the Tester, including its model family.');
  return roles;
}

// A Reviewer may list a problem as a sentence or as fields such as file, problem and fix. Both count.
export function findingText(value){
 if(typeof value==='string')return value.trim();
 if(Array.isArray(value))return value.map(findingText).filter(Boolean).join(' ');
 if(!value||typeof value!=='object')return '';
 const known=['file','problem','issue','requirement'],keys=[...known.filter(k=>k in value),...Object.keys(value).filter(k=>!known.includes(k))];
 return keys.map(k=>[k,findingText(value[k])]).filter(([,text])=>text).map(([k,text])=>k.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/_/g,' ').toLowerCase().replace(/^./,c=>c.toUpperCase())+': '+text).join('\n');
}
// True when all that failed is the Tester's own file, because the file itself cannot be read as code.
// True when every check that failed was written by the Tester.
export function onlyTesterChecks(repo,run,provenance){
 const own=(provenance?.files||[]).map(f=>f.path),read=file=>{try{return repo.read(file,512000).toString('utf8');}catch{return '';}};
 const failed=(run.names||[]).filter(n=>n?.passed===false&&n.name).map(n=>n.name.slice(0,200));
 const has=(files,name)=>files.some(file=>read(file).includes(name)),others=repo.list().filter(file=>/\.test\.[cm]?js$/.test(file)&&!own.includes(file));
 return failed.length>0&&failed.every(name=>has(own,name)&&!has(others,name));
}
export function testFileBroken(failures,detail,provenance){
 const theirs=(provenance?.files||[]).map(f=>f.path),named=failures.map(f=>f.replace(/[\\/]+/g,'/').replace(/^\.\//,'').trim()),error=/\bSyntaxError\b/;
 const files=named.filter(name=>/\.test\.[cm]?js$/.test(name)&&!/\s/.test(name));
 return files.length>0&&files.every(name=>theirs.includes(name))&&named.every(name=>files.includes(name)||error.test(name)||/^Unexpected (?:token|identifier|end)|has already been declared|^Invalid or unexpected token/.test(name))&&error.test(failures.join('\n')+'\n'+(detail||''));
}
// True when every problem is marked for the Tester or names only the Tester's own test files as the place to change.
export function onlyTheirTests(findings,provenance){
 const theirs=(provenance?.files||[]).map(f=>f.path),test=/[\w./-]+\.test\.[cm]?js\b/g;
 return findings.length>0&&findings.every(value=>{
  if(/^\s*\W{0,2}tester\s*:/i.test(typeof value==='string'?value:'')||[value?.for,value?.owner,value?.who].some(who=>typeof who==='string'&&/^\s*(?:the )?tester\s*$/i.test(who)))return true;
  const place=typeof value?.file==='string'?value.file:typeof value==='string'?value.split(/[:\s]/,1)[0]:'',names=place.match(test)||[];
  return names.length>0&&!place.replace(test,'').match(/\w/)&&names.every(name=>theirs.includes(name.replace(/^\.\//,'')));
 });
}

export function assertIndependentPhase(studio, job, phase, agent) {
  if (job.state.executionMode === 'builder-only' || phase === 'builder') return;
  const events=studio.detail(job.id).events;
  // A follow-up or a new build starts from finished work, so earlier builders no longer count.
  const boundary=events.findLastIndex(e=>e.kind==='followup_origin'||e.kind==='retry_started'&&e.content?.mode==='new');
  const builders = events.slice(boundary+1)
    .filter(e => ['build_saved', 'builder_only_saved'].includes(e.kind)).map(e => e.agent);
  if (phase === 'tester' && [...builders, job.state.roles.builder].some(a => workerFamily(a) === workerFamily(agent)))
    throw new ApiError(409, 'The Tester cannot independently test work built by the same worker or model family.');
  if (phase === 'reviewer' && [...job.state.authors, job.state.testProvenance?.tester].some(a => a && workerFamily(a) === workerFamily(agent)))
    throw new ApiError(409, 'An author or Tester cannot review the same step, including through another profile.');
}

// Every AI that built this work, so that a former Tester who became Builder is found too.
export function builderFamilies(studio, job) {
  const events=studio.detail(job.id).events;
  const boundary=events.findLastIndex(e=>e.kind==='followup_origin'||e.kind==='retry_started'&&e.content?.mode==='new');
  return new Set([...events.slice(boundary+1).filter(e=>['build_saved','builder_only_saved'].includes(e.kind)).map(e=>e.agent),job.state.roles.builder].map(workerFamily));
}

export function independentTestFiles(repo, files, tester, executionId, prior=null, {builders=null}={}) {
  // After a repair the same Tester may keep its own tests. They run again on
  // the new code, so they must still be exactly the files it wrote.
  const own=!!prior && workerFamily(prior.tester)===workerFamily(tester); // two logins, one AI
  // Whoever wrote these tests first stays on record, however often they are handed on.
  const writers=[...new Set([...(prior?.writers||[]),...(prior?.tester?[prior.tester]:[])])],builtByWriter=!!builders&&writers.some(name=>builders.has(workerFamily(name))),handedOn=own&&prior.writers?.length?{writers:prior.writers}:{};
  if (!files.length && own && prior.files?.length) {
    const saved=new Map(repo.fileHashes());
    if (prior.files.every(f=>saved.get(f.path)===f.hash) && !(handedOn.writers&&builtByWriter)) return {tester, executionId, files:prior.files, ...handedOn};
  }
  if (!files.length) throw new ApiError(409, 'The Tester supplied no independent tests. Builder-authored tests cannot satisfy this gate.');
  if (files.some(f => !/\.test\.[cm]?js$/.test(f.path)))
    throw new ApiError(409, 'The tester may add independent test files, not change the implementation');
  if (files.every(f => provesNothing(f.content))) throw new ApiError(409, 'None of the tests in '+files.map(f=>f.path).join(', ')+' can fail: they are empty, stop before the check, hide the failure or compare a value with itself. Write checks that fail when the app is wrong.');
  // A new Tester may read the tests of an earlier independent Tester, agree and hand the
  // whole files in again. Neither of them built the work, so those tests are not the Builder's.
  const adopted = !own && !!prior?.files?.length && !!builders && !builtByWriter && !builders.has(workerFamily(tester));
  const changed = repo.changes(files).filter(f => f.before !== f.after || (own&&!(handedOn.writers&&builtByWriter) || adopted) && prior.files.some(old=>old.path===f.path&&old.hash===f.after));
  if (!changed.length) throw new ApiError(409, 'The Tester supplied no new or changed independent tests. Unchanged Builder tests are insufficient.');
  return {tester, executionId, files: changed.map(f => ({path:f.path, hash:f.after})), ...(adopted&&changed.some(f=>f.before===f.after)?{writers}:handedOn)};
}

// Recheck the evidence at acceptance as well as during execution. A model's
// written claim that it tested something is never sufficient evidence.
export function hasIndependentTests(studio, job, repo, {verifyDependencies=false}={}) {
  const t=job.state.tests, p=job.state.testProvenance;
  if (!t?.executed || !t.passed || !Number.isSafeInteger(t.count) || t.count<1 || (t.failed??0)!==0 || (t.skipped??0)>=t.count || t.independent !== true || !p?.files?.length ||
      t.testExecutionId !== p.executionId || t.testedRevisionHash !== repo.fingerprint() ||
      workerFamily(p.tester) === workerFamily(job.state.roles.builder) ||
      workerFamily(p.tester) === workerFamily(job.state.roles.reviewer)) return false;
  const execution=studio.executions.list(job.id).find(e=>e.id===p.executionId);
  if (!execution || execution.agent!==p.tester || execution.phase!=='tester' || execution.status!=='completed') return false;
  if(job.state.methodEvidence&&t.methodEvidenceHash!==hashText(JSON.stringify(job.state.methodEvidence)))return false;
  const command=job.state.runApproval?.testCommand;
  if(command!==undefined&&studio.projectTestCommand(job.project_id)!==command)return false;
  if(command){
    const suite=t.projectSuite;
    if(suite?.command?.join(' ')!==command||suite.executed!==true||suite.passed!==true||suite.exitCode!==0||
      suite.revisionHash!==t.testedRevisionHash||t.revisionHash!==t.testedRevisionHash||
      typeof suite.dependencyHash!=='string'||suite.dependencyHash!==t.dependencyHash)return false;
    if(verifyDependencies){
      try{if(installedDependencyHash(repo.root)!==suite.dependencyHash)return false;}catch{return false;}
    }
  }
  return p.files.every(f=>fs.existsSync(repo.resolve(f.path)) && hashText(fs.readFileSync(repo.resolve(f.path),'utf8'))===f.hash);
}
