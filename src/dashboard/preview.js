// This panel connects only to the server explicitly authorized for this project.
(() => {
 let current=null,observer=null,loadingTimer=null;const saved=new Map();
 function position(){const c=current,f=c?.record.frame,slot=c?.body.querySelector('.preview-slot');if(!f||!slot)return;const rect=slot.getBoundingClientRect(),bodyRect=c.body.getBoundingClientRect(),tools=c.body.closest?.('.workspace-tools'),toolRect=tools?.getBoundingClientRect(),clip={top:Math.max(bodyRect.top,toolRect?.top||0,0),left:Math.max(bodyRect.left,toolRect?.left||0,0),right:Math.min(bodyRect.right,toolRect?.right||Infinity,window.innerWidth||Infinity),bottom:Math.min(bodyRect.bottom,toolRect?.bottom||Infinity,window.innerHeight||Infinity)};f.style.clipPath=`inset(${Math.max(0,clip.top-rect.top)}px ${Math.max(0,rect.right-clip.right)}px ${Math.max(0,rect.bottom-clip.bottom)}px ${Math.max(0,clip.left-rect.left)}px)`;const clipping=f.style.clipPath;f.style.cssText=`position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;z-index:${tools?46:8};min-height:0;clip-path:${clipping}`;f.hidden=document.body.classList.contains('preview-closed')||rect.width<1||rect.height<1;}
 window.addEventListener('resize',position);window.addEventListener('scroll',position,true);
 const node=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const control=(label,fn)=>{const b=node('button','workspace-action',label);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){if(current){current.record.error=e.message;paint();}}finally{b.disabled=false;}};return b;};
 function cleanup(){clearTimeout(loadingTimer);observer?.disconnect();if(current?.record.frame){current.record.frame.remove();current.record.frame=null;}current=null;}
 function visible(open){if(!current)return;if(!open){current.record.frame?.remove();current.record.frame=null;}else if(!current.record.frame)paint();position();}
 async function read(c){const r=c.record,seq=(r.readSeq||0)+1;r.readSeq=seq;try{const value=await api('/studio/projects/'+c.id+'/preview');if(current!==c||r.readSeq!==seq)return;r.value=value;r.error=null;if(r.frame&&value.generation===r.generation&&['ready','server_running'].includes(value.state)){const status=c.body.querySelector('.preview-status');if(status)status.textContent=value.message;}else paint();}catch(e){if(current===c&&r.readSeq===seq){r.error=e.message;paint();}}}

 async function authorize(c,payload){
  const r=c.record;
  r.readSeq=(r.readSeq||0)+1;
  const value=await api('/studio/projects/'+c.id+'/preview',payload);
  if(current!==c)return;
  r.frame?.remove();r.frame=null;r.value=value;r.error=null;paint();
 }
 function paint(){
  const c=current;if(!c)return;
  const {record:r,body}=c,v=r.value;
  body.replaceChildren();
  const settings=node('details','preview-authorization');
  settings.open=!v?.generation||!!r.error;
  settings.append(node('summary','','Preview source · '+(v?.entry||v?.url||'not authorized')));
  const form=node('div','preview-settings');
  if(v?.state==='entry_selection_required'){
   const choice=node('select',''),caption=node('label','','HTML file');
   for(const file of v.entries){const option=node('option','',file);option.value=file;choice.append(option);}
   caption.append(choice);
   form.append(caption,control('Open selected file',()=>authorize(c,{static:true,entry:choice.value})));
  }else{
   form.append(control('Open in Preview',()=>authorize(c,{static:true})));
  }
  const label=node('label','','Application URL'),input=node('input','');
  input.type='url';input.placeholder='http://localhost:5173';input.value=r.draft??v?.url??'';
  input.setAttribute('aria-label','Preview application URL');input.oninput=()=>r.draft=input.value;
  label.append(input);
  form.append(label,control('Authorize application server',()=>authorize(c,{url:input.value.trim()})));
  settings.append(form,node('p','hint','Authorize only a trusted application for this project. Authorization expires after one hour or backend restart.'));
  body.append(settings);
  const status=node('p','preview-status',r.error||v?.message||'Checking saved authorization…');status.setAttribute('role','status');body.append(status);
  if(v?.generation){const tools=node('div','preview-toolbar');tools.append(control('Refresh preview',async()=>{const value=await api('/studio/projects/'+c.id+'/preview/refresh',{generation:v.generation});if(current!==c)return;r.frame?.remove();r.frame=null;r.value=value;paint();}),control('Revoke preview authorization',async()=>{await api('/studio/projects/'+c.id+'/preview',{revoke:true});if(current!==c)return;r.frame?.remove();r.frame=null;await read(c);}));const link=node('a','workspace-action','Open externally ↗');link.href=v.external;link.target='_blank';link.rel='noopener';tools.append(link);body.append(tools);}
  if(v&&['server_running','ready'].includes(v.state)&&!document.body.classList.contains('preview-closed')){const reveal=!r.frame||r.generation!==v.generation;if(reveal){r.frame?.remove();r.frame=node('iframe','application-preview');r.frame.title='Live application preview';r.frame.src=v.frame;r.generation=v.generation;status.textContent='Preview loading…';clearTimeout(loadingTimer);loadingTimer=setTimeout(()=>{if(current?.record===r&&r.frame&&current.body.querySelector('.preview-status'))current.body.querySelector('.preview-status').textContent='Preview did not finish loading within 8 seconds. The browser may have blocked it. Refresh or open externally.';},8000);}const slot=node('div','preview-slot');body.append(slot);if(!r.frame.isConnected)document.body.append(r.frame);observer?.disconnect();observer=new ResizeObserver(position);observer.observe(slot);requestAnimationFrame(()=>{if(reveal&&body.closest?.('.workspace-tools'))slot.scrollIntoView({block:'nearest'});position();});}else{r.frame?.remove();r.frame=null;if(v?.state==='embedding_blocked')body.append(node('p','hint','This application cannot be embedded under its own security policy. Open externally preserves that policy.'));}
 }
 window.addEventListener('message',event=>{const c=current;if(!c||event.origin!==location.origin||event.source!==c.record.frame?.contentWindow||event.data?.type!=='workspace-preview-loaded'||event.data.projectId!==c.id||event.data.generation!==c.record.value?.generation)return;clearTimeout(loadingTimer);read(c);});
 // The owner's click on See my page is the authorization to show this project's own page.
 window.workspacePreview={cleanup,visible,async open(){const c=current;if(!c)return;try{await authorize(c,{static:true});}catch(e){if(current===c){c.record.error=e.message;paint();}}},mount(s,pane){if(!s.studioProject){cleanup();return;}const id=s.studioProject;let r=saved.get(id);if(!r){r={};saved.set(id,r);}if(current?.id!==id)cleanup();else observer?.disconnect();const old=pane.querySelector('.workspace-pane-body');old?.remove();const body=node('div','preview-body');pane.append(body);current={id,record:r,body};paint();read(current);}};
})();
