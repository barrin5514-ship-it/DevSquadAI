// Pictures for the Ask page, drawn on this PC by a separately installed copy of ComfyUI.
// Dev Squad starts it when a picture is asked for and closes it afterwards. It reads the
// installed models and writes only to Dev Squad's own pictures folder.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {randomInt,randomUUID} from 'node:crypto';
import {ApiError} from '../middleware/errors.js';
import {hasVisibleText} from '../middleware/ai-validation.js';

const MODEL='Realistic_Vision_V6.0_NV_B1_fp16.safetensors',VAE='vae-ft-mse-840000-ema-pruned.safetensors';
const HOW_MANY=3,MAX_PROMPT=1000;
// First size, then the size of the second pass that sharpens it.
const SHAPES={tall:[616,768,928,1152],wide:[768,616,1152,928],square:[680,680,1024,1024]};
const DRAWING=/\b(cartoon|drawing|drawn|illustration|illustrated|painting|painted|watercolou?r|anime|comic|sketch|pixel art|3d render|clip ?art|logo|icon)\b/i;
const FLAWS='deformed, extra limbs, text, watermark, blurry, lowres, bad anatomy, bad hands, extra fingers';
const NAME=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}_00001_\.png$/;
// Closes the engine when Dev Squad ends for any reason, so it never keeps the graphics memory.
// It watches the Dev Squad process itself: waiting on an input pipe instead froze Python on Windows.
const WRAPPER='import os,sys,threading,runpy,ctypes as c;k=c.windll.kernel32;k.OpenProcess.restype=c.c_void_p;h=c.c_void_p(k.OpenProcess(0x100000,False,os.getppid()));threading.Thread(target=lambda:(k.WaitForSingleObject(h,0xFFFFFFFF),os._exit(0)),daemon=True).start();sys.argv=sys.argv[1:];sys.path.insert(0,os.path.dirname(sys.argv[0]));runpy.run_path(sys.argv[0],run_name="__main__")';
const KEEP=['SystemRoot','WINDIR','COMSPEC','PATH','PATHEXT','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','PROGRAMDATA','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE'];
const wait=(ms,signal)=>new Promise((resolve,reject)=>{const end=()=>{clearTimeout(timer);reject(signal.reason);},timer=setTimeout(()=>{signal.removeEventListener('abort',end);resolve();},ms);if(signal.aborted)end();else signal.addEventListener('abort',end,{once:true});});
const freePort=()=>new Promise((resolve,reject)=>{const s=net.createServer().once('error',reject).listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>resolve(port));});});

function recipe(prompt,shape,seed,name){
 const n=(class_type,inputs)=>({class_type,inputs}),[width,height,wide,high]=SHAPES[shape],drawing=DRAWING.test(prompt),vae=['v',0];
 const first={seed,steps:28,cfg:5.5,sampler_name:'dpmpp_2m',scheduler:'karras',denoise:1,model:['m',0],positive:['p',0],negative:['q',0],latent_image:['e',0]};
 return {
  m:n('CheckpointLoaderSimple',{ckpt_name:MODEL}),v:n('VAELoader',{vae_name:VAE}),
  p:n('CLIPTextEncode',{text:drawing?prompt:'RAW photo, '+prompt+', natural light, sharp focus',clip:['m',1]}),
  q:n('CLIPTextEncode',{text:drawing?FLAWS:FLAWS+', cartoon, painting, illustration, 3d render',clip:['m',1]}),
  e:n('EmptyLatentImage',{width,height,batch_size:1}),k:n('KSampler',first),
  d1:n('VAEDecode',{samples:['k',0],vae}),up:n('ImageScale',{image:['d1',0],upscale_method:'lanczos',width:wide,height:high,crop:'center'}),
  en:n('VAEEncode',{pixels:['up',0],vae}),k2:n('KSampler',{...first,steps:24,denoise:0.45,latent_image:['en',0]}),
  d:n('VAEDecode',{samples:['k2',0],vae}),out:n('SaveImage',{images:['d',0],filename_prefix:name})
 };
}

export class Pictures{
 constructor(folder,output,{command,env={},startMs=180000,pictureMs=300000,pollMs=500,idleMs=120000}={}){
  Object.assign(this,{folder,output,env,startMs,pictureMs,pollMs,idleMs,engine:null,busy:false,idle:null});
  this.command=command||[path.join(folder,'python_embeded','python.exe'),'-s','-c',WRAPPER];
 }
 ready(){return !!this.folder&&['python_embeded/python.exe','ComfyUI/main.py','ComfyUI/models/checkpoints/'+MODEL,'ComfyUI/models/vae/'+VAE].every(file=>fs.existsSync(path.join(this.folder,file)));}
 file(name){return NAME.test(name)&&fs.existsSync(path.join(this.output,name))?name:null;}

