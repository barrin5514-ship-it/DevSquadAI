import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

// Runs a project's own server so the owner can try it. It works on a copy, so
// trying it never changes the project, and Node limits it to that copy: no
// other files and no other programs. It gets none of Dev Squad's settings or
// keys. This contains ordinary mistakes; it is not a sandbox for hostile code.
const preload=`const net=require('node:net'),listen=net.Server.prototype.listen,port=Number(process.env.PORT);let first=true;
net.Server.prototype.listen=function(...args){
 const pipe=typeof args[0]==='string'&&!/^\\d+$/.test(args[0])||args[0]&&typeof args[0]==='object'&&args[0].port===undefined;
 if(!first||pipe)return listen.apply(this,args);
 first=false;const done=args.findLast(value=>typeof value==='function');
 return listen.call(this,{port,host:'127.0.0.1'},...(done?[done]:[]));
};`;
const freePort=async()=>{const probe=net.createServer().listen(0,'127.0.0.1');await once(probe,'listening');const {port}=probe.address();await new Promise(done=>probe.close(done));return port;};
const answers=port=>new Promise(done=>{const socket=net.connect(port,'127.0.0.1');socket.once('connect',()=>{socket.destroy();done(true);});socket.once('error',()=>done(false));});

export async function runApp(project,entry,{waitMs=15000}={}){
 const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'devsquad-app-'))),copy=path.join(home,'app'),hook=path.join(home,'port.cjs');
 const clear=()=>fs.rm(home,{recursive:true,force:true,maxRetries:20,retryDelay:200},()=>{});
 let child=null,output='';
 try{
  fs.mkdirSync(copy);fs.writeFileSync(hook,preload);
  for(const file of project.list()){const target=path.join(copy,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,project.read(file,20000000));}
  const reads=[copy,hook],packages=path.join(project.root,'node_modules');
  if(fs.existsSync(packages)){fs.symlinkSync(fs.realpathSync(packages),path.join(copy,'node_modules'),'junction');reads.push(fs.realpathSync(packages));}
  const port=await freePort(),env={PORT:String(port),TEMP:copy,TMP:copy};
  for(const name of ['SystemRoot','PATH','TZ','LANG'])if(process.env[name])env[name]=process.env[name];
  child=spawn(process.execPath,['--permission','--allow-net',...reads.map(item=>'--allow-fs-read='+item),'--allow-fs-write='+copy,'--require',hook,entry],{cwd:copy,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
  const collect=part=>{output=(output+part).slice(-8000);};child.stdout.on('data',collect);child.stderr.on('data',collect);
  let ended=false;child.once('error',()=>{ended=true;});child.once('exit',()=>{ended=true;});child.once('close',clear);
  const until=Date.now()+waitMs;
  while(!await answers(port)){
   if(ended||Date.now()>until){
    const reason=output.split(/\r?\n/).find(line=>/^\s*(?:\w*Error\b|Uncaught)/.test(line))?.trim().slice(0,300);
    throw Object.assign(Error(ended?'The app stopped while starting.'+(reason?' '+reason:''):'The app did not answer within '+Math.round(waitMs/1000)+' seconds.'),{appFailed:true});
   }
   await new Promise(done=>setTimeout(done,100));
  }
  return {url:'http://127.0.0.1:'+port,running:()=>!ended,stop:()=>{child.kill();}};
 }catch(error){if(child&&child.exitCode===null&&child.pid)child.kill();else clear();throw error;}
}
