import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {ApiError} from '../middleware/errors.js';
import {readSignOut} from './sign-out.js';

// Code is only read when Dev Squad starts, so files changed later do nothing
// until a restart. This notices that and says so. Page files under
// src/dashboard are read on every visit, so they never need a restart.
export const RESTART_CODE=75; // scripts/start.js starts Dev Squad again on this exit code.
const home=fileURLToPath(new URL('../../',import.meta.url));

export function codeOnDisk(root=home){
 const hash=createHash('sha256'),src=path.join(root,'src'),names=[];
 const walk=dir=>{for(const item of fs.readdirSync(dir,{withFileTypes:true})){
  const file=path.join(dir,item.name);
  if(item.isDirectory()){if(file!==path.join(src,'dashboard'))walk(file);}
  else if(/\.(js|cjs|mjs|json)$/.test(item.name))names.push(file);
 }};
 walk(src);
 for(const file of names.sort())hash.update(path.relative(src,file)+'\0').update(fs.readFileSync(file)).update('\0');
 return hash.digest('hex');
}

// Loads the new code in a separate process first, so a broken update cannot
// take down the version that is still working.
export const loads=(root=home)=>new Promise(resolve=>execFile(process.execPath,['--input-type=module','-e','await import('+JSON.stringify(pathToFileURL(path.join(root,'src','app.js')).href)+')'],{cwd:root,timeout:30000,windowsHide:true},error=>resolve(!error)));

export class UpdateCheck{
 constructor({root=home,busy=()=>false,restart=null,check=loads}={}){Object.assign(this,{root,busy,restart,check,runId:randomUUID(),started:codeOnDisk(root),restarting:false});}
 status(){
  let older=false;try{older=codeOnDisk(this.root)!==this.started;}catch{/* A file is being replaced right now. The next look settles it. */}
  let changing=true;try{changing=!!readSignOut(this.root);}catch{/* Unreadable counts as taken. */}
  return {runId:this.runId,older,changing,canRestart:!!this.restart};
 }
 ready(){
  const now=this.status();
  if(!this.restart)throw new ApiError(409,'Close the Dev Squad window, then open it again from your desktop.');
  if(this.restarting)throw new ApiError(409,'Dev Squad is already restarting.');
  if(now.changing)throw new ApiError(409,'Someone is still working on the update. Try again when they are done.');
  if(this.busy())throw new ApiError(409,'Dev Squad is busy with a build or a reply. Try again when it is done, so nothing gets cut off.');
 }
 async begin(){
  this.ready();this.restarting=true;
  try{
   const good=await this.check(this.root);
   this.restarting=false;this.ready();
   if(!good)throw new ApiError(409,'The newer version does not start properly, so Dev Squad stayed on the one that works.');
   this.restarting=true;
  }catch(error){this.restarting=false;throw error;}
  return {runId:this.runId,restarting:true};
 }
}
