import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {ApiError} from '../middleware/errors.js';
import {transaction,hasVisibleText,shorten} from '../middleware/ai-validation.js';
import {selectedMedia} from './studio-media.js';
import {hashText} from './project-files.js';
import {safeWorkspaceContent} from './workspace-inspection.js';

const editable=['ready','paused','stopped'],MAX_PROMPT=100000,MAX_GOAL=250000;
// Text attachments are stored with their message, never written into project source.
function attachment(studio,projectId,file){
 studio.team.fields(file,['name','content','kind','path','bytes','mime','hash'],['name']);
 if(!['image','video','text',undefined,null].includes(file.kind))throw new ApiError(400,'Attach a text or code file, an image or a video. Other kinds are not supported.');
 if(file.kind==='image'||file.kind==='video'){
  const relative=String(file.path||'');if(!/^references\/[a-f0-9-]{36}\.(?:png|jpe?g|webp|gif|mp4|webm|mov)$/i.test(relative))throw new ApiError(400,'The saved image or video attachment is invalid');
  if(/\.(?:mp4|webm|mov)$/i.test(relative)!==(file.kind==='video')||file.mime&&!String(file.mime).startsWith(file.kind+'/'))throw new ApiError(400,'That attachment is not the kind of file it says it is. Attach it again.');
  const root=studio.root(projectId).root,target=path.join(root,relative);if(!target.startsWith(path.join(root,'references')+path.sep)||!fs.existsSync(target)||!fs.lstatSync(target).isFile())throw new ApiError(400,'The saved image or video attachment is missing');
  const data=fs.readFileSync(target),hash=createHash('sha256').update(data).digest('hex'),limit=file.kind==='image'?25*1024*1024:200*1024*1024;if(!data.length||data.length>limit||hash!==file.hash)throw new ApiError(400,'The saved image or video attachment changed or exceeds its limit');
  return {name:path.basename(String(file.name||relative)),path:relative,bytes:data.length,mime:String(file.mime||''),kind:file.kind,hash};
 }
 if(typeof file.name!=='string'||file.name.includes('/')||!/^.+\.(?:[cm]?js|jsx|tsx?|json|md|txt|html|css|py|go|rs|ya?ml)$/i.test(file.name))throw new ApiError(400,'Attach a small text or code file with a supported extension');
 studio.root(projectId).resolve(file.name);
 if(typeof file.content!=='string'||file.content.includes('\0')||Buffer.byteLength(file.content)>4096)throw new ApiError(400,'Each text attachment must be text and at most 4 KB');
 if(!file.content.trim())throw new ApiError(400,'The file '+file.name+' is empty. Choose a file with text in it.');
 return {name:file.name,content:file.content,bytes:Buffer.byteLength(file.content),hash:hashText(file.content)};
}
function readableText(file){
 try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(file));}
 catch{throw new ApiError(400,path.basename(file)+' is damaged or is not plain text, so it was not added. Save it as UTF-8 text and try again.');}
}
export function createSession(studio,projectId,body){
 studio.team.fields(body,[]);return studio.create(projectId,'',true);
}
export function saveMessage(studio,id,body,{inTransaction=false}={}){
 studio.team.fields(body,['text','attachments','references','submissionId'],['text','submissionId']);
 if(!hasVisibleText(body.text)||body.text.length>MAX_PROMPT)throw new ApiError(400,'Write a message of at most '+MAX_PROMPT.toLocaleString()+' characters');
 if(typeof body.submissionId!=='string'||!/^[a-zA-Z0-9-]{1,100}$/.test(body.submissionId))throw new ApiError(400,'Invalid message submission');
 if(!Array.isArray(body.attachments||[])||(body.attachments||[]).length>2||!Array.isArray(body.references||[])||(body.references||[]).length>3)throw new ApiError(400,'Use at most two attachments and three project references');
 const save=()=>{
  let chat=studio.get(id);studio.assertKept(chat.project_id);const original=chat,prior=studio.db.prepare("SELECT chat_id,content FROM studio_events WHERE kind IN ('message','message_queued') AND json_extract(content,'$.submissionId')=?").get(body.submissionId);
  const requestHash=hashText(JSON.stringify([body.text,body.attachments||[],body.references||[]]));
  if(prior){if(prior.chat_id!==id&&JSON.parse(prior.content).sourceChatId!==id)throw new ApiError(409,'This message belongs to another session');if(JSON.parse(prior.content).requestHash!==requestHash)throw new ApiError(409,'Message submission already used for different content');return studio.detail(prior.chat_id);}
  const followup=['awaiting_owner','accepted'].includes(chat.status);
  if(followup&&(!chat.state.review||!studio.detail(id).events.some(e=>e.kind==='independent_review'&&e.content.artifactHash===chat.state.review.artifactHash)))throw new ApiError(409,'No completed review record is available for a follow-up task');
  const active=['running','stopping'].includes(chat.status);if(!followup&&!active&&!editable.includes(chat.status))throw new ApiError(409,'Stop active work before adding a message.');
  const rawAttachments=body.attachments||[];if(rawAttachments.filter(f=>f&&(f.kind==='image'||f.kind==='video')).length>1)throw new ApiError(400,'Attach at most one image or video per Send.');
  const attachments=rawAttachments.map(f=>attachment(studio,chat.project_id,f)),repo=studio.root(chat.project_id);
  const references=(body.references||[]).map(relative=>{const target=repo.resolve(relative);if(!fs.existsSync(target)||!fs.statSync(target).isFile()||fs.statSync(target).size>4096)throw new ApiError(400,'Choose an existing project text file of at most 4 KB');return {...attachment(studio,chat.project_id,{name:relative.split('/').at(-1),content:readableText(target)}),path:relative};});
  const text=body.text.trim(),mediaInput=selectedMedia(attachments,text),goal=!followup&&chat.state.goal?chat.state.goal+'\nOwner follow-up: '+text:text;
  if(goal.length>MAX_GOAL)throw new ApiError(400,'This conversation is full. Start a new session to keep worker context bounded.');
  const content={text,attachments,references,submissionId:body.submissionId,requestHash,...(followup?{sourceChatId:id,reviewContext:{sourceChatId:id,reviewer:original.state.roles.reviewer,goal:original.state.goal,review:original.state.review,tests:original.state.tests}}:{})};safeWorkspaceContent(studio,content);
  if(active){studio.event(chat.id,'message_queued',{...content,requestId:chat.request_id,stage:chat.state.phase,summary:'Saved for the next safe checkpoint.'});return studio.detail(chat.id);}
  if(followup){
   // Keep the conversation and its immutable review events, but start a new task attempt.
   const roles=studio.roleManager.validate(original.state.pendingRoles||original.state.roles,[]);
   chat={...original,state:{...original.state,roles,pendingRoles:null,goal:'',authors:[],tests:null,review:null,testProvenance:null,runApproval:null,failure:null,alert:null,currentAgent:null,activeExecutionId:null,writeAccess:null,requestId:null,builderCompleted:false,corrections:0,problems:[],repeat:{key:null,count:0,streaks:{}}}};
   delete chat.state.acceptedAt;
   studio.db.prepare('UPDATE studio_chats SET status=?,request_id=? WHERE id=? AND version=?').run('ready','followup-pending-'+randomUUID(),chat.id,original.version);
   studio.event(chat.id,'followup_origin',{sourceChatId:id,sourceRequestId:original.request_id,artifactHash:original.state.review.artifactHash,summary:'New Builder task in this conversation. Earlier reviews and owner decisions remain in history.'});
  }
  const explicitlyNamed=studio.db.prepare("SELECT 1 FROM studio_file_operations WHERE action='session_renamed' AND status='complete' AND json_extract(detail,'$.chatId')=? LIMIT 1").get(chat.id);
  studio.db.prepare('UPDATE studio_chats SET title=?,state=?,version=version+1,updated_at=? WHERE id=? AND version=?').run(chat.state.goal||explicitlyNamed?chat.title:shorten(text,100),JSON.stringify({...chat.state,goal,phase:'builder',tests:null,review:null,...(followup?{developmentMethod:null,developmentMethodGoal:null,methodEvidence:null,methodBaseline:null,methodRegressionName:null,builderVerification:null,verificationPlan:null,blueprint:null,blueprintBaseline:null,blueprintFix:null,askedAgain:null,plan:null,earlierTests:null}:{}),...(mediaInput||chat.state.mediaInput?{mediaInput}:{})}),new Date().toISOString(),chat.id,chat.version);
  studio.event(chat.id,'message',content);return studio.detail(chat.id);
 };
 return inTransaction?save():transaction(studio.db,save);
}
export function conversationContext(studio,id,maxBytes=16000){
 const files=[],reviews=[];let bytes=0,truncated=false;
 const all=studio.detail(id).events,applied=new Set(all.filter(e=>e.kind==='queued_message_applied').map(e=>e.content.messageId));
 for(const event of all.filter(e=>e.kind!=='message_queued'||applied.has(e.id)))for(const file of [...(event.content.attachments||[]),...(event.content.references||[])]){if(typeof file.content!=='string')continue;const size=Buffer.byteLength(file.content);if(bytes+size>maxBytes){truncated=true;continue;}bytes+=size;files.push({name:file.path||file.name,content:file.content,hash:file.hash});}
 for(const event of studio.detail(id).events){const review=event.content.reviewContext;if(!review)continue;const size=Buffer.byteLength(JSON.stringify(review));if(bytes+size>maxBytes){truncated=true;reviews.push({sourceChatId:review.sourceChatId,artifactHash:review.review?.artifactHash,contextOmitted:true});continue;}bytes+=size;reviews.push(review);}
 return {files,reviews,truncated};
}

