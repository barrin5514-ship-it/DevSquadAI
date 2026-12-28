// What tells one saved chat from another in the list, when their names match.
(() => {
 const plain=text=>String(text||'').replace(/\s+/g,' ').trim();
 function when(at,now){
  const day=new Date(at),today=new Date(now),start=new Date(today.getFullYear(),today.getMonth(),today.getDate()),time=day.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
  if(day>=start)return 'Today, '+time;
  if(day>=new Date(today.getFullYear(),today.getMonth(),today.getDate()-1))return 'Yesterday, '+time;
  return day.toLocaleDateString('en-US',{month:'short',day:'numeric',...(day.getFullYear()===today.getFullYear()?{}:{year:'numeric'})});
 }
 const lastAsked=chat=>{const asked=chat.messages.filter(m=>m.role==='user');return asked.length>1||asked.length&&plain(asked[0].content)!==plain(chat.title)?plain(asked.at(-1).content).slice(0,120):'';};
 const chatNote=(chat,now=Date.now())=>[chat.project&&'Project',chat.at&&when(chat.at,now),lastAsked(chat)].filter(Boolean).join(' · ');
 const sameName=(list,chat)=>chat?list.filter(c=>c.id!==chat.id&&plain(c.title).toLowerCase()===plain(chat.title).toLowerCase()).length:0;
 window.devSquadChats={chatNote,sameName};
})();
