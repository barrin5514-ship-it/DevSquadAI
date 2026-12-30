import fs from 'node:fs';
import path from 'node:path';

const waitMs=3000,marker='DEVSQUAD_START:';

// Only a plain "node file.js" start script is checked. Anything else is left alone.
export function startEntry(root){
 let manifest;
 try{manifest=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));}catch{return null;}
 const entry=/^node\s+(?:\.[\\/])?([\w./-]+\.[cm]?js)$/.exec(String(manifest?.scripts?.start||'').trim())?.[1];
 if(!entry||entry.split('/').includes('..')||path.isAbsolute(entry)||!fs.existsSync(path.join(root,entry)))return null;
 return entry;
}

// Loads the real entry file the way "npm start" would. Still running after a
// few seconds, or finishing normally, both count as started.
const script=`
const path=require('node:path'),{pathToFileURL}=require('node:url');
const file=path.resolve(process.argv[1]);process.argv[1]=file;process.env.PORT='0';
const say=v=>require('node:fs').writeSync(1,'\\n${marker}'+JSON.stringify(v)+'\\n');
const fail=e=>{say({ok:false,code:String(e&&e.code||''),message:String(e&&e.message||e).slice(0,400)});process.exit(1);};
process.on('uncaughtException',fail);process.on('unhandledRejection',fail);
setTimeout(()=>{say({ok:true});process.exit(0);},${waitMs});
import(pathToFileURL(file).href).catch(fail);
`;
// The sandbox forbids looking up parent folders, so links are not resolved (as for tests).
export const startCheckArgs=entry=>['--preserve-symlinks','--preserve-symlinks-main','-e',script,entry];

export function startCheckResult({exit,stdout}){
 const line=String(stdout||'').split(/\r?\n/).findLast(text=>text.startsWith(marker));
 let value=null;try{value=JSON.parse(line.slice(marker.length));}catch{}
 if(value?.ok&&exit===0)return {status:'passed',message:'The app started.'};
 if(!value||value.ok)return exit===0?{status:'passed',message:'The app ran and finished normally.'}:{status:'unchecked',message:'The start check gave no clear result.'};
 // The sandbox blocks some networking, and packages are not installed for it.
 const blocked=['EACCES','EPERM','EADDRINUSE','ENOTFOUND','ETIMEDOUT','ECONNREFUSED','ERR_ACCESS_DENIED'].includes(value.code);
 const missingPackage=/^Cannot find (?:package|module) '(?![./\\]|[A-Za-z]:|file:)/.test(value.message);
 if(blocked||missingPackage)return {status:'unchecked',message:'The start check could not run fully in the isolated copy.'};
 return {status:'failed',message:'The app did not start: '+value.message.split(/\r?\n/)[0]};
}
