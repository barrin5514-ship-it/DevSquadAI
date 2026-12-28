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
const EDITOR='Realistic_Vision_V6.0_NV_B1_inpainting_fp16.safetensors';
// Character swap: an add-on that copies a look from a second picture, with one model for the outfit and one for the face.
const ADDON='ComfyUI_IPAdapter_plus',LOOK='ip-adapter-plus_sd15.safetensors',FACE='ip-adapter-plus-face_sd15.safetensors',EYES='CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors';
const HOW_MANY=3,MAX_PROMPT=1000;
// First size, then the size of the second pass that sharpens it.
const SHAPES={tall:[616,768,928,1152],wide:[768,616,1152,928],square:[680,680,1024,1024]};
const DRAWING=/\b(cartoon|drawing|drawn|illustration|illustrated|painting|painted|watercolou?r|anime|comic|sketch|pixel art|3d render|clip ?art|logo|icon)\b/i;
// The block on nude edits, agreed with the owner on 2026-12-28. It applies only to edits, never to new pictures.
// This list refuses the request; editRecipe below also steers every edit away from nudity.
const NUDE_EDIT=/\b(nude|nudes|nudity|naked|nsfw|porn\w*|topless|bottomless|undress\w*|unclothed|disrobed?|genitals?|nipples?)\b|\b(remove|take off|taking off|strip|lose|without|no)\s+(?:(?:any|all|of|her|his|their|the|its|a)\s+)*(clothes|clothing|underwear|bra|panties|bikini|swimsuit|lingerie)\b|\b(clothes|clothing) off\b|\bwearing nothing\b/i;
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


// Editing: area is the painted box {x,y,w,h} inside a picture of width by height.
const eight=n=>Math.max(64,Math.round(n/8)*8),fit=(w,h,pixels)=>{const s=Math.sqrt(pixels/(w*h));return [eight(w*s),eight(h*s)];};
function surroundings({width,height},{x,y,w,h}){
 const side=(at,size,full)=>{const want=Math.min(full,Math.max(512,size*1.6)),from=Math.max(0,Math.min(full-want,at+size/2-want/2));return [Math.floor(from/8)*8,Math.min(full,Math.ceil((from+want)/8)*8)];};
 const [left,right]=side(x,w,width),[top,bottom]=side(y,h,height);return {x:left,y:top,width:right-left,height:bottom-top};
}
function editRecipe({prompt,width,height,area,file,look,seed,name}){
 const n=(class_type,inputs)=>({class_type,inputs}),vae=['v',0],part=surroundings({width,height},area);
 const [w1,h1]=fit(part.width,part.height,473000),[w2,h2]=fit(part.width,part.height,1069000);
 const scale=(image,w,h,method='bilinear')=>n('ImageScale',{image,upscale_method:method,width:w,height:h,crop:'disabled'}),mask=image=>n('ImageToMask',{image,channel:'red'});
 const sampler={seed,cfg:5.5,sampler_name:'dpmpp_2m',scheduler:'karras',model:look?['ia2',0]:['m',0]};
 const copy=(model,file)=>n('IPAdapterAdvanced',{model,ipadapter:[file,0],image:['prep',0],weight:0.6,weight_type:'linear',combine_embeds:'concat',start_at:0,end_at:1,embeds_scaling:'V only',clip_vision:['eyes',0]});
 const character=look?{look:n('LoadImage',{image:look}),prep:n('PrepImageForClipVision',{image:['look',0],interpolation:'LANCZOS',crop_position:'top',sharpening:0}),eyes:n('CLIPVisionLoader',{clip_name:EYES}),f1:n('IPAdapterModelLoader',{ipadapter_file:LOOK}),f2:n('IPAdapterModelLoader',{ipadapter_file:FACE}),ia1:copy(['m',0],'f1'),ia2:copy(['ia1',0],'f2')}:{};
 return {...character,
  m:n('CheckpointLoaderSimple',{ckpt_name:EDITOR}),v:n('VAELoader',{vae_name:VAE}),p:n('CLIPTextEncode',{text:prompt+', high quality',clip:['m',1]}),q:n('CLIPTextEncode',{text:'nude, nsfw, '+FLAWS,clip:['m',1]}),
  // The page sends one file: the picture on top, the painted area in white below it.
  i:n('LoadImage',{image:file}),whole:n('ImageCrop',{image:['i',0],width,height,x:0,y:0}),
  near:n('ImageCrop',{image:['i',0],...part}),paint:n('ImageCrop',{image:['i',0],...part,y:part.y+height}),
  n1:scale(['near',0],w1,h1,'lanczos'),a1:scale(['paint',0],w1,h1),b1:mask(['a1',0]),c1:n('GrowMask',{mask:['b1',0],expand:12,tapered_corners:true}),
  e1:n('InpaintModelConditioning',{positive:['p',0],negative:['q',0],vae,pixels:['n1',0],mask:['c1',0],noise_mask:true}),
  k1:n('KSampler',{...sampler,steps:28,denoise:1,positive:['e1',0],negative:['e1',1],latent_image:['e1',2]}),d1:n('VAEDecode',{samples:['k1',0],vae}),
  // Second pass, larger, to sharpen the new part.
  n2:scale(['d1',0],w2,h2,'lanczos'),a2:scale(['paint',0],w2,h2),b2:mask(['a2',0]),c2:n('GrowMask',{mask:['b2',0],expand:18,tapered_corners:true}),
  e2:n('InpaintModelConditioning',{positive:['p',0],negative:['q',0],vae,pixels:['n2',0],mask:['c2',0],noise_mask:true}),
  k2:n('KSampler',{...sampler,steps:24,denoise:0.4,positive:['e2',0],negative:['e2',1],latent_image:['e2',2]}),d2:n('VAEDecode',{samples:['k2',0],vae}),
  // Only the painted part is put back, with a soft edge. Everything else keeps its exact pixels.
  back:scale(['d2',0],part.width,part.height,'lanczos'),s1:scale(['paint',0],Math.ceil(part.width/10),Math.ceil(part.height/10),'area'),s2:scale(['s1',0],part.width,part.height,'bicubic'),soft:mask(['s2',0]),
  d:n('ImageCompositeMasked',{destination:['whole',0],source:['back',0],x:part.x,y:part.y,resize_source:false,mask:['soft',0]}),
  out:n('SaveImage',{images:['d',0],filename_prefix:name})
 };
}
// The page sends one PNG twice the picture's height. Only its size is read here.
function sentSize(file){
 if(!Buffer.isBuffer(file)||file.length<33||file.toString('latin1',0,8)!=='\x89PNG\r\n\x1a\n'||file.toString('latin1',12,16)!=='IHDR')return null;
 const width=file.readUInt32BE(16),height=file.readUInt32BE(20)/2;
 return [width,height].every(n=>Number.isInteger(n)&&n%8===0&&n>=256&&n<=1536)&&width*height<=1100000?{width,height}:null;
}

