// The Team tab's model lines: which exact model each AI uses, and what is newer.
(() => {
 const node=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const EVERY=300000;let value=null,error=null,loading=null,at=0,host=null;
 const day=iso=>new Date(iso).toLocaleDateString(undefined,{month:'short',day:'numeric'});
 const known=(row)=>!row?.model?(row?.id==='claude-code'?'Model shown after its next turn':'Model not reported yet'):row.name+(row.follows?' · now '+row.follows:'');
 const detail=row=>!row?.model?'':row.model+(row.source==='last_run'?', reported by its last turn'+(row.usedAt?' on '+day(row.usedAt):''):row.source==='default'?', the model Codex picks for this account':', set in Dev Squad');
 function news(row){
  if(!row)return null;const update=row.update?'Update Claude Code from '+row.update.installed+' to '+row.update.latest+': open PowerShell and run & "$HOME\\.local\\bin\\claude.exe" update':'';
  if(row.newer)return {strong:true,text:row.newer.name+' is out. '+(row.id==='claude-code'?update||'Claude Code has not used it yet.':row.id.startsWith('codex-')?'Codex does not offer it to this account yet.':'Dev Squad still uses the older one.')};
  return update?{strong:false,text:update}:null;
 }
 function paint(){
  if(!host)return;let fresh=false;
  for(const line of host.querySelectorAll('.agent-model')){
   const row=value?.rows.find(r=>r.id===line.dataset.agent),tell=news(row);line.replaceChildren();line.hidden=!row&&!!value;
   line.append(node('span','',value?known(row):error?'Model could not be read':'Checking the model…'));line.title=detail(row);
   if(tell){fresh||=tell.strong;line.append(node('span',tell.strong?'model-news':'model-update',tell.text));}
  }
  const foot=host.querySelector('.model-check');
  if(foot){
   foot.replaceChildren(node('span','',loading?'Checking for newer models…':error||(value?.problem?'The list of newest models could not be reached.'+(value.checkedAt?' Showing '+day(value.checkedAt)+'.':''):value?.checkedAt?'Newest models checked '+day(value.checkedAt)+'.':'')));
   const again=node('button','workspace-action','Check again');again.type='button';again.disabled=!!loading;again.onclick=()=>load(true);foot.append(again);
  }
  const tab=document.getElementById('panel-tab-team');if(tab){tab.classList.toggle('has-news',fresh);if(fresh)tab.setAttribute('aria-label','Team, newer model available');else tab.removeAttribute?.('aria-label');}
 }
 function load(check=false){
  if(loading)return loading;
  loading=(async()=>{try{value=await api(check?'/studio/models/check':'/studio/models',check?{}:undefined);error=null;}catch(e){error=e.message;}finally{at=Date.now();loading=null;paint();}})();
  paint();return loading;
 }
 // Drawn again with every team change; read again only now and then, or when a run ends.
 function show(target,{ended=false}={}){host=target;target.append(node('div','model-check'));paint();if(ended||Date.now()-at>EVERY)load();}
 window.workspaceModels={show,load};
})();
