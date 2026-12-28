import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {hasVisibleText,shorten} from '../middleware/ai-validation.js';

// One entry per project folder says which AI tool is changing it. The entry is
// a small folder inside the project, because every tool can reach that and
// creating a folder either works or fails: two tools can never both get it.
// It holds its own .gitignore, so it never shows up as a change.
const entry='.devsquad-sign-out',unknown={id:null,who:'an unknown tool',task:'',since:null,app:null};
const words=(value,max)=>shorten(String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim(),max);

export function readSignOut(root){
 const dir=path.join(root,entry);
 let stat;try{stat=fs.lstatSync(dir);}catch(error){if(['ENOENT','ENOTDIR'].includes(error.code))return null;throw error;}
 // A damaged entry still means someone took the folder.
 if(!stat.isDirectory()||stat.isSymbolicLink())return {...unknown};
 try{
  const file=path.join(dir,'claim.json'),info=fs.lstatSync(file);
  if(!info.isFile()||info.size>4096)return {...unknown};
  const saved=JSON.parse(fs.readFileSync(file,'utf8'));
  if(typeof saved?.id!=='string'||!saved.id)return {...unknown};
  return {id:saved.id,who:words(saved.who,60)||unknown.who,task:words(saved.task,200),since:Number.isFinite(Date.parse(saved.since))?saved.since:null,app:typeof saved.app==='string'?saved.app.slice(0,100):null};
 }catch{return {...unknown};}
}

export function signOut(root,{who,task,id=randomUUID(),app=null}){
 const claim={id,who:words(who,60),task:words(task,200),since:new Date().toISOString(),app};
 if(!hasVisibleText(claim.who)||!hasVisibleText(claim.task))throw Error('Say who is working and on what.');
 const dir=path.join(root,entry);
 try{fs.mkdirSync(dir);}
 catch(error){if(error.code!=='EEXIST')throw error;return {ok:false,claim:readSignOut(root)||{...unknown}};}
 try{fs.writeFileSync(path.join(dir,'.gitignore'),'*\n');fs.writeFileSync(path.join(dir,'claim.json'),JSON.stringify(claim));}
 catch(error){clearEntry(root);throw error;}
 return {ok:true,claim};
}

// Only the ticket that took the folder can give it back.
export function signIn(root,id){
 const claim=readSignOut(root);
 if(!claim)return false;
 if(!claim.id||claim.id!==id)throw Error('That ticket does not match. This folder is signed out by '+describe(claim)+'.');
 clearEntry(root);return true;
}

// Removes an entry whoever made it. Callers decide whether that is allowed.
export function clearEntry(root){
 const dir=path.join(root,entry);
 let stat;try{stat=fs.lstatSync(dir);}catch{return;}
 if(stat.isSymbolicLink()||!stat.isDirectory())fs.unlinkSync(dir);
 else fs.rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:20});
}

export const describe=claim=>claim.who+(claim.task?' for "'+claim.task+'"':'')+(claim.since?' since '+new Date(claim.since).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'}):'');