export function instructionQueue(events){
 const queue=new Map();
 for(const event of events){
  const value=event.content;
  if(event.kind==='message_queued')queue.set(event.id,{id:event.id,text:value.text,requestId:value.requestId||null,stage:value.stage||null,submittedAt:event.created_at,status:'queued',version:0});
  const item=queue.get(value.messageId);
  if(!item)continue;
  if(event.kind==='instruction_edited')Object.assign(item,{text:value.text,status:'queued',reason:null,version:item.version+1});
  if(event.kind==='instruction_cancelled')Object.assign(item,{status:'cancelled',version:item.version+1});
  if(event.kind==='instruction_blocked')Object.assign(item,{status:'needs_clarification',reason:value.reason});
  if(event.kind==='queued_message_applied')Object.assign(item,{status:'applied',planItemId:value.planItemId||null});
  if(event.kind==='instruction_completed'&&item.planItemId===value.planItemId)item.status='completed';
 }
 const items=[...queue.values()];
 for(const item of items){
  const saved=item.planItemId&&events.find(event=>event.kind==='plan_item_completed'&&event.content.planItemId===item.planItemId);
  if(saved&&item.status==='applied')item.status='in_progress';
 }
 return items;
}
export function editInstruction(studio,id,messageId,body){
 studio.team.fields(body,['version','text','cancel'],['version']);
 return transaction(studio.db,()=>{
  const item=studio.detail(id).instructionQueue.find(entry=>entry.id===messageId);
  if(!item||!['queued','needs_clarification'].includes(item.status)||item.version!==body.version)throw new ApiError(409,'This instruction is no longer pending at that version.');
  if(body.cancel===true&&body.text===undefined)studio.event(id,'instruction_cancelled',{messageId},'owner');
  else{
   if(body.cancel!==undefined||!hasVisibleText(body.text)||body.text.length>MAX_PROMPT)throw new ApiError(400,'Enter a valid instruction.');
   const text=body.text.trim();
   safeWorkspaceContent(studio,{text});
   studio.event(id,'instruction_edited',{messageId,text},'owner');
  }
  return studio.detail(id);
 });
}
