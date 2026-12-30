import fs from 'node:fs';import path from 'node:path';import {createHash,randomUUID} from 'node:crypto';import {ApiError} from '../middleware/errors.js';
import {managedRootState} from './managed-workspace-root.js';
export const hashText=text=>createHash('sha256').update(text).digest('hex');
const fileHash=file=>{const h=createHash('sha256'),fd=fs.openSync(file,'r'),chunk=Buffer.alloc(524288);try{let n;while((n=fs.readSync(fd,chunk,0,chunk.length,null)))h.update(chunk.subarray(0,n));return h.digest('hex');}finally{fs.closeSync(fd);}};
// Said without the full path, which is removed from messages before the workers read them.
const whyReserved=relative=>{
 const name=relative.split('/').find(privateName)||'',word=/credential|secret|token|password/i.exec(name)?.[0];
 if(/^(node_modules|vendor|dist|build|coverage|backups|data)$/i.test(name))return ' The folder name "'+name+'" is kept for generated or stored data and is never saved with the project. Use a folder such as public, assets or src.';
 if(word)return ' Names that contain "'+word+'" are kept for secrets.';
 if(name.startsWith('.'))return ' Names that start with a dot are kept for settings.';
 return '';
};
const privateName=name=>name.startsWith('.')||/^webhook-out\.json$/i.test(name)||/^(node_modules|vendor|dist|build|coverage|backups|data)$/i.test(name)||/credential|secret|token|password/i.test(name)||/\.(pem|key|pfx|p12|sqlite|db)(-|$)/i.test(name);
// A file with a second name elsewhere could reach outside the project, so it is left out like any other link.
const sharedFile=file=>{try{return fs.lstatSync(file).nlink>1;}catch(error){if(error.code==='ENOENT')return true;throw error;}};
// Another program, such as a virus scanner, can hold a file for a moment.
export function replaceFile(from,to){for(let tries=0;;tries++){try{return fs.renameSync(from,to);}catch(error){if(tries>=10||!['EPERM','EACCES','EBUSY'].includes(error.code))throw error;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20);}}}
// All paths are relative to one pinned folder. Neither links nor secret files
// can be supplied to a model or written by a returned patch.
// Notes a worker may add to a file it returns. They change nothing, so they are dropped.
const fileNotes=new Set(['provides','purpose','description','step','summary','language','reason','notes']);
export function plainFiles(files){
 return files.map(f=>f&&typeof f==='object'&&!Array.isArray(f)?Object.fromEntries(Object.entries(f).filter(([key])=>!fileNotes.has(key))):f);
}
function unusableFile(f){
 if(!f||typeof f!=='object'||Array.isArray(f))return 'is not a file';
 if(typeof f.path!=='string'||!f.path.trim())return 'has no path';
 if(typeof f.content!=='string')return 'has no content text';
 if(f.content.includes('\0'))return 'contains unreadable zero bytes';
 const extra=Object.keys(f).filter(key=>key!=='path'&&key!=='content');
 return extra.length?'has a field that is not allowed ('+extra.slice(0,4).join(', ').slice(0,80)+')':null;
}
export class ProjectFiles {
 constructor(root){this.root=fs.realpathSync(root);if(!fs.statSync(this.root).isDirectory())throw new ApiError(400,'Select an existing project folder');}
 resolve(relative){if(typeof relative!=='string'||relative.length>240||relative.includes('\\')||relative.includes(':')||relative.includes('\0')||path.isAbsolute(relative)||relative.split('/').some(x=>!x||x==='..'||x==='.'||privateName(x)||/[. ]$/.test(x)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(x)))throw new ApiError(403,'A worker tried to use a private file or leave the selected project'+(typeof relative==='string'&&/^[\w./ -]{1,120}$/.test(relative)&&!relative.includes('..')?'. The name '+relative+' is reserved for private files; use another name.'+whyReserved(relative):''));let same=false;try{same=fs.realpathSync(this.root)===this.root&&!fs.lstatSync(this.root).isSymbolicLink();}catch(error){if(!['ENOENT','ENOTDIR'].includes(error.code))throw error;}if(!same)throw new ApiError(403,'Selected project folder changed');let p=this.root;for(const bit of relative.split('/')){p=path.join(p,bit);try{const stat=fs.lstatSync(p);if(stat.isSymbolicLink()||stat.isFile()&&stat.nlink>1)throw new ApiError(403,'Project links cannot be followed');}catch(error){if(error.code!=='ENOENT')throw error;}}return p;}
 list(){const files=[];const visit=(dir,relative='')=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true})){if(privateName(entry.name)||entry.isSymbolicLink())continue;const rel=relative+entry.name;if(entry.isDirectory())visit(path.join(dir,entry.name),rel+'/');else if(entry.isFile()&&!sharedFile(path.join(dir,entry.name)))files.push(rel);if(files.length>10000)throw new ApiError(413,'Project file list is too large; choose a smaller project folder');}};visit(this.root);return files.sort();}
 // Open and recheck the file identity after resolving all ancestors. Read only
 // from that handle, with a fixed allocation even if another process appends.
 read(relative,maxBytes){
  let fd;
  try{
   const file=this.resolve(relative);
   const before=fs.lstatSync(file,{bigint:true});
   if(!before.isFile()||before.nlink!==1n)throw new ApiError(403,'Only regular project files can be read.');
   fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
   const opened=fs.fstatSync(fd,{bigint:true}),current=fs.lstatSync(this.resolve(relative),{bigint:true});
   if(!opened.isFile()||opened.nlink!==1n||current.nlink!==1n||opened.dev!==before.dev||opened.ino!==before.ino||opened.dev!==current.dev||opened.ino!==current.ino)throw new ApiError(403,'Project file changed while opening.');
   if(opened.size>BigInt(maxBytes))throw new ApiError(413,'Project file exceeds the safe read limit.');
   const body=Buffer.alloc(Number(opened.size)+1);
   let length=0,read;
   while(length<body.length&&(read=fs.readSync(fd,body,length,body.length-length,null)))length+=read;
   if(length===body.length)throw new ApiError(409,'Project file changed while reading.');
   return body.subarray(0,length);
  }catch(error){
   if(error.code==='ENOENT'||error.code==='ENOTDIR')throw new ApiError(404,'Project file not found.');
   throw error;
  }finally{if(fd!==undefined)fs.closeSync(fd);}
 }
 snapshot(maxBytes=14000){const result=[];let bytes=0,truncated=false,managed=managedRootState(this.root);for(const file of this.list()){if(file.startsWith('references/'))continue;if(managed&&/^AGENTS(?:\.override)?\.md$/i.test(path.basename(file)))continue;if(!/\.(?:[cm]?js|jsx|tsx?|json|md|txt|html|css|py|go|rs|yml|yaml)$/i.test(file))continue;const p=this.resolve(file);if(fs.statSync(p).size>maxBytes){truncated=true;continue;}const content=fs.readFileSync(p,'utf8');if(bytes+Buffer.byteLength(content)>maxBytes){truncated=true;continue;}bytes+=Buffer.byteLength(content);result.push({path:file,content});}return {files:result,truncated};}
 fileHashes(omitPath){return this.list().filter(p=>p!==omitPath).map(p=>[p,fileHash(this.resolve(p))]);}
 fingerprint(omitPath){return hashText(JSON.stringify(this.fileHashes(omitPath)));}
 changes(files){if(!Array.isArray(files)||files.length>40)throw new ApiError(422,'Worker patch must be a file list');const seen=new Set();let bytes=0;return files.map((f,i)=>{const why=unusableFile(f);if(why)throw Object.assign(new ApiError(422,'Worker returned an invalid file: '+(typeof f?.path==='string'&&f.path?f.path.slice(0,200):'number '+(i+1)+' in the list')+' '+why+'. Each file needs exactly path and content, both plain text.'),{badReply:true});if(managedRootState(this.root)&&/^AGENTS(?:\.override)?\.md$/i.test(path.basename(f.path)))throw new ApiError(403,'Managed security instructions cannot be changed by a worker');const target=this.resolve(f.path),key=f.path.toLowerCase();if(seen.has(key))throw new ApiError(422,'Worker repeated a file path');seen.add(key);bytes+=Buffer.byteLength(f.content);if(bytes>256000)throw new ApiError(422,'Patch is too large');const previous=fs.existsSync(target)?fs.readFileSync(target,'utf8'):null;return {path:f.path,target,previous,content:f.content,before:previous===null?null:hashText(previous),after:hashText(f.content)};});}
 apply(change){const target=this.resolve(change.path);const current=fs.existsSync(target)?fileHash(target):null;if(current!==change.before)throw new ApiError(409,'A project file changed since the worker read it; earlier work was preserved');fs.mkdirSync(path.dirname(target),{recursive:true});
  if(current!==null)fs.accessSync(target,fs.constants.W_OK);
  // The new text goes into a hidden file first, so a full disk or a crash never
  // leaves the real file empty or half written.
  const next=path.join(path.dirname(target),'.devsquad-'+randomUUID()+'.tmp');let fd;
  try{
   fd=fs.openSync(next,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|(fs.constants.O_NOFOLLOW||0),current===null?0o600:fs.statSync(target).mode&0o777);
   fs.writeFileSync(fd,change.content);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
   this.resolve(change.path);
   if((fs.existsSync(target)?fileHash(target):null)!==change.before)throw new ApiError(409,'A project file changed since the worker read it; earlier work was preserved');
   replaceFile(next,target);
  }catch(error){if(fd!==undefined)fs.closeSync(fd);fs.rmSync(next,{force:true});throw error;}
 }
 // Puts back what apply() replaced, unless the file has changed again since.
 undo(change){
  if(change.previous!==null)return this.apply({path:change.path,content:change.previous,before:change.after,after:change.before});
  const target=this.resolve(change.path);
  if(!fs.existsSync(target))return;
  if(fileHash(target)!==change.after)throw new ApiError(409,'The file changed again after it was saved.');
  fs.rmSync(target);
 }
}
