import {StringDecoder} from 'node:string_decoder';

const finishReasons=new Set(['stop','length','tool_calls','function_call','content_filter','insufficient_system_resource']);
// Token-sized events repeat the JSON envelope. Bound that transport overhead
// separately from the answer and decoded delta data we accept.
export const deepseekStreamLimits=Object.freeze({answer:2000000,payload:4000000,raw:32000000,frame:131072,events:131072,base:2000000,overhead:1024,duration:600000});
export function streamLimits(overrides={}){
 const limits={...deepseekStreamLimits,...overrides};
 for(const key of Object.keys(limits))if(!(key in deepseekStreamLimits)||!Number.isSafeInteger(limits[key])||limits[key]<1||limits[key]>deepseekStreamLimits[key]*4)throw Error('Invalid DeepSeek stream limit: '+key);
 if(limits.answer>limits.payload||limits.base>limits.raw)throw Error('Inconsistent DeepSeek stream limits');
 return Object.freeze(limits);
}

// Keep only visible answer text in memory. Diagnostics contain fixed labels and flags.
export function deepseekStream(onProgress=()=>{},overrides={}){
 let pending='',text='',usage=null,finish=null,model=null,done=false,last=0,failedCheck=null,limitKind=null;
 const decoder=new StringDecoder('utf8');
 const fail=(check,message)=>{failedCheck=check;const error=Error(message);error.code=check;throw error;};
 const limits=streamLimits(overrides),{answer:ANSWER_LIMIT,payload:PAYLOAD_LIMIT,raw:RAW_LIMIT}=limits;
 let consumed=0,usefulEvents=0,peakPendingBytes=0;
 const allowance=()=>Math.min(RAW_LIMIT,limits.base+usefulEvents*limits.overhead+payloadBytes);
 const wireCheck=()=>{if(consumed>allowance()){limitKind='wire';fail('body_limit','Stream overhead exceeded its adaptive safety allowance');}};
 let answerBytes=0,rawBytes=0,payloadBytes=0,eventCount=0;
 return {
  metadata(){return {failedCheck,limitKind,completionObserved:done,finishReason:finishReasons.has(finish)?finish:finish===null?null:'unrecognized',usageReported:usage!==null,visibleAnswerBytes:answerBytes,rawStreamBytes:rawBytes,payloadBytes,eventCount,peakPendingBytes,wireAllowance:allowance(),limits};},
  observedUsage(expectedModel){
   if(model!==expectedModel||!usage)return null;
   const count=n=>Number.isSafeInteger(n)&&n>=0?n:null;
   const observed={input:count(usage.prompt_tokens),output:count(usage.completion_tokens),total:count(usage.total_tokens)};
   return Object.values(observed).some(n=>n!==null)?observed:null;
  },
  write(value){
   rawBytes+=value.length;if(rawBytes>RAW_LIMIT){limitKind='wire';fail('body_limit','Raw stream exceeded its bounded safety limit');}
   const decoded=decoder.write(value);let start=0,index;
   while((index=decoded.indexOf('\n',start))!==-1){
    const segment=decoded.slice(start,index),size=Buffer.byteLength(pending)+Buffer.byteLength(segment);
    peakPendingBytes=Math.max(peakPendingBytes,size);
    if(size>limits.frame){limitKind='frame';fail('body_limit','Stream frame exceeded its safety limit');}
    const line=pending+segment;pending='';start=index+1;consumed+=size+1;
    eventCount++;if(eventCount>limits.events){limitKind='events';fail('body_limit','Stream event count exceeded its safety limit');}
    if(!line.startsWith('data:')){wireCheck();continue;}

    const raw=line.slice(5).trim();if(raw==='[DONE]'){done=true;wireCheck();continue;}if(!raw){wireCheck();continue;}
    let data;try{data=JSON.parse(raw);}catch(error){failedCheck='event_json';throw error;}
    if(data.error)fail('stream_error','Provider stream error');
    if(data.model)model=data.model;if(data.usage)usage=data.usage;
    const choice=data.choices?.[0];if(choice?.delta?.tool_calls)fail('unexpected_tools','Unexpected tool activity');
    if(choice?.delta){
     if(Object.values(choice.delta).some(v=>typeof v==='string'&&v.length))usefulEvents++;
     payloadBytes+=Buffer.byteLength(JSON.stringify(choice.delta),'utf8');
     if(payloadBytes>PAYLOAD_LIMIT){limitKind='payload';fail('body_limit','Decoded stream data exceeded its bounded payload safety limit');}
    }
    if(typeof choice?.delta?.content==='string'){
     answerBytes+=Buffer.byteLength(choice.delta.content,'utf8');if(answerBytes>ANSWER_LIMIT)fail('answer_limit','Visible answer exceeded its bounded response limit');
     text+=choice.delta.content;
    }
    wireCheck();
    if(choice?.finish_reason)finish=choice.finish_reason;
    if(text.length-last>=128){last=text.length;onProgress({progress:'Received '+text.length+' visible-answer characters; waiting for the complete response.',receivedCharacters:text.length});}
   }
   const tail=decoded.slice(start);const size=Buffer.byteLength(pending)+Buffer.byteLength(tail);
   peakPendingBytes=Math.max(peakPendingBytes,size);
   if(size>limits.frame){limitKind='frame';fail('body_limit','Stream frame exceeded its safety limit');}
   pending+=tail;
   if(consumed+size>allowance()){limitKind='wire';fail('body_limit','Unfinished stream exceeded its adaptive allowance');}
  },
  end(){
   if(pending.trim())fail('unfinished_frame','Stream ended inside an event');
   if(!done||!finish)fail(!done?'missing_done':'missing_finish_reason','Stream ended without confirmed completion');
   return {model,usage,choices:[{finish_reason:finish,message:{content:text}}]};
  }
 };
}