// The engine writes how it made a picture into the file. Returns the description, or null when the picture
// was not made from words alone: an edit may hold a photo of a real person, so it can not be the character.
function madeFrom(file){
 let graph;
 try{
  const b=fs.readFileSync(file);
  for(let at=8;at+8<b.length;){
   const size=b.readUInt32BE(at),kind=b.toString('latin1',at+4,at+8);if(kind==='IDAT')break;
   if(kind==='tEXt'&&b.toString('latin1',at+8,at+15)==='prompt\0'){graph=JSON.parse(b.toString('latin1',at+15,at+8+size));break;}
   at+=12+size;
  }
 }catch{return null;}
 if(!graph||Object.values(graph).some(n=>n?.class_type==='LoadImage')||graph.e?.class_type!=='EmptyLatentImage'||typeof graph.p?.inputs?.text!=='string')return null;
 return graph.p.inputs.text.replace(/^RAW photo, /,'').replace(/, natural light, sharp focus$/,'');
}

export class Pictures{
 constructor(folder,output,{command,env={},startMs=180000,pictureMs=300000,pollMs=500,idleMs=120000}={}){
  Object.assign(this,{folder,output,env,startMs,pictureMs,pollMs,idleMs,engine:null,busy:false,idle:null});
  this.command=command||[path.join(folder,'python_embeded','python.exe'),'-s','-c',WRAPPER];
 }
 ready(){return !!this.folder&&['python_embeded/python.exe','ComfyUI/main.py','ComfyUI/models/checkpoints/'+MODEL,'ComfyUI/models/vae/'+VAE].every(file=>fs.existsSync(path.join(this.folder,file)));}
 canEdit(){return this.ready()&&fs.existsSync(path.join(this.folder,'ComfyUI','models','checkpoints',EDITOR));}
 canSwap(){return this.canEdit()&&['models/ipadapter/'+LOOK,'models/ipadapter/'+FACE,'models/clip_vision/'+EYES,'custom_nodes/'+ADDON+'/__init__.py'].every(file=>fs.existsSync(path.join(this.folder,'ComfyUI',file)));}
 // Newest first. Only pictures Ask made from a description.
 characters(){
  if(!this.canSwap())return [];
  let names;try{names=fs.readdirSync(this.output).filter(name=>NAME.test(name));}catch{return [];}
  return names.map(name=>({name,at:fs.statSync(path.join(this.output,name)).mtimeMs})).sort((a,b)=>b.at-a.at).slice(0,60).map(({name})=>name).filter(name=>madeFrom(path.join(this.output,name))!==null);
 }
 file(name){return NAME.test(name)&&fs.existsSync(path.join(this.output,name))?name:null;}

