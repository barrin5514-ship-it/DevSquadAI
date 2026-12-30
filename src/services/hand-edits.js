import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {hashText} from './project-files.js';
import {safeWorkspaceContent} from './workspace-inspection.js';
import {resumePlan} from './studio-recovery.js';

// Files the owner changed outside Dev Squad after the team approved them.
const latest=(studio,id)=>new Map(studio.db.prepare('SELECT relative_path,next_hash,next_content FROM studio_revisions WHERE chat_id=? ORDER BY rowid').all(id).map(r=>[r.relative_path,r]));
const names=files=>files.map(f=>f.path+' ('+f.change+')');

export function handEdits(studio,job){
 // The owner kept editing while a check was running or paused.
 if(job.state.handEdits&&['paused','stopped'].includes(job.status)&&!studio.lock(job.id)){
  const {changedFiles,complete}=resumePlan(studio,job);
  return changedFiles?.length?{files:changedFiles.map(({path,change})=>({path,change})),complete:!!complete}:null;
 }
 const approved=job.state.review?.artifactHash;
 if(job.status!=='awaiting_owner'||!approved)return null;
 const current=studio.root(job.project_id).fileHashes();
 if(hashText(JSON.stringify(current))===approved)return null;
 // Work approved before this list was saved can only name files the team wrote.
 const saved=job.state.reviewedFiles,complete=Array.isArray(saved)&&hashText(JSON.stringify(saved))===approved;
 const gone=job.state.removedByHand||[],before=new Map(complete?saved:[...latest(studio,job.id)].filter(([path])=>!gone.includes(path)).map(([path,row])=>[path,row.next_hash])),after=new Map(current);
 const paths=complete?new Set([...before.keys(),...after.keys()]):before.keys();
 const files=[...paths].sort().filter(path=>before.get(path)!==after.get(path)).map(path=>({path,change:!before.has(path)?'added':!after.has(path)?'removed':'modified'}));
 return {files,complete};
}

// For showing the chat. A busy file must not stop it from opening; Accept and the
// check itself read the files again and report any problem.
export function seenHandEdits(studio,job){try{return handEdits(studio,job);}catch{return null;}}

// Adds the owner's versions to the project history, so Undo and a later Retry
// treat them as saved work instead of as an unexplained change.
export function recordHandEdits(studio,job,edits,at){
 const repo=studio.root(job.project_id),known=latest(studio,job.id),hashes=new Map(repo.fileHashes()),removed=new Set(job.state.removedByHand||[]);
 for(const {path,change} of edits.files){
  if(change==='removed'){removed.add(path);continue;}
  removed.delete(path);const old=known.get(path);
  if(change==='modified'&&!old)continue; // Its earlier content was never in this history.
  const content=fs.readFileSync(repo.resolve(path),'utf8'),hash=hashText(content);
  if(hash!==hashes.get(path))continue; // Not a text file.
  safeWorkspaceContent(studio,{path,content});
  studio.db.prepare('INSERT INTO studio_revisions VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(),job.id,path,change==='added'?null:old.next_content,content,change==='added'?null:old.next_hash,hash,at);
 }
 // A second round still names the files from the first one.
 const earlier=(job.state.handEdits?.files||[]).filter(name=>!edits.files.some(f=>name.startsWith(f.path+' ('))),all=[...names(edits.files),...earlier];
 return {removedByHand:[...removed],handEdits:{files:all.slice(0,40),complete:edits.complete&&job.state.handEdits?.complete!==false&&all.length<=40}};
}

export const handEditNote=(edits,phase)=>({...edits,note:'The team approved an earlier version. The owner then changed '+(edits.files.length?'these files':'some files')+' outside Dev Squad'+(edits.complete?'.':', and there may be others.')+(phase==='builder'?' Build on the owner\'s version and keep what it was meant to do. Change it only where the listed problem needs it, and say so in your report.':phase==='tester'?' Test what the change affects. Update an earlier test only where the change was clearly meant to alter that behavior. If the change broke something, let the test fail.':' Do not assume the change is right. Check that it fits the request and that the tests cover it.')});
