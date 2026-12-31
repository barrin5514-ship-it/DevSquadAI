// The Changes tab: what the latest request changed, file by file. Read only.
(() => {
 const node=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const AROUND=3,MOST=1500,saved=new Map();let current=null;
 const lines=text=>text===null?[]:text.replace(/\n$/,'').split('\n');
 // Equal starts and ends are set aside first, so a small edit in a long file stays exact.
 function compare(before,after){
  const a=lines(before),b=lines(after);let head=0,tail=0;
  while(head<a.length&&head<b.length&&a[head]===b[head])head++;
  while(tail<a.length-head&&tail<b.length-head&&a[a.length-1-tail]===b[b.length-1-tail])tail++;
  const same=list=>list.map(text=>({kind:'same',text})),left=a.slice(head,a.length-tail),right=b.slice(head,b.length-tail);
  const middle=left.length&&right.length?window.workspaceCode.diff(left.join('\n'),right.join('\n'),4000000):[...left.map(text=>({kind:'removed',text})),...right.map(text=>({kind:'added',text}))];
  const rows=[...same(a.slice(0,head)),...middle,...same(tail?a.slice(-tail):[])];
  let x=0,y=0;for(const row of rows){if(row.kind!=='added')x++;if(row.kind!=='removed')y++;row.line=row.kind==='removed'?x:y;}
  return {rows,added:rows.filter(r=>r.kind==='added').length,removed:rows.filter(r=>r.kind==='removed').length};
 }
 function counts(added,removed){const n=node('span','change-counts');n.append(node('span','count-added','+'+added),node('span','count-removed','−'+removed));n.setAttribute('aria-label',added+' lines added, '+removed+' removed');return n;}
 function drawRows(rows){
  const box=node('div','change-lines'),near=new Uint8Array(rows.length);
  rows.forEach((row,i)=>{if(row.kind!=='same')for(let k=Math.max(0,i-AROUND);k<=Math.min(rows.length-1,i+AROUND);k++)near[k]=1;});
  let skipped=0,shown=0;const gap=()=>{if(skipped)box.append(node('div','change-gap',skipped+(skipped===1?' line':' lines')+' the same'));skipped=0;};
  for(const [i,row] of rows.entries()){
   if(!near[i]){skipped++;continue;}gap();
   if(shown++>=MOST){box.append(node('div','change-gap','Only the first '+MOST.toLocaleString('en-US')+' lines are shown. Open the file to see the rest.'));return box;}
   const line=node('div','change-line '+row.kind),mark=node('span','change-mark',row.kind==='added'?'+':row.kind==='removed'?'−':' ');
   line.append(node('span','change-number',String(row.line)),mark,window.workspaceCode.highlight(row.text));box.append(line);
  }
  gap();return box;
 }
 function paint(){
  const c=current;if(!c)return;const {body,record:r}=c;body.replaceChildren();
  if(r.error){body.append(node('p','panel-error',r.error));const again=node('button','workspace-action','Try again');again.type='button';again.onclick=()=>load(c,true);body.append(again);return;}
  if(!r.files){body.append(node('p','panel-empty',c.id?'Loading changes…':'Open a chat to see what it changed.'));return;}
  if(!r.files.length){body.append(node('p','panel-empty','No files have changed yet. When the team saves its work, each change shows up here.'));return;}
  const total=r.files.reduce((sum,f)=>({added:sum.added+(f.added||0),removed:sum.removed+(f.removed||0)}),{added:0,removed:0}),top=node('div','change-summary');
  top.append(node('strong','',r.files.length+(r.files.length===1?' file changed':' files changed')),counts(total.added,total.removed));body.append(top,node('p','panel-note',r.latestRequest?'By your latest request.':'Since this chat started.'));
  for(const file of r.files){
   const item=node('details','change-file'),title=node('summary',''),slash=file.path.lastIndexOf('/'),name=node('span','change-name');
   if(slash>=0)name.append(node('span','change-folder',file.path.slice(0,slash+1)));name.append(node('span','',file.path.slice(slash+1)));name.title=file.path;title.append(name);
   if(file.status==='added')title.append(node('span','change-new','New'));if(!file.hidden)title.append(counts(file.added,file.removed));item.append(title);
   const fill=()=>{if(!item.open||item.dataset.filled)return;item.dataset.filled='1';item.append(file.hidden?node('p','panel-empty',file.hidden):drawRows(file.rows));};
   item.ontoggle=()=>{item.open?r.open.add(file.path):r.open.delete(file.path);fill();};item.open=r.open.has(file.path);fill();body.append(item);
  }
 }
 async function load(c,force=false){
  const r=c.record;if(!c.id||!force&&r.version===c.version&&(r.files||r.loading))return;
  r.version=c.version;r.loading=true;const turn=r.turn=(r.turn||0)+1;if(force){r.error=null;if(current===c)paint();}
  try{const value=await api('/studio/chats/'+encodeURIComponent(c.id)+'/changes');if(r.turn!==turn)return;const first=!r.files;r.files=value.files.map(f=>f.hidden?f:{...f,...compare(f.before,f.after),before:undefined,after:undefined});r.latestRequest=value.latestRequest;r.error=null;if(first&&r.files.length)r.open.add(r.files[0].path);}
  catch(error){if(r.turn!==turn)return;r.error=error.message;}
  finally{if(r.turn===turn)r.loading=false;}
  if(current?.record===r)paint();
 }
 window.workspaceChanges={compare,mount(state,host){const id=state.studioChat||null,key=id||'none';if(!saved.has(key))saved.set(key,{open:new Set()});const body=node('div','panel-changes');host.append(body);current={id,body,record:saved.get(key),version:state.data.studio.chats.find(c=>c.id===id)?.version??null};paint();load(current);},update(job){if(current?.id===job?.id&&job.version!==current.version){current.version=job.version;load(current);}},cleanup(){current=null;}};
})();