 // Checked before anything starts. Returns the job, which holds the one place in line.
 accept({prompt,shape='tall'}={}){
  if(!this.ready())throw new ApiError(409,'Picture making is not set up on this computer.');
  if(!hasVisibleText(prompt))throw new ApiError(400,'Describe the picture first.');
  if(prompt.length>MAX_PROMPT)throw new ApiError(400,'Keep the description under '+MAX_PROMPT.toLocaleString('en-US')+' characters.');
  if(!Object.hasOwn(SHAPES,shape))throw new ApiError(400,'Choose tall, wide or square.');
  if(this.busy)throw new ApiError(409,'Pictures are already being made. Wait for them to finish, or press Stop on that chat.');
  this.busy=true;clearTimeout(this.idle);
  return {prompt:prompt.replace(/\s+/g,' ').trim(),shape};
 }
 async run(job,signal,send,makeRoom=async()=>{}){
  try{
   if(!this.engine){send({status:'Starting the picture maker. This can take a minute…'});await this.start(signal);}
   await makeRoom();signal.throwIfAborted();
   for(let i=1;i<=HOW_MANY;i++){send({status:'Making picture '+i+' of '+HOW_MANY+'. Each takes about half a minute…'});send({picture:await this.one(job,signal)});}
   send({done:true});
  }catch(error){
   // Closing it is the one sure way to stop the drawing and free the memory.
   await this.close();
   if(!signal.aborted)send({error:error.shown||'The picture maker stopped. It may have run out of memory. Close some programs, then try again.'});
  }finally{this.busy=false;if(this.engine){this.idle=setTimeout(()=>this.rest(),this.idleMs);this.idle.unref();}}
 }
 async start(signal){
  for(const sub of ['input','temp','user'])fs.mkdirSync(path.join(this.output,'engine',sub),{recursive:true});
  const at=sub=>path.join(this.output,'engine',sub),port=await freePort(),log=fs.openSync(at('engine.log'),'w');
  const env={...Object.fromEntries(KEEP.filter(key=>process.env[key]).map(key=>[key,process.env[key]])),PYTHONDONTWRITEBYTECODE:'1',PYTHONIOENCODING:'utf-8',HF_HUB_OFFLINE:'1',...this.env};
  // The two memory settings avoid a crash seen with the defaults on a 6 GB graphics card.
  const args=[path.join(this.folder,'ComfyUI','main.py'),'--listen','127.0.0.1','--port',String(port),'--disable-auto-launch','--disable-all-custom-nodes','--disable-api-nodes','--disable-dynamic-vram','--disable-pinned-memory','--output-directory',this.output,'--input-directory',at('input'),'--temp-directory',at('temp'),'--user-directory',at('user'),'--database-url','sqlite:///'+at('user').replaceAll('\\','/')+'/engine.db'];
  let child;try{child=spawn(this.command[0],[...this.command.slice(1),...args],{cwd:this.folder,env,windowsHide:true,shell:false,stdio:['ignore',log,log]});}finally{fs.closeSync(log);}
  const engine=this.engine={child,base:'http://127.0.0.1:'+port,ended:false};
  engine.exit=new Promise(resolve=>{const end=()=>{engine.ended=true;if(this.engine===engine)this.engine=null;resolve();};child.once('exit',end);child.once('error',end);});
  const shown='The picture maker could not start. Close some programs to free memory, then try again.',until=Date.now()+this.startMs;
  for(;;){
   if(engine.ended||Date.now()>until)throw Object.assign(Error('No start'),{shown});
   try{if((await fetch(engine.base+'/system_stats',{signal:AbortSignal.any([signal,AbortSignal.timeout(3000)])})).ok)return;}catch{signal.throwIfAborted();}
   await wait(this.pollMs,signal);
  }
 }
 async one({prompt,shape},signal){
  const engine=this.engine;if(!engine)throw Error('Engine ended');
  const id=randomUUID(),until=Date.now()+this.pictureMs,call=async(route,body)=>(await fetch(engine.base+route,{...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{}),signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])})).json();
  const sent=await call('/prompt',{prompt:recipe(prompt,shape,randomInt(2**47),id)});
  if(!sent.prompt_id)throw Error('Refused');
  for(;;){
   await wait(this.pollMs,signal);
   if(engine.ended)throw Error('Engine ended');
   if(Date.now()>until)throw Object.assign(Error('Too slow'),{shown:'The picture took too long, so it was stopped. Close some programs, then try again.'});
   // While it is drawing, the engine can be slow to answer. Only its exit or the time limit ends the wait.
   let done;try{done=(await call('/history/'+sent.prompt_id))[sent.prompt_id];}catch{signal.throwIfAborted();continue;}
   if(!done)continue;
   const name=done.outputs?.out?.images?.[0]?.filename;
   if(!done.status?.completed||!name||!this.file(name))throw Error('No picture');
   return name;
  }
 }
 async close(){clearTimeout(this.idle);const engine=this.engine;if(!engine)return;this.engine=null;engine.child.kill();await Promise.race([engine.exit,new Promise(resolve=>setTimeout(resolve,5000).unref())]);}
 // Give the graphics memory back, unless a picture is being drawn right now.
 async rest(){if(!this.busy)await this.close();}
}
