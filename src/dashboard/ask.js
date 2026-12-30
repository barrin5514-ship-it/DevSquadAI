// Ask page: plain chat with the local model. Chats are kept in this browser only.
(() => {
 const $=id=>document.getElementById(id),KEY='devsquad.ask.chats.v1',MODEL_KEY='devsquad.ask.model.v1',WEB_KEY='devsquad.ask.web.v1',OPEN_KEY='devsquad.ask.open.v1',REPLY_TOKENS=4096,WEB_CHARS=15000;
 let token='',exaKey=false,canDraw=false,canEdit=false,canSwap=false,models=[],chat=null,running=null;

 // One damaged chat must not stop the page from opening. Whatever can be read is kept.
 const readable=m=>m&&['user','assistant'].includes(m.role)&&typeof m.content==='string';
 const repair=c=>c&&typeof c==='object'&&typeof c.id==='string'?{...c,title:typeof c.title==='string'?c.title:'Untitled chat',messages:Array.isArray(c.messages)?c.messages.filter(readable):[]}:null;
 function load(){try{const list=JSON.parse(localStorage.getItem(KEY)||'[]');return Array.isArray(list)?list.map(repair).filter(Boolean):[];}catch{return [];}}
 function store(list){try{localStorage.setItem(KEY,JSON.stringify(list));return true;}catch{return false;}}
 // Re-read before writing so a second Ask tab does not lose its chats.
 function save(item){const saved=store([item,...load().filter(c=>c.id!==item.id)]);drawChats();return saved;}
 function showError(text){$('error').textContent=text;$('error').hidden=!text;}
 function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}

 // Model text is only ever added as text, never as HTML.
 // Links come from the search results, never from the model's own words.
 function link(url,text,label){const a=el('a','',text);a.href=/^https?:\/\//i.test(url)?url:'#';a.target='_blank';a.rel='noopener noreferrer';if(label)a.title=label;return a;}
 function inline(host,text,sources=[]){
  for(const part of text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|\[\d\])/)){
   const source=/^\[\d\]$/.test(part)&&sources[part[1]-1];
   if(source){host.append(link(source.url,part,source.title));continue;}
   if(/^`[^`]+`$/.test(part))host.append(el('code','',part.slice(1,-1)));
   else if(/^\*\*[^*]+\*\*$/.test(part)){const strong=el('strong');inline(strong,part.slice(2,-2).replaceAll('`',''),sources);host.append(strong);}
   else if(part)host.append(part);
  }
 }
 function prose(host,text,sources){inline(host,text.replace(/^#{1,6}\s+(.+)$/gm,(_,title)=>'**'+title.replaceAll('**','')+'**').replace(/^(\s*)[*-]\s+/gm,'$1• '),sources);}
 function write(host,text,sources){
  host.replaceChildren();let last=0;
  for(const m of text.matchAll(/```[^\n`]*\n([\s\S]*?)(?:```|$)/g)){
   prose(host,text.slice(last,m.index).trim(),sources);
   const pre=el('pre');pre.append(el('code','',m[1].replace(/\n$/,'')));host.append(pre);last=m.index+m[0].length;
  }
  prose(host,text.slice(last).trim(),sources);
 }

 // A tile whose picture will not load removes itself.
 function tile(url,image,title,cls){
  const a=link(url,'',title),img=el('img');a.className=cls;img.alt=title;img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>{const box=a.parentElement;a.remove();if(box&&!box.children.length)box.replaceWith(el('p','note','None of these could be loaded.'));};
  // YouTube answers with a tiny grey picture when a video no longer exists.
  if(cls==='video')img.onload=()=>{if(img.naturalWidth<=120)img.onerror();};
  img.src=image;
  a.append(img,el('span','',title));return a;
 }
 function found(web){
  const box=el('div','found'),add=(title,cls,items)=>{if(!items?.length)return;const part=el(cls==='sources'?'ol':'div',cls);part.append(...items);box.append(el('h2','',title),part);};
  add('Pictures','pictures',web.images?.map(i=>tile(i.url,i.image,i.title,'picture')));
  add('Videos','videos',web.videos?.map(v=>tile('https://www.youtube.com/watch?v='+encodeURIComponent(v.id),'https://i.ytimg.com/vi/'+encodeURIComponent(v.id)+'/hqdefault.jpg',v.title,'video')));
  add('Pages used','sources',web.sources?.map(s=>{const row=el('li');row.append(link(s.url,s.title),el('span','',' '+new URL(s.url).hostname.replace(/^www\./,'')+(s.date?' · '+s.date:'')));return row;}));
  box.append(el('p','note',[web.note,'Searched the web for “'+web.query+'”.'].filter(Boolean).join(' ')));return box;
 }
 // Pictures made on this computer: open one full size, or save a copy.
 function made(names,title){
  const box=el('div','found'),grid=el('div','pictures made');
  grid.append(...names.map((name,i)=>{
   const url=location.origin+'/ask/pictures/'+encodeURIComponent(name),card=el('figure','picture'),open=link(url,'','Open full size'),img=el('img'),save=el('a','','Save');
   img.alt='Picture '+(i+1)+': '+title;img.loading='lazy';img.src=url;img.onerror=()=>card.replaceChildren(el('p','note','This picture is no longer on this computer.'));
   save.href=url;save.download='picture-'+name.slice(0,8)+'.png';save.setAttribute('aria-label','Save picture '+(i+1));
   open.append(img);card.append(open,save);
   if(canEdit){const change=el('button','','Edit');change.type='button';change.setAttribute('aria-label','Edit picture '+(i+1));change.onclick=()=>editPicture(async()=>{const response=await fetch(url);if(!response.ok)throw Error('This picture is no longer on this computer.');return response.blob();});card.append(change);}
   return card;
  }));
  box.append(grid);return box;
 }
 function bubble(message){
  const box=el('article','message '+message.role),body=el('div','body');box.append(body);
  if(message.role==='user'){
   body.textContent=message.content;
   if(message.files){const row=el('div','files');row.append(...message.files.names.map(n=>files.chip(n)));box.prepend(row);if(message.files.pictures)files.load(message.files.key).then(data=>{if(data?.images.length)row.prepend(...data.images.slice(0,4).map(image=>{const c=files.chip({name:'',kind:''},image).firstChild;return c;}));});}
   return {box,body};
  }
  write(body,message.content,message.web?.sources);if(message.web)box.append(found(message.web));if(message.pictures)box.append(made(message.pictures,message.about));
  const foot=el('footer'),copy=el('button','','Copy');copy.type='button';
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(message.content);copy.textContent='Copied';}catch{copy.textContent='Copy failed';}setTimeout(()=>{copy.textContent='Copy';},1500);};
  foot.append(copy,el('span','',[message.model,message.speed&&message.speed+' tokens/s',message.note].filter(Boolean).join(' · ')));box.append(foot);
  return {box,body};
 }
 function drawChats(){
  $('chats').replaceChildren(...load().map(item=>{
   const row=el('li'),open=el('button'),note=chatNote(item),remove=el('button','','×');open.type=remove.type='button';
   open.append(el('span','chat-name',item.title));if(note)open.append(el('span','chat-last',note));open.title=item.title+(note?'\n'+note:'');open.setAttribute('aria-current',String(item.id===chat?.id));open.onclick=()=>openChat(item.id);
   remove.setAttribute('aria-label','Delete '+item.title);remove.disabled=running?.chat.id===item.id;
   remove.onclick=()=>{if(!confirm('Delete "'+item.title+'"? This cannot be undone.'))return;store(load().filter(c=>c.id!==item.id));files.forget(item.messages.flatMap(m=>m.files?.key||[]));if(chat?.id===item.id)chat=null;draw();};
   row.append(open,remove);return row;
  }));
 }
 function controls(){$('send').hidden=!!running;$('stop').hidden=!running;$('send').disabled=!ready()||!files.ready();$('attach').hidden=$('attach-folder').hidden=drawing();$('attach').disabled=$('attach-folder').disabled=!!running;$('tray').hidden=drawing()||!files.count();$('model').disabled=$('web').disabled=$('picture').disabled=$('shape').disabled=!!running;$('picture-choice').hidden=!canDraw||editing();$('web').parentElement.hidden=editing();$('shape-choice').hidden=!drawing()||editing();$('edit-picture').hidden=!canEdit||editing();$('edit-picture').disabled=!!running;$('messages').hidden=(editing()||plan.active())&&!running;$('plan').hidden=!plan.active()||!!running;$('composer').hidden=document.querySelector('.hint').hidden=plan.active()&&!running;$('to-project').hidden=!!running||editing()||plan.active()||!models.length;$('open-project').hidden=!chat?.project;if(chat?.project)$('open-project').href='/team#project/'+chat.project.projectId+'/chat/'+chat.project.chatId;$('editor').hidden=!editing()||!!running;}
 const {chatNote,sameName}=window.devSquadChats,plan=window.devSquadPlan,files=window.devSquadFiles,editor=window.devSquadEditor,editing=()=>editor.active();
 async function editPicture(read){if(running)return;showError('');try{await editor.open(await read());$('input').focus();if(canSwap){const {data}=await(await request('/api/ask/characters')).json();if(editing())editor.choices(data.characters);}}catch(error){showError(error instanceof TypeError?'Lost the connection to Dev Squad.':error.message);}}
 const drawing=()=>editing()||canDraw&&$('picture').checked,ready=()=>drawing()||!!models.length;
 function reach(){$('input').placeholder=editing()?editor.character()?'Describe how they look or stand, like “standing, smiling”…':'Describe what should be in the painted part…':drawing()?'Describe the picture…':'Ask anything…';$('reach').textContent=editing()?''+(editor.character()?'Paint over the whole person to replace. The new one will look similar, not identical. ':'')+'Makes 3 versions to choose from, free and offline, usually in 2 to 3 minutes. Only the painted part changes, and your own file stays as it is.':drawing()?'Makes 3 pictures to choose from, free and offline, usually in 2 to 3 minutes. They are kept in the data/pictures folder of Dev Squad.':$('web').checked?'Web search is on: your question goes to free search services (Exa'+(exaKey?' with your key':'')+' and Parallel), and pictures load from their own websites. Follow-ups may include names from this chat.':'Runs on your laptop, free and offline.';$('input').maxLength=drawing()?1000:budget();}
 function draw(){
  try{sessionStorage.setItem(OPEN_KEY,chat?.id||'');}catch{/* A refresh then starts on a new chat. */}
  $('title').textContent=chat?.title||'New chat';
  $('messages').replaceChildren(...(chat?chat.messages.map(m=>bubble(m).box):[el('p','empty','What would you like to know?')]));
  if(running&&running.chat===chat){const box=el('article','message assistant');running.body=el('div','body');running.body.classList.toggle('waiting',!running.text);write(running.body,running.text||running.wait,running.web?.sources);box.append(running.body);if(running.pictures.length)box.append(made(running.pictures,running.about));$('messages').append(box);}
  drawChats();controls();$('messages').scrollTop=$('messages').scrollHeight;
 }
 function openChat(id){if(!running)editor.close();plan.close();chat=running?.chat.id===id?running.chat:load().find(c=>c.id===id)||null;showError('');draw();$('input').focus();}

 async function request(route,options={}){
  for(let attempt=0;;attempt++){
   if(!token){const session=await fetch('/api/console/session',{signal:options.signal});if(!session.ok)throw Error('Could not open a Dev Squad session. Refresh the page.');token=(await session.json()).data.token;}
   const response=await fetch(route,{...options,headers:{'content-type':'application/json',...options.headers,'x-dashboard-token':token}});
   // A restarted server issues a new token, so refresh it once.
   if(response.status===403&&!attempt){token='';continue;}
   if(!response.ok)throw Error((await response.json().catch(()=>null))?.error?.message||'Something went wrong. Try again.');
   return response;
  }
 }
 const context=()=>models.find(m=>m.name===$('model').value)?.context||4096;
 // Roughly three characters per token, leaving room for the reply.
 const budget=()=>Math.max(3000,(context()-REPLY_TOKENS)*3-($('web').checked?WEB_CHARS:0));
 function recent(messages){
  let used=0,seen=0,start=messages.length-1;
  for(let i=start;i>=0&&messages.length-i<200;i--){used+=messages[i].content.length+(messages[i].files?.size||0);seen+=messages[i].files?.pictures||0;if((used>budget()||seen>16)&&i<messages.length-1)break;start=i;}
  while(messages[start].role!=='user')start++;
  return {list:messages.slice(start),dropped:start>0};
 }
 // Saved attachments go along with the messages they belong to.
 const packed=list=>Promise.all(list.map(async({role,content,files:f})=>{const data=f&&await files.load(f.key);return {role,content,...(data?.files?{files:data.files}:{}),...(data?.images.length?{images:data.images}:{})};}));
 async function connect(){
  try{
   const {data}=await(await request('/api/ask/status')).json();
   const wanted=$('model').value||localStorage.getItem(MODEL_KEY);models=data.models;exaKey=data.exaKey;canDraw=!!data.pictures;canEdit=!!data.edits;canSwap=!!data.swaps;files.allowEdit(canEdit?file=>editPicture(async()=>file):null);reach();
   $('model').replaceChildren(...models.map(m=>new Option(m.name+' ('+Math.round(m.context/1024)+'K)',m.name)));
   if(models.some(m=>m.name===wanted))$('model').value=wanted;
   $('input').maxLength=drawing()?1000:budget();
   $('status').textContent=!data.running?'○ Ollama is off':models.length?'● Ready':'○ No model';
   showError(!data.running?'Ollama is not running. Open the Ollama app, then come back to this page.':models.length?'':'my-ai-fast and my-ai are not installed in Ollama.');
  }catch(error){models=[];$('status').textContent='○ Not connected';showError(error instanceof TypeError?'Dev Squad is not running. Start it, then refresh this page.':error.message);}
  controls();
 }

 async function ask(text,change=null,attached=null){
  const target=chat||={id:crypto.randomUUID(),title:text.replace(/\s+/g,' ').slice(0,60),messages:[]},draws=drawing(),model=draws?'Made on this laptop':$('model').value,web=$('web').checked;
  const key=attached&&crypto.randomUUID();if(attached)try{await files.save(key,attached.data);}catch{files.restore(attached.taken);if(!target.messages.length)chat=null;$('input').value=text;return showError('This browser is out of space for files. Delete an old chat and try again.');}
  target.at=Date.now();target.messages.push({role:'user',content:text,...(attached?{files:{key,names:attached.names,size:attached.size,pictures:attached.pictures}}:{})});
  const history=recent(target.messages),job=running={chat:target,text:'',web:null,pictures:[],about:text,status:'',wait:draws?'Getting ready…':attached?'Reading your files. Pictures and videos can take up to a minute…':'Waiting for the model…',body:null,stop:new AbortController()};
  const pictured=note=>({role:'assistant',content:(change?(change.character?'Swapped in the character. ':'Changed the painted part. ')+job.pictures.length+' version'+(job.pictures.length===1?'':'s'):'Made '+job.pictures.length+' picture'+(job.pictures.length===1?'':'s')+' of')+': '+text,model,note,pictures:job.pictures,about:text});
  let end=null,problem='',frame=0;showError('');save(target);draw();
  const paint=()=>{frame=0;if(!job.body?.isConnected||!job.text)return;const box=$('messages'),follow=box.scrollHeight-box.scrollTop-box.clientHeight<80;job.body.classList.remove('waiting');write(job.body,job.text,job.web?.sources);if(follow)box.scrollTop=box.scrollHeight;};
  // Ollama answers one request at a time, so explain a long wait instead of looking frozen.
  const slow=setTimeout(()=>{if(job.status||draws||attached)return;job.wait='Still waiting. The model is starting up, or it is busy with another chat, such as one in the Ollama app.';if(!job.text&&job.body)write(job.body,job.wait);},8000);
  try{
   const list=draws?[]:await packed(history.list),heavy=list.some(m=>m.files||m.images);
   const response=await request(change?'/api/ask/edits':draws?'/api/ask/pictures':'/api/ask/chat',{method:'POST',signal:job.stop.signal,...(change?{headers:{'content-type':'image/png','x-edit':encodeURIComponent(JSON.stringify({prompt:text,area:change.area,character:change.character}))}}:heavy?{headers:{'content-type':'application/x-ask+json'}}:{}),body:change?change.file:JSON.stringify(draws?{prompt:text,shape:$('shape').value}:{model,messages:list,web})});
   const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();let buffer='';
   for(;;){
    const {value,done}=await reader.read();if(done)break;
    const lines=(buffer+value).split('\n');buffer=lines.pop();
    for(const line of lines){const part=JSON.parse(line);if(part.error)problem=part.error;if(part.web)job.web=part.web;if(part.picture){job.pictures.push(part.picture);/* Closing the page now must not lose it. */save({...target,messages:[...target.messages,pictured('Incomplete')]});if(chat===target)draw();}if(part.status){job.status=job.wait=part.status;if(!job.text&&job.body)write(job.body,job.wait);}if(part.text)job.text+=part.text;if(part.done)end=part;}
    frame||=requestAnimationFrame(paint);
   }
   if(!end&&!problem)problem=draws?'Picture making was cut off. Try again.':'The reply was cut off. Try again.';
  }catch(error){if(error.name!=='AbortError')problem=error instanceof TypeError?'Lost the connection to Dev Squad.':error.message;}
  clearTimeout(slow);cancelAnimationFrame(frame);running=null;if(change&&job.pictures.length)editor.close();
  const note=[!end&&(problem?'Incomplete':'Stopped'),end?.cut&&'Reached the length limit. Say "continue" for more',!draws&&history.dropped&&'Older messages were left out to fit',attached?.cut&&'Only the first part of the files fit'].filter(Boolean).join(' · ');
  if(job.pictures.length)target.messages.push(pictured(note));
  else if(job.text.trim())target.messages.push({role:'assistant',content:job.text.trim(),model,speed:end?.speed,note,...(job.web?{web:job.web}:{})});
  else{ // Nothing came back: return the question to the box so it is easy to resend.
   target.messages.pop();if(chat===target&&!$('input').value)$('input').value=text;if(attached){files.forget([key]);files.restore(attached.taken);}
   if(!target.messages.length){store(load().filter(c=>c.id!==target.id));if(chat===target)chat=null;}
  }
  if(target.messages.length&&!save(target))problem='This browser is out of space for saved chats. Delete an old chat to keep saving.';
  draw();if(problem)showError(problem);
 }

 // Send to Build. The plan is kept with the chat, so changes to it survive a refresh.
 async function planChat(again){
  const target=chat;if(running)return;if(!target?.messages.some(m=>m.role==='assistant'))return showError('There is nothing to turn into a project yet. Plan it in this chat first, or open a saved chat on the left.');showError('');
  try{
   const team=(await(await request('/api/console/studio/plan-team')).json()).data;
   if(again||target.plan?.messages!==target.messages.length){
    const history=recent(target.messages),job=running={chat:target,text:'',web:null,pictures:[],wait:'Writing up the plan. This usually takes under a minute…',body:null,stop:new AbortController()};plan.close();draw();
    try{
     const {data}=await(await request('/api/ask/plan',{method:'POST',signal:job.stop.signal,headers:{'content-type':'application/x-ask+json'},body:JSON.stringify({model:$('model').value,messages:await packed(history.list)})})).json();
     const {questions,...draft}=data,note=[target.messages.reduce((n,m)=>n+(m.role==='user'?m.content.length+2:0),0)>8000&&'You wrote a lot, so only the newest part of your own words is on this page.',history.dropped&&'This chat is long, so its oldest messages were not read. Check that nothing from the start is missing.',target.messages.some(m=>m.files)&&'Files you attached were read for this plan, but they are not sent to the team. You can add them on the Build page.'].filter(Boolean).join(' ');
     const words=target.messages.filter(m=>m.role==='user').map(m=>m.content.trim()).join('\n\n');
     target.plan={...draft,written:[...draft.must,...draft.checks],said:words.slice(-8000),answers:questions.map(question=>({question,answer:''})),requestId:crypto.randomUUID(),messages:target.messages.length,note};save(target);
    }finally{running=null;}
   }
   if(chat===target){
    // Without a pick the usual team is shown, so this can never hold up a build.
    const {about,must,checks,answers}=target.plan;try{team.pick=(await(await request('/api/console/studio/plan-team',{method:'POST',body:JSON.stringify({plan:{about,must:[...must,...answers.map(a=>a.answer)],checks}})})).json()).data;}catch{}
    const twins=sameName(load(),target),note=chatNote(target);$('plan-from').textContent='Written from your chat “'+target.title+'”'+(note?' ('+note.replace(/[.\s]+$/,'')+').':'.')+(twins?' You have '+(twins===1?'another chat':twins+' other chats')+' with this name, so check that this is the right one.':'');plan.show(target.plan,team,target.plan.note);draw();$('plan-title').focus();$('plan').scrollTop=0;}else draw();
  }catch(error){draw();if(error.name!=='AbortError')showError(error instanceof TypeError?'Lost the connection to Dev Squad.':error.message);}
 }
 async function buildPlan({name,folder,roles,teamChosen,...details}){
  const target=chat;showError('');plan.busy(true);
  try{
   const {data}=await(await request('/api/console/studio/plan-builds',{method:'POST',body:JSON.stringify({requestId:target.plan.requestId,name,roles,plan:details,...(folder?{folder}:{})})})).json();
   target.project=data;delete target.plan;save(target);plan.close();plan.busy(false);draw();location.href='/team#project/'+data.projectId+'/chat/'+data.chatId;
  }catch(error){plan.busy(false);showError(error instanceof TypeError?'Lost the connection to Dev Squad. Press Build it again; it will not start twice.':error.message);}
 }
 plan.setup({onChange:draft=>{if(!chat?.plan)return;Object.assign(chat.plan,draft);save(chat);},onBuild:buildPlan,onBack:()=>{plan.close();showError('');draw();},onRewrite:()=>planChat(true)});
 $('to-project').onclick=()=>planChat(false);

 const grow=()=>{const box=$('input');box.style.height='auto';box.style.height=box.scrollHeight+2+'px';};
 $('composer').onsubmit=event=>{event.preventDefault();const loose=!drawing()&&files.count()>0,text=$('input').value.trim()||(loose?'What is in this?':'');if(!text||running||!ready()||loose&&!files.ready())return;const go=change=>{let attached=null;if(loose)try{attached=files.take(budget()-text.length-500);}catch(error){return showError(error.message);}$('input').value='';grow();ask(text,change,attached).finally(grow);};if(editing())editor.take().then(change=>{if(!running)go(change);}).catch(error=>showError(error.message));else go();};
 $('input').oninput=grow;
 $('send').before(window.devSquadMic.button('ask',{insert:text=>{$('input').value=window.devSquadMic.join($('input').value,text);grow();$('input').focus();},error:showError}));
 $('input').onkeydown=event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();$('composer').requestSubmit();}};
 $('stop').onclick=()=>running?.stop.abort();
 $('edit-picture').onclick=()=>$('edit-file').click();
 $('edit-file').onchange=()=>{const [file]=$('edit-file').files;$('edit-file').value='';if(file)editPicture(async()=>file);};
 files.setup({changed:()=>controls(),error:showError});
 editor.onChange(()=>{reach();controls();});
 $('new').onclick=()=>{if(!running)editor.close();plan.close();files.clear();chat=null;showError('');draw();$('input').focus();};
 $('model').onchange=()=>{try{localStorage.setItem(MODEL_KEY,$('model').value);}catch{/* The choice still applies to this visit. */}$('input').maxLength=drawing()?1000:budget();};
 $('picture').onchange=()=>{if($('picture').checked)$('web').checked=false;reach();controls();};
 $('web').onchange=()=>{if($('web').checked)$('picture').checked=false;controls();try{localStorage.setItem(WEB_KEY,$('web').checked?'on':'off');}catch{/* The choice still applies to this visit. */}reach();};
 try{$('web').checked=localStorage.getItem(WEB_KEY)==='on';}catch{/* Off is the safe default. */}
 reach();
 window.addEventListener('storage',event=>{
  if(event.key!==KEY)return;
  // Take in what another tab added to this chat, so the next save here keeps it.
  const newer=!running&&chat&&load().find(c=>c.id===chat.id);if(newer&&JSON.stringify(newer)!==JSON.stringify(chat)){chat=newer;draw();}else drawChats();
 });
 window.addEventListener('focus',()=>{if(!running&&!models.length)connect();});
 // A refresh comes back to the chat this tab was in.
 try{chat=load().find(c=>c.id===sessionStorage.getItem(OPEN_KEY))||null;}catch{/* Start on a new chat. */}
 draw();connect();
})();
