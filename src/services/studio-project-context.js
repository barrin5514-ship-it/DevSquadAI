import {createHash} from 'node:crypto';
import {safeWorkspaceContent} from './workspace-inspection.js';

export const projectContextRounds=3;
// Packets reach every worker by stdin or request body, so no command-line limit applies.
// Room for the starter files, every allowed read and the test evidence together: reading more must not push out what was shown.
export const packetBytes=240000;
const mapBytes=6400, initialBytes=96000, resultBytes=30000, outlineBytes=6000;
const readLimit=128*1024, searchBytes=512*1024, searchFiles=80;
const supported=name=>/\.(?:[cm]?js|jsx|tsx?|json|md|txt|html|css|scss|py|go|rs|ya?ml|toml|xml|sql|vue|svelte)$/i.test(name)||/(?:^|\/)(?:readme|license|dockerfile|makefile)$/i.test(name);
const privatePath=name=>/^references(?:\/|$)|(?:^|\/)AGENTS(?:\.override)?\.md$/i.test(name);
// Working code goes first; long notes must not push it out of the excerpt.
const prose=name=>/\.(?:md|txt)$/i.test(name)||/(?:^|\/)(?:readme|license)/i.test(name);
const unique=values=>[...new Set(values)].slice(0,40);
const fail=message=>Object.assign(Error(message),{code:'project_context_limit',stopped:true});
const bytes=value=>Buffer.byteLength(JSON.stringify(value));
const offsetOf=(value,max)=>Number.isSafeInteger(value)&&value>=0&&value<=max;

// Keep every provider packet inside the native transport's existing byte
// limit. The full test log remains in the durable execution evidence.
export function boundedProjectPacket(packet){
 if(!packet.projectContext)return packet;
 if(bytes(packet)<=packetBytes)return packet;
 const test=packet.testResults;
 const log=value=>typeof value==='string'?value.slice(0,1100):value;
 const result={...packet,files:[...packet.files],contextTruncated:true};
 if(test)result.testResults={...test,stdout:log(test.stdout),stderr:log(test.stderr),output:log(test.output),failures:test.failures?.slice(0,6).map(log),names:test.names?.slice(0,8),...(test.projectSuite?{projectSuite:{...test.projectSuite,stdout:log(test.projectSuite.stdout),stderr:log(test.projectSuite.stderr)}}:{})};
 while(result.files.length&&bytes(result)>packetBytes)result.files.pop();
 if(bytes(result)>packetBytes)throw fail('The requested project excerpts and saved evidence exceed the worker packet limit. Narrow the task or request fewer excerpts.');
 return result;
}

export function contextRequests(value){
 if(value==null||Array.isArray(value)&&!value.length)return null;
 if(!Array.isArray(value)||value.length>3)throw fail('A worker may request at most three project searches or reads at a time.');
 for(const request of value){
  if(!request||typeof request!=='object'||Object.keys(request).some(key=>!['operation','path','query','offset'].includes(key))||
   !offsetOf(request.offset??0,readLimit)||
   !(request.operation==='read'&&typeof request.path==='string'&&request.path.length<=240||
    request.operation==='search'&&typeof request.query==='string'&&request.query.trim()&&request.query.length<=120))
    throw fail('The worker returned an invalid project search or file read request.');
 }
 // A read needs only the path and a search only the words; anything else sent along is ignored.
 return value.map(({operation,path,query,offset})=>({operation,...(operation==='read'?{path}:{query}),offset:offset??0}));
}

