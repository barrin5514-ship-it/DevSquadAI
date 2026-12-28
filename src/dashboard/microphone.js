// Microphone button shared by Ask and Build. Your words go into the message box to check; nothing is sent.
// The sound goes only to Dev Squad on this computer.
(() => {
 const LONGEST=180000,RATE=16000,buttons=new Map();
 let on=null; // The one recording in progress: {key, phase, since, recorder, stream, timer}

 async function call(route,options={}){
  const session=await fetch('/api/console/session');if(!session.ok)throw Error('Could not open a Dev Squad session. Refresh the page.');
  const response=await fetch(route,{...options,headers:{...options.headers,'x-dashboard-token':(await session.json()).data.token}}),result=await response.json().catch(()=>null);
  if(!response.ok)throw Error(result?.error?.message||'Something went wrong. Try again.');
  return result.data;
 }
 const available=call('/api/ask/speech').then(data=>data.ready&&!!navigator.mediaDevices?.getUserMedia).catch(()=>false);

 function paint(){
  const seconds=on?Math.floor((Date.now()-on.since)/1000):0;
  for(const [key,{button}] of buttons){
   const mine=on?.key===key,listening=mine&&on.phase==='listening';
   button.textContent=listening?'■ Done '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):mine?(on.phase==='writing'?'Writing…':'Starting…'):'🎤 Talk';
   button.title=listening?'Stop and turn your words into text':'Speak instead of typing. Your voice stays on this computer.';
   button.setAttribute('aria-label',listening?'Done talking':mine?button.textContent:'Talk instead of typing');
   button.classList.toggle('listening',listening);button.disabled=!!on&&!listening;
  }
 }
 function release(job){clearInterval(job.timer);job.stream?.getTracks().forEach(track=>track.stop());}
 function finish(job,problem){release(job);on=null;paint();if(problem)buttons.get(job.key)?.error(problem);}

 // Browsers record in a compressed format. Whisper needs plain 16 kHz sound.
 async function wav(blob){
  const reader=new AudioContext();let sound;
  try{sound=await reader.decodeAudioData(await blob.arrayBuffer());}finally{reader.close();}
  const plain=new OfflineAudioContext(1,Math.max(1,Math.ceil(Math.min(sound.duration,LONGEST/1000)*RATE)),RATE),source=plain.createBufferSource();
  source.buffer=sound;source.connect(plain.destination);source.start();
  const samples=(await plain.startRendering()).getChannelData(0),out=new DataView(new ArrayBuffer(44+samples.length*2));
  const word=(at,value)=>{for(let i=0;i<value.length;i++)out.setUint8(at+i,value.charCodeAt(i));};
  word(0,'RIFF');out.setUint32(4,36+samples.length*2,true);word(8,'WAVEfmt ');out.setUint32(16,16,true);out.setUint16(20,1,true);out.setUint16(22,1,true);
  out.setUint32(24,RATE,true);out.setUint32(28,RATE*2,true);out.setUint16(32,2,true);out.setUint16(34,16,true);word(36,'data');out.setUint32(40,samples.length*2,true);
  samples.forEach((value,i)=>out.setInt16(44+i*2,Math.max(-1,Math.min(1,value))*32767,true));
  return out.buffer;
 }
 async function start(key){
  const job=on={key,phase:'starting',since:Date.now()},parts=[];buttons.get(key).error('');paint();
  try{
   job.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
   job.recorder=new MediaRecorder(job.stream);
  }catch(error){
   return finish(job,error.name==='NotAllowedError'?'The browser is blocking the microphone. Click the icon just left of the web address, allow the microphone, then try again.':error.name==='NotFoundError'?'No microphone was found.':'The microphone could not be started. Another program may be using it.');
  }
  job.recorder.ondataavailable=event=>parts.push(event.data);
  job.recorder.onstop=async()=>{
   release(job);job.phase='writing';paint();
   try{
    const text=await words(new Blob(parts));
    finish(job);buttons.get(key).insert(text);
   }catch(error){finish(job,error instanceof TypeError?'Lost the connection to Dev Squad.':error.name==='EncodingError'?'That recording was too short. Click Talk, speak, then click Done.':error.message);}
  };
  job.recorder.start();job.phase='listening';job.since=Date.now();
  job.timer=setInterval(()=>{if(Date.now()-job.since>=LONGEST)stop();else paint();},500);paint();
 }
 function stop(){if(on?.phase==='listening'&&on.recorder.state==='recording')on.recorder.stop();}

 // A page may redraw its box while you talk: the newest button for the same key takes over.
 const words=async blob=>(await call('/api/ask/speech',{method:'POST',headers:{'content-type':'audio/wav'},body:await wav(blob)})).text;
 window.devSquadMic={words,button(key,{insert,error}){
  const button=document.createElement('button');button.type='button';button.className='quiet talk';button.hidden=true;
  button.onclick=()=>on?stop():start(key);
  buttons.set(key,{button,insert,error});paint();available.then(yes=>{button.hidden=!yes;});
  return button;
 },join:(before,text)=>(before.trimEnd()+' '+text).trimStart()};
})();
