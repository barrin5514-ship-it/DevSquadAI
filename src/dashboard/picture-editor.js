// Paint-over editor for the Ask page. The picture stays in this page until Send; the original file is never changed.
(() => {
 const MOST=1069000,LONGEST=1536,SHORTEST=256;
 const $=id=>document.getElementById(id),surface=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 let base=null,strokes=[],stroke=null,changed=()=>{},character=null;

 function trace(pen,color){
  pen.strokeStyle=pen.fillStyle=color;pen.lineCap=pen.lineJoin='round';
  for(const {size,points} of strokes){
   pen.lineWidth=size;pen.beginPath();
   if(points.length===1){pen.arc(...points[0],size/2,0,Math.PI*2);pen.fill();continue;}
   points.forEach((point,i)=>i?pen.lineTo(...point):pen.moveTo(...point));pen.stroke();
  }
 }
 // The paint is drawn solid first, then laid over the picture once, so overlaps do not get darker.
 function draw(){
  const view=$('canvas'),pen=view.getContext('2d'),paint=surface(view.width,view.height);trace(paint.getContext('2d'),'#ff4f9a');
  pen.drawImage(base,0,0);pen.globalAlpha=0.55;pen.drawImage(paint,0,0);pen.globalAlpha=1;
  $('undo').disabled=$('clear').disabled=!strokes.length;
 }
 function spot(event){const view=$('canvas'),box=view.getBoundingClientRect();return [(event.clientX-box.left)*view.width/box.width,(event.clientY-box.top)*view.height/box.height];}
 function begin(event){
  if(!base||event.button)return;event.preventDefault();$('canvas').setPointerCapture(event.pointerId);
  // The brush is a share of the picture, so it feels the same on small and large pictures.
  stroke={size:Math.max(base.width,base.height)*$('brush').value/100,points:[spot(event)]};strokes.push(stroke);draw();
 }
 function move(event){if(!stroke)return;const between=event.getCoalescedEvents?.();for(const e of between?.length?between:[event])stroke.points.push(spot(e));draw();}
 function end(){stroke=null;}

 async function open(blob){
  let picture;try{picture=await createImageBitmap(blob);}catch{throw Error('That picture could not be opened. Use a JPG, PNG or WebP file.');}
  const {width,height}=picture,scale=Math.min(1,Math.sqrt(MOST/(width*height)),LONGEST/Math.max(width,height)),w=Math.floor(width*scale/8)*8,h=Math.floor(height*scale/8)*8;
  if(Math.min(w,h)<SHORTEST){picture.close();throw Error('That picture is too small or too narrow to edit.');}
  base=surface(w,h);const pen=base.getContext('2d');pen.fillStyle='#fff';pen.fillRect(0,0,w,h);pen.imageSmoothingQuality='high';pen.drawImage(picture,0,0,w,h);picture.close();
  strokes=[];stroke=null;choices([]);$('canvas').width=w;$('canvas').height=h;draw();changed();
 }
 function close(){base=null;strokes=[];stroke=null;changed();}

 // Characters come from pictures Ask made from a description.
 function choose(name){character=name;for(const b of $('characters').children)b.setAttribute('aria-pressed',String((b.dataset.name||null)===name));changed();}
 function choices(names){
  $('swap').hidden=!names.length;
  $('characters').replaceChildren(...[null,...names].map((name,i)=>{const b=document.createElement('button');b.type='button';b.onclick=()=>choose(name);if(!name){b.textContent='None';return b;}b.dataset.name=name;b.setAttribute('aria-label','Character '+i);const img=document.createElement('img');img.alt='';img.loading='lazy';img.src='/ask/pictures/'+encodeURIComponent(name);img.onerror=()=>b.remove();b.append(img);return b;}));
  choose(null);
 }

 // One PNG: the picture on top and the painted area, white on black, underneath.
 async function take(){
  if(!strokes.length)throw Error('Paint over the part you want to change first.');
  const {width,height}=base,both=surface(width,height*2),pen=both.getContext('2d'),paint=surface(width,height),brush=paint.getContext('2d',{willReadFrequently:true});
  brush.fillStyle='#000';brush.fillRect(0,0,width,height);trace(brush,'#fff');
  const dots=brush.getImageData(0,0,width,height).data;let left=width,top=height,right=-1,bottom=-1;
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=4)if(dots[i]>127){if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;if(y>bottom)bottom=y;}
  if(right<0)throw Error('Paint over the part you want to change first.');
  pen.drawImage(base,0,0);pen.drawImage(paint,0,height);
  return {file:await new Promise(resolve=>both.toBlob(resolve,'image/png')),area:{x:left,y:top,w:right-left+1,h:bottom-top+1},...(character?{character}:{})};
 }
 const view=$('canvas');view.onpointerdown=begin;view.onpointermove=move;view.onpointerup=view.onpointercancel=end;
 $('undo').onclick=()=>{strokes.pop();draw();};$('clear').onclick=()=>{strokes=[];draw();};$('close-editor').onclick=close;
 window.devSquadEditor={choices,character:()=>character,open,close,take,active:()=>!!base,onChange:fn=>{changed=fn;}};
})();