export class StudioProjectContext {
 constructor(studio,repo,checkpointFiles){
  this.studio=studio;
  this.repo=repo;
  this.hashes=new Map(checkpointFiles);
  this.paths=[...this.hashes.keys()].filter(name=>{
   if(!supported(name)||privatePath(name))return false;
   try{safeWorkspaceContent(studio,name);return true;}catch{return false;}
  });
 }
 // Files the worker asked for before on these same files, then those that the open problems point to.
 startWith(wanted,job){
  const {problems,failedChecks,tests,testProvenance}=job.state,said=JSON.stringify([problems||[],failedChecks?tests:null]).replace(/\\+/g,'/');
  return this.paths.filter(name=>wanted.includes(name)||said.includes(name)||failedChecks&&testProvenance?.files?.some(file=>file.path===name));
 }
 text(name){
  if(!this.paths.includes(name))throw fail('File is outside the searchable project map, private, or unsupported.');
  const body=this.repo.read(name,readLimit);
  if(createHash('sha256').update(body).digest('hex')!==this.hashes.get(name))throw fail('The file changed after this stage started.');
  const content=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(body);
  if(content.includes('\0'))throw fail('Binary files cannot be sent to a worker.');
  safeWorkspaceContent(this.studio,{path:name,content});
  return {content,length:body.length};
 }
 // first: the files this step is about. They go in before anything else.
 initial(roundsRemaining,first=[]){
  const paths=[],files=[];
  let pathBytes=0,fileBytes=0;
  for(const name of this.paths){
   pathBytes+=bytes(name)+1;
   if(pathBytes>mapBytes)break;
   paths.push(name);
  }
  const outline=[];let outlined=0;
  for(const name of [...this.paths].sort((a,b)=>first.includes(b)-first.includes(a)||prose(a)-prose(b)).slice(0,200)){
   let file;
   try{file={path:name,content:this.text(name).content};}catch{continue;}
   const size=bytes(file)+1;
   if(fileBytes+size<=initialBytes){fileBytes+=size;files.push(file);continue;}
   const entry=this.describe(file);
   if(entry&&outlined+bytes(entry)<=outlineBytes){outlined+=bytes(entry)+1;outline.push(entry);}
  }
  return {files,contextTruncated:files.length<this.paths.length,projectContext:{paths,...(outline.length?{outline}:{}),totalFiles:this.paths.length,roundsRemaining,readLimitBytes:readLimit}};
 }
 // What a file offers to the rest of the project, for files too big to include.
 describe({path:name,content}){
  const exports=unique([...content.matchAll(/^\s*export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var)\s+(\w+)/gm)].map(m=>m[1])
   .concat([...content.matchAll(/^\s*export\s*\{([^}]*)\}/gm)].flatMap(m=>m[1].split(',').map(part=>part.trim().split(/\s+as\s+/).at(-1)).filter(Boolean)))
   .concat([...content.matchAll(/^\s*module\.exports\s*=\s*\{([^}]*)\}/gm)].flatMap(m=>m[1].split(',').map(part=>/^\s*(\w+)/.exec(part)?.[1]).filter(Boolean)))
   .concat([...content.matchAll(/^\s*(?:module\.)?exports\.(\w+)\s*=/gm)].map(m=>m[1])));
  const routes=unique([...content.matchAll(/['"`](\/(?:api|auth)[\w/:.-]{0,80})/g)].map(m=>m[1]));
  return exports.length||routes.length?{path:name,exports,routes}:null;
 }
 search(query,offset){
  const matches=[],needle=query.toLowerCase();
  let index=offset,scanned=0,attempts=0,unavailable=0;
  for(;index<this.paths.length&&attempts<searchFiles&&scanned<searchBytes&&matches.length<8;index++,attempts++){
   const name=this.paths[index];
   if(name.toLowerCase().includes(needle)){matches.push({path:name});continue;}
   let file;
   try{file=this.text(name);}catch{unavailable++;continue;}
   scanned+=file.length;
   if(file.content.toLowerCase().includes(needle))matches.push({path:name});
  }
  return {matches,nextOffset:index<this.paths.length?index:null,unavailable};
 }
 read(name,offset,allowance){
  const {content}=this.text(name);
  if(offset>content.length)throw fail('Read offset is beyond the end of this file.');
  const start=offset;
  let end=Math.min(content.length,offset+allowance);
  while(end>start&&bytes({content:content.slice(start,end)})>allowance)end=start+Math.floor((end-start)*0.8);
  return {path:name,content:content.slice(start,end),nextOffset:end<content.length?end:null};
 }
 respond(requests){
  // Room a short file does not need goes to the longer ones after it.
  let left=resultBytes;
  const answer=(request,waiting)=>{
   const allowance=Math.floor(left/waiting);
   try{
    const value=request.operation==='search'?this.search(request.query.trim(),request.offset??0):this.read(request.path,request.offset??0,allowance-420);
    return bytes(value)<=allowance?value:{error:'The search result exceeds its response budget. Try a narrower query.'};
   }catch(error){
    const reason=error.status===413?'File exceeds the 128 KiB safe read limit.':error.code==='project_context_limit'?error.message:'File could not be read safely as project text.';
    return {error:reason};
   }
  };
  return requests.map((request,i)=>{const value=answer(request,requests.length-i);left-=bytes(value);return value;});
 }
}
