// This panel connects only to the server explicitly authorized for this project.
(() => {
 let current=null,observer=null,loadingTimer=null;const saved=new Map();
 function position(){const c=current,f=c?.record.frame,slot=c?.body.querySelector('.preview-slot');if(!f||!slot)return;const rect=slot.getBoundingClientRect(),bodyRect=c.body.getBoundingClientRect(),tools=c.body.closest?.('.workspace-tools'),toolRect=tools?.getBoundingClientRect(),clip={top:Math.max(bodyRect.top,toolRect?.top||0,0),left:Math.max(bodyRect.left,toolRect?.left||0,0),right:Math.min(bodyRect.right,toolRect?.right||Infinity,window.innerWidth||Infinity),bottom:Math.min(bodyRect.bottom,toolRect?.bottom||Infinity,window.innerHeight||Infinity)};f.style.clipPath=`inset(${Math.max(0,clip.top-rect.top)}px ${Math.max(0,rect.right-clip.right)}px ${Math.max(0,rect.bottom-clip.bottom)}px ${Math.max(0,clip.left-rect.left)}px)`;const clipping=f.style.clipPath;f.style.cssText=`position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;z-index:${tools?46:8};min-height:0;clip-path:${clipping}`;f.hidden=document.body.classList.contains('preview-closed')||rect.width<1||rect.height<1;}
 window.addEventListener('resize',position);window.addEventListener('scroll',position,true);
 const node=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const control=(label,fn)=>{const b=node('button','workspace-action',label);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){if(current){current.record.error=e.message;paint();}}finally{b.disabled=false;}};return b;};
 function cleanup(){clearTimeout(loadingTimer);observer?.disconnect();if(current?.record.frame){current.record.frame.remove();current.record.frame=null;}current=null;}
 function visible(open){if(!current)return;if(open&&!current.record.frame)paint();position();}
 async function read(c){const r=c.record,seq=(r.readSeq||0)+1;r.readSeq=seq;try{const value=await api('/studio/projects/'+c.id+'/preview');if(current!==c||r.readSeq!==seq)return;r.value=value;r.error=null;if(r.frame&&value.generation===r.generation&&['ready','server_running'].includes(value.state)){const status=c.body.querySelector('.preview-status');if(status)status.textContent=plain(value);const pick=c.body.querySelector('.preview-page');if(pick&&value.app&&value.pages?.some(p=>p.path===value.path)){r.page=value.path;pick.value=value.path;}}else paint();}catch(e){if(current===c&&r.readSeq===seq){r.error=e.message;paint();}}}

 async function authorize(c,payload){
  const r=c.record;
  r.readSeq=(r.readSeq||0)+1;
  const value=await api('/studio/projects/'+c.id+'/preview',payload);
  if(current!==c)return;
  drop(r);r.value=value;r.error=null;if(!value.pages?.some(p=>p.path===r.page))r.page=null;paint();
 }
 const drop=r=>{r.frame?.remove();r.frame=null;};
 const plain=v=>v.state==='ready'?(v.app?'Your app is running.':'Your page is open.'):v.state==='server_running'?'Your app is running. Opening the page…':v.message;
 const suffix=r=>r.page?'&page='+encodeURIComponent(r.page):'';
 const small=(label,sign,fn)=>{const b=control(sign,fn);b.className='workspace-action preview-icon';b.setAttribute('aria-label',label);b.title=label;return b;};
 // An app or page of this project is opened again from its files, so saved changes show.
 async function reload(c){const r=c.record,v=r.value;if(v.app||v.entry)return authorize(c,v.app?{static:true}:{static:true,entry:v.entry});const value=await api('/studio/projects/'+c.id+'/preview/refresh',{generation:v.generation});if(current!==c)return;drop(r);r.value=value;paint();}
 function settings(c,v){
  const r=c.record,box=node('details','preview-authorization');box.open=!!r.settings;box.ontoggle=()=>{r.settings=box.open;};
  box.append(node('summary','',v?.generation?'Preview settings':'Use an app that is already running'));
  const form=node('div','preview-settings'),label=node('label','','Address of the running app'),input=node('input','');
  input.type='url';input.placeholder='http://localhost:5173';input.value=r.draft??v?.url??'';input.setAttribute('aria-label','Address of the running app');input.oninput=()=>r.draft=input.value;
  label.append(input);form.append(label,control('Connect',()=>authorize(c,{url:input.value.trim()})));
  box.append(form,node('p','hint','Only connect an app you trust. The connection ends after one hour, or when Dev Squad restarts.'));
  if(v?.generation)box.append(control('Stop this preview',async()=>{await api('/studio/projects/'+c.id+'/preview',{revoke:true});if(current!==c)return;drop(r);await read(c);}));
  return box;
 }
 function paint(){
  const c=current;if(!c)return;
  const {record:r,body}=c,v=r.value,live=!!v?.generation&&v.state!=='authorization_required';
  body.replaceChildren();
  const status=node('p','preview-status',r.error||(live?plain(v):v?.state==='entry_selection_required'?'This project has more than one page. Choose one to open.':v?.state==='no_static_entry'?'This project has no page to show yet.':v&&v.state!=='authorization_required'?v.message:''));status.setAttribute('role','status');status.dataset.kind=r.error?'error':v?.state||'none';
  if(live){
   const bar=node('div','preview-bar'),pages=v.pages||[];bar.append(small('Refresh the page','↻',()=>reload(c)));
   if(pages.length>1){const pick=node('select','preview-page');pick.setAttribute('aria-label','Page to show');for(const page of pages){const option=node('option','',page.title);option.value=page.path;pick.append(option);}pick.value=r.page||pages[0].path;pick.onchange=()=>{r.page=pick.value;drop(r);paint();body.querySelector('.preview-page')?.focus?.();};bar.append(pick);}
   else bar.append(node('span','preview-name',pages[0]?.title||v.entry||v.url||'Your app'));
   const link=node('a','workspace-action preview-icon','↗');link.href=v.external+suffix(r);link.target='_blank';link.rel='noopener';link.title='Open in a new tab';link.setAttribute('aria-label','Open in a new tab');bar.append(link);body.append(bar);
  }
  if(live&&['server_running','ready'].includes(v.state)&&!document.body.classList.contains('preview-closed')){
   if(!r.frame||r.generation!==v.generation){
    drop(r);r.frame=node('iframe','application-preview');r.frame.title='Live application preview';r.frame.src=v.frame+suffix(r);r.generation=v.generation;status.textContent='Preview loading…';clearTimeout(loadingTimer);
    loadingTimer=setTimeout(()=>{const shown=current?.record===r&&r.frame&&current.body.querySelector('.preview-status');if(shown)shown.textContent='The page has not finished loading. Refresh it, or open it in a new tab.';},8000);
   }
   const slot=node('div','preview-slot');body.append(slot);if(!r.frame.isConnected)document.body.append(r.frame);
   observer?.disconnect();observer=new ResizeObserver(position);observer.observe(slot);requestAnimationFrame(position);
  }else if(live){
   if(document.body.classList.contains('preview-closed'))body.append(node('div','preview-slot'));
   else{drop(r);const note=node('div','preview-start');note.append(node('h3','',v.state==='embedding_blocked'?'This app only opens in its own tab':'The page could not be shown'),node('p','',v.state==='embedding_blocked'?'It does not allow itself to be shown inside another page. Use the arrow at the top right.':v.message));body.append(note);}
  }else{
   drop(r);const start=node('div','preview-start');start.append(node('h3','',v?.state==='entry_selection_required'?'Which page?':'See your app here'));
   if(v?.state==='entry_selection_required'){
    const choice=node('select',''),caption=node('label','','Page');for(const file of v.entries){const option=node('option','',file);option.value=file;choice.append(option);}
    caption.append(choice);const go=control('Open this page',()=>authorize(c,{static:true,entry:choice.value}));go.className='primary';start.append(caption,go);
   }else{start.append(node('p','','Open what the team built and try it, without leaving this page.'));const go=control('Open in Preview',()=>authorize(c,{static:true}));go.className='primary';start.append(go);}
   body.append(start);
  }
  const foot=node('div','preview-foot');foot.append(status,settings(c,v));body.append(foot);
 }
 window.addEventListener('message',event=>{const c=current;if(!c||event.origin!==location.origin||event.source!==c.record.frame?.contentWindow||event.data?.type!=='workspace-preview-loaded'||event.data.projectId!==c.id||event.data.generation!==c.record.value?.generation)return;clearTimeout(loadingTimer);read(c);});
 // The owner's click on See my page is the authorization to show this project's own page.
 window.workspacePreview={cleanup,visible,async open(){const c=current;if(!c)return;try{await authorize(c,{static:true});}catch(e){if(current===c){c.record.error=e.message;paint();}}},mount(s,pane){if(!s.studioProject){cleanup();return;}const id=s.studioProject;let r=saved.get(id);if(!r){r={};saved.set(id,r);}if(current?.id!==id)cleanup();else observer?.disconnect();const old=pane.querySelector('.workspace-pane-body');old?.remove();const body=node('div','preview-body');pane.append(body);current={id,record:r,body};paint();read(current);}};
})();
