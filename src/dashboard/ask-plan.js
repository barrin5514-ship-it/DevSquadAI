// The confirm screen for Send to Build. It only shows and collects the plan; nothing starts until "Build it".
(() => {
 const $=id=>document.getElementById(id),JOBS={builder:'Writes it',tester:'Tests it',reviewer:'Reviews it'};
 let open=false,questions=[],written=[],changed=()=>{};
 const lines=text=>text.split('\n').map(line=>line.replace(/^\s*[-•*]\s+/,'').trim()).filter(Boolean);
 function field(label,input){const wrap=document.createElement('label'),name=document.createElement('span');name.textContent=label;wrap.append(name,input);return wrap;}
 function show(draft,team,note){
  open=true;questions=draft.answers;written=draft.written||[...draft.must,...draft.checks];$('plan-said').value=draft.said||'';
  $('plan-name').value=draft.name;$('plan-about').value=draft.about;$('plan-users').value=draft.users;$('plan-must').value=draft.must.join('\n');$('plan-checks').value=draft.checks.join('\n');$('plan-folder').value=draft.folder||'';
  $('plan-questions').hidden=!questions.length;
  $('plan-answers').replaceChildren(...questions.map(({question,answer})=>{const input=document.createElement('input');input.value=answer;input.maxLength=1000;input.placeholder='Leave empty to let the team decide';return field(question,input);}));
  $('plan-team').replaceChildren(...Object.entries(JOBS).map(([role,label])=>{const pick=document.createElement('select');pick.dataset.role=role;pick.append(...team.workers.map(w=>new Option(w.name+(w.configured?'':' (setup missing)'),w.id)));pick.value=draft.roles?.[role]||team.roles[role];return field(label,pick);}));
  $('plan-note').textContent=note;$('plan-note').hidden=!note;
 }
 function read(){
  const must=lines($('plan-must').value),checks=lines($('plan-checks').value);
  return {said:$('plan-said').value.trim(),changed:[...must,...checks].filter(line=>!written.includes(line)),name:$('plan-name').value.trim(),about:$('plan-about').value.trim(),users:$('plan-users').value.trim(),must,checks,
   answers:questions.map(({question},i)=>({question,answer:$('plan-answers').querySelectorAll('input')[i].value.trim()})),folder:$('plan-folder').value.trim(),
   roles:Object.fromEntries([...$('plan-team').querySelectorAll('select')].map(s=>[s.dataset.role,s.value]))};
 }
 function setup({onChange,onBuild,onBack,onRewrite}){
  changed=onChange;$('plan').oninput=()=>changed(read());
  $('plan').onsubmit=event=>{event.preventDefault();onBuild(read());};
  $('plan-back').onclick=onBack;$('plan-again').onclick=()=>{if(confirm('Write the plan again from the chat? Your changes on this page will be replaced.'))onRewrite();};
 }
 window.devSquadPlan={show,setup,active:()=>open,close(){open=false;},busy(on){for(const item of $('plan').elements)item.disabled=on;$('plan-build').textContent=on?'Starting…':'Build it';}};
})();
