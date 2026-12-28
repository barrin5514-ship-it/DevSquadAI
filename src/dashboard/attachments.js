// Files for the Ask page: pictures, videos, text files and folders, chosen, dropped or pasted.
// Everything is read here in the page and kept in this browser. Only your local model gets it.
(() => {
 const MOST_PICTURES=8,FOLDER_PICTURES=4,FRAMES=6,MOST_FILES=200,READ=400000,SOUND=200000000,LONGEST=180;
 const SKIP=/(^|\/)(\.[^/]+|node_modules|dist|build|coverage|__pycache__)(\/|$)/,PHOTO=/\.(jpe?g|png|webp|gif|bmp|avif)$/i;
 const $=id=>document.getElementById(id),el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
 let items=[],changed=()=>{},failed=()=>{},editing=null;

 // ---- Reading
 function shrink(source,width,height,longest){
  const scale=Math.min(1,longest/Math.max(width,height)),c=el('canvas');c.width=Math.max(1,Math.round(width*scale));c.height=Math.max(1,Math.round(height*scale));
  const pen=c.getContext('2d');pen.fillStyle='#fff';pen.fillRect(0,0,c.width,c.height);pen.imageSmoothingQuality='high';pen.drawImage(source,0,0,c.width,c.height);
  // Roughly what the model spends on a picture, counted as characters.
  return {data:c.toDataURL('image/jpeg',0.85).split(',')[1],cost:Math.ceil(c.width*c.height/1024)*3};
 }
 async function photo(file){
  let bitmap;try{bitmap=await createImageBitmap(file);}catch{throw Error('could not be opened. Save it as a JPG or PNG first');}
  try{return shrink(bitmap,bitmap.width,bitmap.height,1024);}finally{bitmap.close();}
 }
 const event=(target,name)=>new Promise((resolve,reject)=>{const end=ok=>{clearTimeout(timer);target.removeEventListener(name,yes);target.removeEventListener('error',no);ok?resolve():reject(Error('could not be played by this browser'));},yes=()=>end(true),no=()=>end(false),timer=setTimeout(no,20000);target.addEventListener(name,yes);target.addEventListener('error',no);});
 async function video(file){
  const player=el('video'),url=URL.createObjectURL(file),pictures=[],times=[];player.muted=true;player.preload='auto';
  try{
   const loaded=event(player,'loadeddata');player.src=url;await loaded;
   // Recordings made in a browser do not say how long they are until the end is visited.
   if(!Number.isFinite(player.duration)){const known=event(player,'seeked');player.currentTime=1e7;await known;}
   const length=Number.isFinite(player.duration)?player.duration:player.currentTime;
   if(!player.videoWidth)throw Error('has no picture this browser can show');
   for(let i=0;i<FRAMES;i++){const at=(i+0.5)*length/FRAMES,there=event(player,'seeked');player.currentTime=at;await there;pictures.push(shrink(player,player.videoWidth,player.videoHeight,640));times.push(clock(at));}
   const heard=file.size<=SOUND?await words(file):'';
   return {pictures,text:'(video, '+clock(length)+' long, shown as '+FRAMES+' still pictures taken at '+times.join(', ')+')'+(heard?'\nWords heard'+(length>LONGEST?' in the first 3 minutes':'')+': '+heard:'\nNo words were heard.')};
  }finally{player.removeAttribute('src');player.load();URL.revokeObjectURL(url);}
 }
 const words=async file=>{try{return await window.devSquadMic.words(file);}catch{return '';}};
 // Returns null for anything that is not readable text.
 async function plain(file){
  const bytes=new Uint8Array(await file.slice(0,READ).arrayBuffer()),wide=bytes[0]===0xff&&bytes[1]===0xfe;
  try{const text=new TextDecoder(wide?'utf-16le':'utf-8',{fatal:true}).decode(bytes,{stream:true});return text.includes('\0')?null:text+(file.size>READ?'\n(cut here: the file is longer)':'');}catch{return null;}
 }
 async function read(file){
  if(file.type.startsWith('image/')||PHOTO.test(file.name))return {kind:'Picture',pictures:[await photo(file)],text:'(picture)',photo:file};
  if(file.type.startsWith('video/'))return {kind:'Video',...await video(file)};
  if(file.type.startsWith('audio/')){const heard=await words(file);if(!heard)throw Error('has no words that could be heard');return {kind:'Sound',pictures:[],text:'(sound, first 3 minutes at most)\nWords heard: '+heard};}
  const text=await plain(file);
  if(text===null)throw Error(/\.pdf$/i.test(file.name)?'is a PDF, which Ask can not read yet. Copy its text and paste that instead':'is a kind of file Ask can not read');
  return {kind:'File',pictures:[],text};
 }
 async function folder(files){
  const wanted=files.filter(f=>!SKIP.test(f.path)).sort((a,b)=>a.path.localeCompare(b.path)),used=wanted.slice(0,MOST_FILES),pictures=[],parts=[];
  for(const {file,path} of used){
   if(PHOTO.test(path)){if(pictures.length<FOLDER_PICTURES)try{pictures.push(await photo(file));parts.push('-- '+path+'\n(picture)');}catch{/* It stays in the list of names. */}continue;}
   if(file.type.startsWith('video/')||file.type.startsWith('audio/'))continue;
   const text=await plain(file);if(text!==null)parts.push('-- '+path+'\n'+text);
  }
  return {kind:'Folder',pictures,text:'(folder with '+files.length+' files'+(used.length<files.length?', '+used.length+' of them listed':'')+')\n'+used.map(f=>f.path).join('\n')+'\n\n'+parts.join('\n\n'),count:files.length};
 }

 // ---- The tray above the message box
 async function put(name,work){
  const item={id:crypto.randomUUID(),name,kind:'Reading…',pictures:[],text:'',ready:false};items.push(item);show();
  try{
   Object.assign(item,await work(),{ready:true});if(!items.includes(item))return;
   const before=items.filter(i=>i!==item).reduce((n,i)=>n+i.pictures.length,0);
   if(before+item.pictures.length>MOST_PICTURES)throw Error('does not fit. One message can hold '+MOST_PICTURES+' pictures, and a video counts as '+FRAMES);
  }catch(error){if(!items.includes(item))return;items=items.filter(i=>i!==item);failed('“'+name+'” '+error.message+'.');}
  show();
 }
 // files: [{file,path}] where path has folders in it when they came from one.
 async function add(files){
  failed('');const folders=new Map(),work=[];
  for(const f of files){const top=f.path.includes('/')&&f.path.split('/')[0];if(top)folders.set(top,[...(folders.get(top)||[]),f]);else work.push([f.file.name||'Pasted file',()=>read(f.file)]);}
  for(const [name,inside] of folders)work.push([name,()=>folder(inside)]);
  // One at a time keeps a small computer responsive.
  for(const [name,job] of work)await put(name,job);
 }
 async function draw(canvas,data){try{const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/jpeg'}));canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);bitmap.close();}catch{canvas.remove();}}
 function chip({name,kind},data){const box=el('span','file');if(data){const c=el('canvas');c.setAttribute('aria-hidden','true');draw(c,data);box.append(c);}const words=el('span','',name);words.title=name;box.append(words,el('small','',kind));return box;}
 function show(){
  $('tray').hidden=!items.length;
  $('tray').replaceChildren(...items.map(item=>{
   const box=chip(item,item.pictures[0]?.data),off=el('button','','×');off.type='button';off.setAttribute('aria-label','Remove '+item.name);off.onclick=()=>{items=items.filter(i=>i!==item);show();};
   if(item.photo&&editing){const change=el('button','','Edit');change.type='button';change.setAttribute('aria-label','Edit '+item.name);change.onclick=()=>{items=items.filter(i=>i!==item);show();editing(item.photo);};box.append(change);}
   box.append(off);return box;
  }));
  changed();
 }
 // Everything in the tray as one attachment, cut to what the model can take.
 function take(room){
  const taken=items,pictures=taken.flatMap(i=>i.pictures);let left=Math.min(95000,room-pictures.reduce((n,p)=>n+p.cost,0)),cut=false;
  if(left<200)throw Error('That is too much to attach at once. Remove some files and try again.');
  const files=taken.map(i=>{const whole='== '+i.name+'\n'+i.text,part=whole.slice(0,Math.max(0,left));left-=whole.length+2;if(part.length<whole.length)cut=true;return part;}).filter(Boolean).join('\n\n');
  items=[];show();
  return {taken,data:{images:pictures.map(p=>p.data),files},size:files.length+pictures.reduce((n,p)=>n+p.cost,0),pictures:pictures.length,names:taken.map(({name,kind})=>({name,kind})),cut};
 }

 // ---- Kept in this browser, so follow-up questions still know the files
 const open=()=>new Promise((resolve,reject)=>{const ask=indexedDB.open('devsquad.ask.files',1);ask.onupgradeneeded=()=>ask.result.createObjectStore('files');ask.onsuccess=()=>resolve(ask.result);ask.onerror=()=>reject(ask.error);});
 async function kept(mode,use){const db=await open();try{return await new Promise((resolve,reject)=>{const t=db.transaction('files',mode),request=use(t.objectStore('files'));t.oncomplete=()=>resolve(request?.result);t.onabort=t.onerror=()=>reject(t.error);});}finally{db.close();}}
 const save=(key,data)=>kept('readwrite',s=>s.put(data,key)),load=key=>kept('readonly',s=>s.get(key)).catch(()=>undefined),forget=keys=>kept('readwrite',s=>{for(const key of keys)s.delete(key);}).catch(()=>{});

 // ---- Choose, drop and paste
 $('attach').onclick=()=>$('attach-file').click();$('attach-folder').onclick=()=>$('folder-file').click();
 for(const id of ['attach-file','folder-file'])$(id).onchange=()=>{const files=[...$(id).files].map(file=>({file,path:file.webkitRelativePath||file.name}));$(id).value='';add(files);};
 async function walk(entry,out){
  if(out.length>=5000)return;
  if(entry.isFile)out.push({file:await new Promise((yes,no)=>entry.file(yes,no)),path:entry.fullPath.slice(1)});
  else if(!SKIP.test(entry.fullPath.slice(1))){const reader=entry.createReader();for(;;){const some=await new Promise((yes,no)=>reader.readEntries(yes,no));if(!some.length)break;for(const next of some)await walk(next,out);}}
 }
 const usable=()=>!$('attach').hidden&&!$('attach').disabled,carries=event=>event.dataTransfer?.types.includes('Files');
 document.addEventListener('dragover',event=>{if(!carries(event))return;event.preventDefault();event.dataTransfer.dropEffect=usable()?'copy':'none';});
 document.addEventListener('drop',async event=>{
  if(!carries(event))return;event.preventDefault();if(!usable())return;
  const entries=[...event.dataTransfer.items].map(i=>i.webkitGetAsEntry?.()).filter(Boolean),plainFiles=[...event.dataTransfer.files],out=[];
  try{if(entries.length)for(const entry of entries)await walk(entry,out);else out.push(...plainFiles.map(file=>({file,path:file.name})));}catch{return failed('Those files could not be read. Use the Attach button instead.');}
  add(out);
 });
 document.addEventListener('paste',event=>{
  const files=[...event.clipboardData?.files||[]];if(!files.length)return;
  // Word and Excel copy a picture of the text along with the text. Then the text is wanted.
  if(event.clipboardData.getData('text/plain').trim())return;
  event.preventDefault();if(usable())add(files.map(file=>({file,path:file.name})));
 });
 window.devSquadFiles={add,take,chip,save,load,forget,count:()=>items.length,ready:()=>items.every(i=>i.ready),restore:taken=>{items=[...taken,...items];show();},clear:()=>{items=[];show();},setup:options=>{changed=options.changed;failed=options.error;},allowEdit:fn=>{editing=fn;show();}};
})();
