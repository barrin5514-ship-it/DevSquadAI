import path from 'node:path';
import {isCodeFile,moduleExports,wiringProblems} from './studio-wiring.js';

// The shared blueprint: which files a build has, what each one provides and in
// which step it is written. Every worker gets the same copy, and Dev Squad
// compares it with the saved code after each Builder step.
const maxFiles=40,maxNames=16,maxBytes=6000;
const isTest=name=>/(?:^|\/)(?:tests?|verification)\/|\.test\.[cm]?js$/i.test(name);
const name=/^[A-Za-z_$][\w$]*$/;
const fit=files=>{const kept=[];let size=0;for(const file of files.slice(0,maxFiles)){size+=Buffer.byteLength(JSON.stringify(file))+1;if(size>maxBytes)break;kept.push(file);}return kept;};

// Windows treats Login.js and login.js as one file.
const same=file=>file.toLowerCase();
function cleanFile(value){
 const raw=typeof value?.file==='string'?value.file:value?.path;
 if(typeof raw!=='string'||!raw.trim()||raw.length>160)return null;
 const file=path.posix.normalize(raw.trim().replaceAll('\\','/'));
 return file.startsWith('..')||file.startsWith('/')||/^[a-z]:/i.test(file)||file==='.'?null:file;
}

export function mergeBlueprint(prior,value,steps=null){
 if(!Array.isArray(value))return prior||null;
 const files=new Map(prior?.source==='builder'?prior.files.map(entry=>[same(entry.file),entry]):[]);
 for(const entry of value.slice(0,maxFiles)){
  const file=cleanFile(entry);if(!file)continue;
  if(entry.removed===true){files.delete(same(file));continue;}
  const old=files.get(same(file)),step=Number.isSafeInteger(entry.step)&&entry.step>0&&(!steps||entry.step<=steps)?entry.step:old?.step;
  const provides=Array.isArray(entry.provides)?[...new Set(entry.provides.filter(v=>typeof v==='string').map(v=>v.trim().replace(/\(.*\)$/,'').slice(0,80)).filter(Boolean))].slice(0,maxNames):old?.provides||[];
  const purpose=typeof entry.purpose==='string'&&entry.purpose.trim()?entry.purpose.trim().slice(0,90):old?.purpose;
  files.set(same(file),{file:old?.file||file,...(step?{step}:{}),provides,...(purpose?{purpose}:{})});
 }
 return files.size?{source:'builder',files:fit([...files.values()])}:null;
}

// Files the Builder saved without listing them are added as they were built,
// so every worker always has a complete list.
export function builtBlueprint(plan,contents){
 const known=new Set(plan?.source==='builder'?plan.files.map(entry=>same(entry.file)):[]);
 const built=[...contents].filter(([file,text])=>typeof text==='string'&&isCodeFile(file)&&!isTest(file)&&!known.has(same(file))).map(([file,text])=>({file,provides:[...moduleExports(text).names].slice(0,maxNames)}));
 const planned=plan?.source==='builder'?plan.files:[];
 return planned.length||built.length?{source:planned.length?'builder':'saved files',files:fit([...planned,...built])}:null;
}

// Promises are checked once the step that should keep them is saved.
export function blueprintProblems(plan,contents,stepsDone=Infinity){
 if(plan?.source!=='builder')return [];
 const saved=new Map([...contents].map(([file,text])=>[same(file),text])),problems=[],change=' If the plan changed, return the corrected entry in methodEvidence.blueprint.';
 for(const entry of plan.files){
  if((entry.step??Infinity)>stepsDone)continue;
  if(!saved.has(same(entry.file))){problems.push('The blueprint lists '+entry.file+', but that file is missing. Add it.'+change);continue;}
  const text=saved.get(same(entry.file));
  if(typeof text!=='string'||!isCodeFile(entry.file))continue;
  const from=moduleExports(text);
  // A browser script that exports nothing keeps its promises on the page. An .mjs file has no other way than exporting.
  if(from.kind==='none'&&!/\.mjs$/i.test(entry.file))continue;
  for(const wanted of entry.provides)if(name.test(wanted)&&!from.has(wanted))problems.push(entry.file+' does not provide '+wanted+', which the blueprint promises to other files. Add it.'+change);
 }
 return problems;
}

export function projectContents(repo){
 const contents=new Map();
 for(const file of repo.list().slice(0,2000)){
  let text=null;
  if(isCodeFile(file)&&contents.size<400)try{text=repo.read(file,256*1024).toString('utf8');}catch{/* unreadable files are only known to exist */}
  contents.set(file,text);
 }
 return contents;
}

// Problems a project already had are not this build's fault. Once a build has
// saved steps of its own, such as one started before this check existed, they are.
export const problemsBeforeBuild=(plan,contents)=>plan?.current>0?[]:governanceProblems(null,contents,{final:true});

export function governanceProblems(plan,contents,{stepsDone=Infinity,final=false}={}){
 const later=new Set((plan?.files||[]).filter(entry=>(entry.step??Infinity)>stepsDone).map(entry=>entry.file));
 return [...wiringProblems(contents,{final,later}),...blueprintProblems(plan,contents,stepsDone)];
}