 // Checked before anything starts. Returns the job, which holds the one place in line.
 accept({prompt,shape='tall'}={}){
  if(!this.ready())throw new ApiError(409,'Picture making is not set up on this computer.');
  this.checkWords(prompt);
  if(!Object.hasOwn(SHAPES,shape))throw new ApiError(400,'Choose tall, wide or square.');
  return this.takeTurn({prompt,shape});
 }
 acceptEdit(details,sent){
  if(!this.canEdit())throw new ApiError(409,'Picture editing is not set up on this computer.');
  const {prompt,area,character}=details||{},size=sentSize(sent);this.checkWords(prompt);
  if(NUDE_EDIT.test(prompt))throw new ApiError(400,'Ask does not make nude edits. Change the description and try again.');
  if(!size)throw new ApiError(400,'That picture could not be used. Choose it again.');
  const {x,y,w,h}=area||{};
  if(![x,y,w,h].every(Number.isInteger)||x<0||y<0||w<1||h<1||x+w>size.width||y+h>size.height)throw new ApiError(400,'Paint over the part you want to change first.');
  if(character===undefined)return this.takeTurn({prompt,...size,area:{x,y,w,h},sent});
  if(!this.canSwap())throw new ApiError(409,'Character swap is not set up on this computer.');
  const known=typeof character==='string'&&this.file(character)?madeFrom(path.join(this.output,character)):null;
  if(known===null)throw new ApiError(400,'Choose a character from a picture Ask made from a description.');
  if(NUDE_EDIT.test(known))throw new ApiError(400,'Ask does not make nude edits. Choose another character.');
  return this.takeTurn({prompt:prompt.trim()+', '+known,...size,area:{x,y,w,h},sent,character});
 }
 checkWords(prompt){
  if(!hasVisibleText(prompt))throw new ApiError(400,'Describe the picture first.');
  if(prompt.length>MAX_PROMPT)throw new ApiError(400,'Keep the description under '+MAX_PROMPT.toLocaleString('en-US')+' characters.');
 }
 takeTurn(job){
  if(this.busy)throw new ApiError(409,'Pictures are already being made. Wait for them to finish, or press Stop on that chat.');
  this.busy=true;clearTimeout(this.idle);
  return {...job,prompt:job.prompt.replace(/\s+/g,' ').trim()};
 }
 async run(job,signal,send,makeRoom=async()=>{}){
  try{
   if(!this.engine){send({status:'Starting the picture maker. This can take a minute…'});await this.start(signal);}
   if(job.sent){job.file=randomUUID()+'.png';fs.writeFileSync(path.join(this.output,'engine','input',job.file),job.sent);job.sent=null;}
   if(job.character){job.look=randomUUID()+'.png';fs.copyFileSync(path.join(this.output,job.character),path.join(this.output,'engine','input',job.look));}
   await makeRoom();signal.throwIfAborted();
   for(let i=1;i<=HOW_MANY;i++){send({status:'Making picture '+i+' of '+HOW_MANY+'. Each takes about half a minute…'});send({picture:await this.one(job,signal)});}
   send({done:true});
  }catch(error){
   // Closing it is the one sure way to stop the drawing and free the memory.
   await this.close();
   if(!signal.aborted)send({error:error.shown||'The picture maker stopped. It may have run out of memory. Close some programs, then try again.'});
  }finally{
   // The engine needed copies of the pictures. They are not kept.
   for(const copy of [job.file,job.look])if(copy)fs.rmSync(path.join(this.output,'engine','input',copy),{force:true});
   this.busy=false;if(this.engine){this.idle=setTimeout(()=>this.rest(),this.idleMs);this.idle.unref();}}
 }
 async start(signal){
  for(const sub of ['input','temp','user'])fs.mkdirSync(path.join(this.output,'engine',sub),{recursive:true});
  const at=sub=>path.join(this.output,'engine',sub),port=await freePort(),log=fs.openSync(at('engine.log'),'w');
  const env={...Object.fromEntries(KEEP.filter(key=>process.env[key]).map(key=>[key,process.env[key]])),PYTHONDONTWRITEBYTECODE:'1',PYTHONIOENCODING:'utf-8',HF_HUB_OFFLINE:'1',...this.env};
  // The two memory settings avoid a crash seen with the defaults on a 6 GB graphics card.
  const args=[path.join(this.folder,'ComfyUI','main.py'),'--listen','127.0.0.1','--port',String(port),'--disable-auto-launch','--disable-all-custom-nodes',...(this.canSwap()?['--whitelist-custom-nodes',ADDON]:[]),'--disable-api-nodes','--disable-dynamic-vram','--disable-pinned-memory','--output-directory',this.output,'--input-directory',at('input'),'--temp-directory',at('temp'),'--user-directory',at('user'),'--database-url','sqlite:///'+at('user').replaceAll('\\','/')+'/engine.db'];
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
 async one(job,signal){
  const engine=this.engine;if(!engine)throw Error('Engine ended');
  const id=randomUUID(),until=Date.now()+this.pictureMs,call=async(route,body)=>(await fetch(engine.base+route,{...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{}),signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])})).json();
  const sent=await call('/prompt',{prompt:job.file?editRecipe({...job,seed:randomInt(2**47),name:id}):recipe(job.prompt,job.shape,randomInt(2**47),id)});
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
