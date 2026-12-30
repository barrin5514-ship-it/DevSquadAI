// A complete reply inside one code fence is still a complete reply.
// A finished answer sometimes misses its last bracket or has one too many. The text itself is
// complete, so only brackets outside of strings are put right. Everything is still checked after this.
export function parseReply(text){
 const raw=String(text??''),read=readReply(raw);
 if(read.value?.review?.decision==='approved'&&takenBack(raw,read))throw new SyntaxError('The approval is cut off, or the same answer also takes it back. Send one complete answer with one decision.');
 return read.value;
}

// An approval ends the build, so it counts only when it is whole and nothing after it says otherwise.
const doubt=/withdr[ae]w|retract|revok|rescind|disregard|overrul|\b(?:i reject|correction|ignore (?:the|this|that|my)|not (?:yet )?(?:ship|approved?|ready|safe)|(?:do not|don't|cannot|can't|no longer|must not) (?:ship|approve|release|accept)|changes?[ _](?:requested|required|needed|are needed))\b/i;
function takenBack(raw,{value,outside='',closed=''}){
 const decisions=[...raw.matchAll(/"decision"\s*:\s*"([^"]*)"/g)].map(m=>m[1]);
 return decisions.some(d=>d!=='approved')||closed.includes(']')||doubt.test(outside)||Object.entries(value).some(([key,said])=>(!replyLabels.has(key)||key==='ownerQuestion')&&doubt.test(key+' '+(JSON.stringify(said)??'')));
}
function readReply(text){
 const raw=unfenced(text);let first;try{return {value:JSON.parse(raw)};}catch(error){first=error;}
 // "Here is the finished step: {...} Let me know." The answer is the object, not the sentences.
 // Only one whole answer counts, so a half-sent reply or two different ones are never accepted.
 const answers=wholeObjects(raw).filter(({value:v})=>Object.hasOwn(v,'files')||Object.hasOwn(v,'review'));
 if(answers.length===1)return {value:answers[0].value,outside:raw.slice(raw.indexOf(answers[0].part)+answers[0].part.length)};
 if(answers.length)throw first;
 const pairs={'{':'}','[':']'},stack=[];let fixed='',quoted=false,closed='';
 for(let i=Math.max(0,raw.search(/\{\s*"/));i<raw.length;i++){
  const c=raw[i];
  if(quoted){fixed+=c;if(c==='\\')fixed+=raw[++i]??'';else if(c==='"')quoted=false;continue;}
  if(c==='"')quoted=true;else if(pairs[c])stack.push(pairs[c]);
  else if(c==='}'||c===']'){if(!stack.includes(c))continue;while(stack.at(-1)!==c){closed+=stack.at(-1);fixed+=stack.pop();}stack.pop();}
  fixed+=c;
 }
 if(quoted)throw first;
 const rest=stack.reverse().join('');
 try{return {value:JSON.parse(fixed+rest),closed:closed+rest};}catch{throw first;}
}
const unfenced=text=>/^\s*```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(text)?.[1]??text;

// Every complete {...} that stands in the text on its own, never one inside another.
function wholeObjects(text){
 const found=[];
 let start=text.indexOf('{');
 while(start>=0&&found.length<50){
  let depth=0,quoted=false,end=-1;
  for(let i=start;i<text.length;i++){
   const c=text[i];
   if(quoted){if(c==='\\')i++;else if(c==='"')quoted=false;continue;}
   if(c==='"')quoted=true;else if(c==='{')depth++;else if(c==='}'&&--depth===0){end=i;break;}
  }
  // Something was cut off here. It may have taken back what stands before it.
  if(end<0)return [];
  const part=text.slice(start,end+1);
  try{found.push({value:JSON.parse(part),part});}catch{if(/"(?:files|review)"\s*:/.test(part))return [];}
  start=text.indexOf('{',end+1);
 }
 // Too many to look at them all. The last one may matter most.
 return start>=0?[]:found;
}

// An AI sometimes adds a label nobody asked for, or puts testPlan beside methodEvidence
// instead of inside it. The work itself is still good. A label is dropped, never obeyed.
const replyLabels=new Set(['report','files','review','contextRequests','ownerQuestion','toolRequests','methodEvidence']);
const evidenceLabels=['testPlan','failureCheck','securityCheck','mainCheck','dataBoundary'];
export function looseLabels(data){
 if(!data||typeof data!=='object'||Array.isArray(data)||!Array.isArray(data.files))return;
 for(const key of Object.keys(data)){
  if(replyLabels.has(key))continue;
  const value=Array.isArray(data[key])&&data[key].every(v=>typeof v==='string')?data[key].join('\n'):data[key];
  if(evidenceLabels.includes(key)&&typeof value==='string'&&data.methodEvidence&&typeof data.methodEvidence==='object'&&!data.methodEvidence[key])data.methodEvidence[key]=value;
  delete data[key];
 }
}
