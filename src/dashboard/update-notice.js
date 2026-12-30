// Says whether this Dev Squad runs the newest code on this computer, and restarts it when asked.
(()=>{
 const pill=document.getElementById('version'),bar=document.getElementById('update'),words=document.getElementById('update-words'),go=document.getElementById('update-restart');
 if(!pill||!bar||!words||!go)return;
 let restarting=false;
 const look=async()=>{const response=await fetch('/api/console/update',{cache:'no-store'});if(!response.ok)throw Error('No answer');return (await response.json()).data;};
 async function refresh(){
  if(restarting)return;
  let now;try{now=await look();}catch{return;}
  if(restarting)return;
  pill.hidden=false;pill.textContent=now.older?now.changing?'Update being made':'Older version':'Newest version';
  bar.hidden=!now.older||now.changing;go.hidden=!now.canRestart;go.disabled=false;
  if(!bar.hidden)words.textContent=now.canRestart?'Dev Squad has an update. You are still on the older version.':'Dev Squad has an update. To get it, close the Dev Squad window and open it again from your desktop.';
 }
 go.addEventListener('click',async()=>{
  if(restarting)return;restarting=true;go.disabled=true;words.textContent='Checking the update…';
  try{
   const session=await fetch('/api/console/session');if(!session.ok)throw Error('Could not reach Dev Squad. Refresh the page.');
   const response=await fetch('/api/console/update/restart',{method:'POST',headers:{'Content-Type':'application/json','X-Dashboard-Token':(await session.json()).data.token},body:'{}'}),result=await response.json().catch(()=>null);
   if(!response.ok)throw Error(result?.error?.message||'Dev Squad could not restart.');
   words.textContent='Restarting. This page refreshes by itself.';
   const before=result.data.runId,until=Date.now()+60000;
   while(Date.now()<until){
    await new Promise(done=>setTimeout(done,700));
    try{if((await look()).runId!==before)return location.reload();}catch{/* Still starting. */}
   }
   throw Error('Dev Squad did not come back. Open it again from your desktop.');
  }catch(error){words.textContent=error instanceof TypeError?'Lost the connection to Dev Squad. Open it again from your desktop.':error.message;restarting=false;go.disabled=false;}
 });
 refresh();setInterval(refresh,30000);addEventListener('focus',refresh);
})();
