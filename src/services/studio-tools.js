import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {ApiError} from '../middleware/errors.js';

const commands={
 npm:[['install','--ignore-scripts'],['ci','--ignore-scripts'],['run','build'],['run','test'],['test'],['ls','--depth=0']],
 npx:[['vite','build'],['tsc','--noEmit'],['playwright','test']],
 node:[['--version']],
 git:[['status','--short']],
};
const packageName=new RegExp("^[a-z0-9@][a-z0-9@._/-]*(?:@[a-z0-9.^~-]+)?$","i");const allowed=(command,args)=>!!commands[command]?.some(entry=>entry.length===args.length&&entry.every((value,index)=>value===args[index]))||(command==='npm'&&args[0]==='install'&&args[1]==='--ignore-scripts'&&args.length>=3&&args.length<=6&&args.slice(2).every(value=>packageName.test(value)));
export class StudioTools {
 constructor(studio,{spawnImpl=spawn,timeoutMs=300000,maxOutputBytes=262144}={}){this.studio=studio;this.spawn=spawnImpl;this.timeoutMs=timeoutMs;this.maxOutputBytes=maxOutputBytes;}
 status(projectId){const project=this.studio.team.store.project(projectId),root=this.studio.root(projectId).root,hasPackage=fs.existsSync(path.join(root,'package.json')),hasLock=fs.existsSync(path.join(root,'package-lock.json'));return {projectId,root,packageJson:hasPackage,lockfile:hasLock,toolchain:hasPackage?(hasLock?'locked':'unlocked'):'none',commands:[...Object.entries(commands).flatMap(([command,entries])=>entries.map(args=>[command,...args].join(' '))),'npm install --ignore-scripts <trusted-package>']};}
 async run(projectId,body={}){
  this.studio.team.fields(body,['approvedBy','confirm','command','args','timeoutMs'],['approvedBy','confirm','command','args']);
  if(body.approvedBy!=='owner'||body.confirm!==true)throw new ApiError(403,'Owner approval is required to run a project tool.');
  const command=String(body.command||''),args=Array.isArray(body.args)?body.args.map(String):[];
  if(!allowed(command,args))throw new ApiError(400,'That project tool command is not on the approved allowlist.');
  const project=this.studio.team.store.project(projectId),root=this.studio.root(projectId).root;
  if(!fs.existsSync(path.join(root,'package.json'))&&command!=='git'&&command!=='node')throw new ApiError(409,'This project has no package.json to run the requested tool.');
  const timeoutMs=Math.max(1000,Math.min(Number(body.timeoutMs)||this.timeoutMs,600000));
  return await new Promise((resolve,reject)=>{
   const child=this.spawn(command,args,{cwd:root,shell:false,windowsHide:true,env:{SystemRoot:process.env.SystemRoot||'C:\\Windows',PATH:process.env.PATH||'',TEMP:process.env.TEMP||'',TMP:process.env.TMP||'',},stdio:['ignore','pipe','pipe']});
   const output=[];let bytes=0,timedOut=false;const consume=(stream,kind)=>stream.on('data',chunk=>{if(bytes>=this.maxOutputBytes)return;const part=chunk.subarray(0,Math.max(0,this.maxOutputBytes-bytes));bytes+=part.length;output.push({kind,text:part.toString('utf8')});});
   consume(child.stdout,'stdout');consume(child.stderr,'stderr');const timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL');},timeoutMs);timer.unref?.();
   child.on('error',error=>{clearTimeout(timer);reject(new ApiError(500,'The project tool could not start: '+error.message));});
   child.on('close',code=>{clearTimeout(timer);resolve({projectId,command:[command,...args],cwd:root,exit:code,timedOut,output,outputBytes:bytes,truncated:bytes>=this.maxOutputBytes,status:timedOut?'timed_out':code===0?'passed':'failed'});});
  });
 }
}
