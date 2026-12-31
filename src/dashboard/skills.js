// Skills page: know-how the owner keeps for the team. Text only; nothing here starts a worker.
(() => {
 // Reads a skill file: an optional name and description between --- lines, then the text.
 function readFile(raw,filename=''){
  const text=raw.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n'),head=/^---\n([\s\S]*?)\n---\n?/.exec(text),line=key=>new RegExp('^'+key+':[ \\t]*(.+)$','mi').exec(head?.[1]||'')?.[1].trim().replace(/^(["'])(.*)\1$/,'$2')||'';
  const name=line('name')||/^#\s+(.+)$/m.exec(text)?.[1]||filename.replace(/\.[^.]+$/,''),about=line('description');
  return {name:name.replace(/[-_]+/g,' ').trim().slice(0,80),words:line('words').slice(0,400),text:((about?about+'\n\n':'')+(head?text.slice(head[0].length):text)).trim()};
 }
 function edit(start,limits,done){
  const d=window.workspaceControls.dialog(start.id?'Change skill':'New skill');
  const name=field('Name',start.name||'','text',{max:limits.name}),words=field('Use it when the request mentions',(Array.isArray(start.words)?start.words.join(', '):start.words)||'','text',{required:false,max:limits.words,placeholder:'booking, appointment, time slot'}),text=field('What the team should know',start.text||'','textarea');
  text.input.rows=12;const count=p('','hint'),size=()=>{const over=text.input.value.length-limits.text;count.textContent=over>0?'Too long by '+over.toLocaleString('en-US')+' characters. Shorten it before saving.':text.input.value.length.toLocaleString('en-US')+' of '+limits.text.toLocaleString('en-US')+' characters';};text.input.oninput=size;size();
  if(!start.id){const pick=el('input');pick.type='file';pick.accept='.md,.txt,text/markdown,text/plain';pick.setAttribute('aria-label','Fill in from a skill file');pick.onchange=async()=>{const [file]=pick.files;if(!file)return;if(file.size>200000){count.textContent='That file is too large to be a skill.';return;}const found=readFile(await file.text(),file.name);name.input.value=found.name;words.input.value=found.words;text.input.value=found.text;size();};const wrap=el('label','field');wrap.append(el('span','','Fill in from a file (optional)'),pick);d.body.append(wrap,p('Read a file from someone else before you save it. Your team will follow what it says.','hint'));}
  d.body.append(name.wrap,words.wrap,p('Put commas between them. Leave this empty to use the skill in every build.','hint'),text.wrap,count);
  d.action('Save skill',async()=>{await api('/studio/skills',{...(start.id?{id:start.id}:{}),name:name.input.value,words:words.input.value,text:text.input.value});d.close();await done(start.id?'Skill changed. It is used from the next request on.':'Skill saved. It is used from the next request on.');});
 }
 async function mount(root){
  const box=el('section','skills-page');root.append(box);
  async function load(message){
   let data;try{data=await api('/studio/skills');}catch(error){box.replaceChildren(callout(error.message,true));return;}
   if(!box.isConnected)return;if(message)notify(message);
   const top=panel('Your team’s skills',button('Add a skill',()=>edit({},data.limits,load),'primary'));
   top.append(p('A skill is a page of know-how. When a request mentions its words, Dev Squad gives it to the Builder, Tester and Reviewer. At most three are used at a time, plus the design skills when people will see the result on a screen. The chat shows which. A skill is only text. It cannot run anything.'));
   const list=el('ul','skill-list');
   for(const k of data.skills){
    const row=el('li',k.on?'':'off'),on=el('input'),label=el('label','skill-switch'),more=el('details'),actions=el('div','actions');on.type='checkbox';on.checked=k.on;
    on.onchange=()=>guard(async()=>{try{await api('/studio/skills/'+encodeURIComponent(k.id)+'/turn',{on:on.checked});}finally{await load();[...box.querySelectorAll('input[type=checkbox]')].find(x=>x.dataset.id===k.id)?.focus();}});on.dataset.id=k.id;
    label.append(on,el('strong','',k.name));
    actions.append(button('Change',()=>edit(k,data.limits,load),'quiet'));
    if(!k.builtIn||k.changed)actions.append(button(k.builtIn?'Put the original back':'Remove',()=>window.workspaceControls.confirm(k.builtIn?'Put the original back?':'Remove “'+k.name+'”?',k.builtIn?'Your changes to “'+k.name+'” will be lost.':'This cannot be undone. Finished projects are not affected.',k.builtIn?'Put it back':'Remove skill',async()=>{await api('/studio/skills/'+encodeURIComponent(k.id)+'/remove',{});await load();}),'quiet'));
    more.append(el('summary','','Read it'),el('pre','skill-text',k.text),actions);
    row.append(label,p((k.builtIn?k.changed?'Came with Dev Squad, changed by you':'Came with Dev Squad':'Yours')+' · '+(k.words.length?'Used when a request mentions: '+k.words.join(', '):'Used in every build')+(k.screens?' · Also used when the project already has pages':''),'hint'),more);list.append(row);
   }
   top.append(list);box.replaceChildren(top);
  }
  await load();
 }
 // From a finished build that needed fixes. The owner edits and saves it, or closes it.
 async function fromBuild(chatId){const [draft,{limits}]=await Promise.all([api('/studio/chats/'+chatId+'/lesson'),api('/studio/skills')]);if(!draft){notify('Nothing went wrong in this build that could become a skill.');return;}edit(draft,limits,message=>notify(message));}
 window.workspaceSkills={mount,fromBuild,readFile};
})();
