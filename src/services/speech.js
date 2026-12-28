// Turns a recording into text on this PC with a separately installed copy of Whisper.
// The recording is passed straight to the program: it is never saved, logged or sent anywhere.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {ApiError} from '../middleware/errors.js';

const MODEL='ggml-small.en-q5_1.bin',PROGRAM='whisper/Release/whisper-cli.exe';
const RATE=16000,HEADER=44,QUIET=120;
export const MAX_RECORDING=6*1024*1024; // A little over three minutes.
const KEEP=['SystemRoot','WINDIR','PATH','TEMP','TMP'];
const NOTHING='No speech was heard. Check that the right microphone is on, then try again.';

// Whisper invents phrases when it is given silence, so silence is caught here first.
function loudest(sound){
 let top=0;
 for(let at=HEADER;at+3200<=sound.length;at+=3200){let sum=0;for(let i=at;i<at+3200;i+=2)sum+=sound.readInt16LE(i)**2;top=Math.max(top,Math.sqrt(sum/1600));}
 return top;
}
export class Speech{
 constructor(folder,{command,env={},limitMs=120000}={}){Object.assign(this,{folder,env,limitMs,busy:false});this.command=command||[path.join(folder,PROGRAM)];}
 ready(){return !!this.folder&&[PROGRAM,MODEL].every(file=>fs.existsSync(path.join(this.folder,file)));}
 async text(sound,signal){
  if(!this.ready())throw new ApiError(409,'The microphone is not set up on this computer.');
  if(!Buffer.isBuffer(sound)||sound.length<HEADER||sound.toString('latin1',0,4)!=='RIFF'||sound.toString('latin1',8,16)!=='WAVEfmt '||sound.readUInt16LE(20)!==1||sound.readUInt16LE(22)!==1||sound.readUInt32LE(24)!==RATE||sound.readUInt16LE(34)!==16)throw new ApiError(400,'That recording could not be read.');
  if(loudest(sound)<QUIET)throw new ApiError(422,NOTHING);
  if(this.busy)throw new ApiError(409,'Another recording is still being written down. Try again in a moment.');
  this.busy=true;
  try{
   const raw=await this.run(sound,signal),text=raw.replace(/\[[^\]]*\]/g,' ').replace(/\s+/g,' ').trim();
   if(!/[\p{L}\p{N}]/u.test(text)||/^\([^)]*\)$/.test(text))throw new ApiError(422,NOTHING);
   return text;
  }finally{this.busy=false;}
 }
 run(sound,signal){return new Promise((resolve,reject)=>{
  const fail=()=>reject(new ApiError(502,'The recording could not be written down. Close some programs, then try again.'));
  const env={...Object.fromEntries(KEEP.filter(key=>process.env[key]).map(key=>[key,process.env[key]])),...this.env},threads=Math.max(2,Math.min(8,Math.floor(os.cpus().length/2)));
  const child=spawn(this.command[0],[...this.command.slice(1),'-m',path.join(this.folder,MODEL),'-f','-','-otxt','-nt','-np','-t',String(threads)],{cwd:this.folder,env,windowsHide:true,shell:false,signal:AbortSignal.any([signal,AbortSignal.timeout(this.limitMs)]),stdio:['pipe','pipe','ignore']}),parts=[];
  child.stdout.on('data',part=>parts.push(part));child.stdin.on('error',()=>{});child.once('error',fail);
  child.once('close',code=>code===0?resolve(Buffer.concat(parts).toString('utf8')):fail());
  child.stdin.end(sound);
 });}
}
