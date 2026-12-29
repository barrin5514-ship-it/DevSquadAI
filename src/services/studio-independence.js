import fs from 'node:fs';
import {ApiError} from '../middleware/errors.js';
import {hashText} from './project-files.js';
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

export function independentTestFiles(repo, files, tester, executionId, prior=null) {
  // After a repair the same Tester may keep its own tests. They run again on
  // the new code, so they must still be exactly the files it wrote.
  const own=!!prior && workerFamily(prior.tester)===workerFamily(tester); // two logins, one AI
  if (!files.length && own && prior.files?.length) {
    const saved=new Map(repo.fileHashes());
    if (prior.files.every(f=>saved.get(f.path)===f.hash)) return {tester, executionId, files:prior.files};
  }
  if (!files.length) throw new ApiError(409, 'The Tester supplied no independent tests. Builder-authored tests cannot satisfy this gate.');
  if (files.some(f => !/\.test\.[cm]?js$/.test(f.path)))
    throw new ApiError(409, 'The tester may add independent test files, not change the implementation');
  const changed = repo.changes(files).filter(f => f.before !== f.after || own && prior.files.some(old=>old.path===f.path&&old.hash===f.after));
  if (!changed.length) throw new ApiError(409, 'The Tester supplied no new or changed independent tests. Unchanged Builder tests are insufficient.');
  return {tester, executionId, files: changed.map(f => ({path:f.path, hash:f.after}))};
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
