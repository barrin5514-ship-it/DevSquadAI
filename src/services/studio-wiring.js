import path from 'node:path';

// Finds code that uses a name another project file does not provide, without
// running anything. It only reports what it is sure of: a file whose exports
// cannot be read exactly is treated as providing everything.
const isCode=name=>/\.[cm]?js$/i.test(name);
const generated=/(?:^|\/)(?:node_modules|dist|build|generated|coverage|\.[^/]+)\//i;
export const isCodeFile=name=>isCode(name)&&!generated.test(name);
const word='[A-Za-z_$][\\w$]*';

// Blanks out comments and, unless keepText is set, the inside of strings. Every position stays the same.
export function mask(source,{keepText=false}={}){
 const out=source.split(''),hide=(from,to)=>{for(let i=from;i<to&&i<out.length;i++)if(out[i]!=='\n')out[i]=' ';},blank=(from,to)=>{if(!keepText)hide(from,to);};
 const template=start=>{
  let i=start+1,from=i;
  while(i<source.length){
   if(source[i]==='\\'){i+=2;continue;}
   if(source[i]==='`'){blank(from,i);return i+1;}
   // The part inside ${ } is real code, so it stays readable.
   if(source[i]==='$'&&source[i+1]==='{'){blank(from,i+1);i=from=code(i+2,true);continue;}
   i++;
  }
  blank(from,i);return i;
 };
 const quoted=start=>{let i=start+1;while(i<source.length&&source[i]!==source[start]&&source[i]!=='\n')i+=source[i]==='\\'?2:1;return i+1;};
 const regexEnd=start=>{
  let i=start+1,inClass=false;
  for(;i<source.length&&source[i]!=='\n';i++){
   if(source[i]==='\\'){i++;continue;}
   if(source[i]==='[')inClass=true;else if(source[i]===']')inClass=false;
   else if(source[i]==='/'&&!inClass)return i+1;
  }
  return -1;
 };
 // Reads code up to the end, or up to the } that closes a template part.
 const code=(start,inner)=>{
 let i=start,before='',depth=0;
 while(i<source.length){
  const c=source[i],next=source[i+1];
  if(inner&&c==='{')depth++;
  if(inner&&c==='}'&&!depth--)return i+1;
  if(c==='/'&&next==='/'){let end=source.indexOf('\n',i);if(end<0)end=source.length;hide(i,end);i=end;continue;}
  if(c==='/'&&next==='*'){let end=source.indexOf('*/',i+2);end=end<0?source.length:end+2;hide(i,end);i=end;continue;}
  if(c==='"'||c==="'"){const end=quoted(i);blank(i+1,end-1);i=end;before=c;continue;}
  if(c==='`'){i=template(i);before=c;continue;}
  if(c==='/'&&(!before||/[(,=:[!&|?{;+\-*%~^<>]/.test(before)||/(?:^|[^\w$.])(?:return|typeof|case|in|of|delete|void|throw|new)\s*$/.test(source.slice(Math.max(0,i-12),i)))){
   const end=regexEnd(i);if(end>0){blank(i+1,end-1);i=end;before='/';continue;}
  }
  if(!/\s/.test(c))before=c;
  i++;
 }
 return i;
 };
 code(0,false);
 return out.join('');
}

function objectKeys(masked,open){
 let depth=0,from=open+1;const parts=[];
 for(let i=open;i<masked.length;i++){
  const c=masked[i];
  if('{[('.includes(c))depth++;
  else if('}])'.includes(c)){depth--;if(!depth){parts.push(masked.slice(from,i));break;}}
  else if(c===','&&depth===1){parts.push(masked.slice(from,i));from=i+1;}
 }
 const names=[];let sure=depth===0;
 for(const part of parts.map(text=>text.trim()).filter(Boolean)){
  const key=new RegExp('^(?:(?:async|get|set)\\s+(?=[\\w$*])|\\*\\s*)*('+word+')\\s*(?=[:,(=]|$)').exec(part)?.[1];
  if(key)names.push(key);else sure=false;
 }
 return {names,sure};
}

// The rest of  export const a=1, b=2;  after the first name.
function moreNames(masked,from){
 const names=[],name=new RegExp('\\s*('+word+')\\s*(?=[=,;]|$|\\n)','y'),next=/\s*(?:export|import|const|let|var|function|class|async\s+function|if|for|while|switch|try|return|throw)\b/y;
 let depth=0,sure=true;
 for(let i=from;i<masked.length;i++){
  const c=masked[i];
  if('{[('.includes(c))depth++;
  else if('}])'.includes(c)){if(!depth)break;depth--;}
  else if(depth)continue;
  else if(c===';')break;
  else if(c==='\n'){next.lastIndex=i;if(next.test(masked))break;}
  else if(c===','){name.lastIndex=i+1;const found=name.exec(masked)?.[1];if(found)names.push(found);else sure=false;}
 }
 return {names,sure};
}

// True for a statement of its own that is not inside a block, a call or a condition.
function alwaysRuns(masked,at){
 const before=masked.slice(0,at),last=before.trimEnd();
 if((before.match(/[{([]/g)||[]).length!==(before.match(/[})\]]/g)||[]).length)return false;
 return !last||/[;}]$/.test(last)||before.slice(last.length).includes('\n')&&!/(?:[)=,&|?:(+]|\belse|\bdo)$/.test(last);
}

export function moduleExports(content,masked=mask(content)){
 const names=new Set();let open=false,kind='none';
 const add=name=>{names.add(name);};
 for(const m of masked.matchAll(new RegExp('\\bexport\\s+(default\\b\\s*)?(?:(?:async\\s+)?(function\\s*\\*?|class|const|let|var)\\s*('+word+'|[{[])?)?','g'))){
  if(!m[1]&&!m[2])continue;
  kind='esm';
  if(m[1])add('default');
  else if(/^[{[]/.test(m[3]||''))open=true;
  else if(m[3]){add(m[3]);if(/^(?:const|let|var)$/.test(m[2])){const more=moreNames(masked,m.index+m[0].length);more.names.forEach(add);if(!more.sure)open=true;}}
 }
 for(const m of masked.matchAll(/\bexport\s*\{([^}]*)\}/g)){
  kind='esm';let at=m.index+m[0].indexOf('{')+1;
  for(const part of m[1].split(',')){
   // export {value as "a name"}: the text inside the quotes is only in the original.
   const quoted=/(["'])([^"']*)\1\s*$/.exec(part),name=quoted?content.slice(at+quoted.index+1,at+quoted.index+1+quoted[2].length):part.trim().split(/\s+as\s+/).at(-1);
   if(name)add(name);at+=part.length+1;
  }
 }
 if(/\bexport\s*\*/.test(masked)){kind='esm';open=true;}
 // After module.exports is replaced, plain exports is a different object that nobody receives.
 let replaced=false;const rebound=/(?<![\w$.])exports\s*=(?!=)/.test(masked);
 for(const m of masked.matchAll(/(?<![\w$.])(module\s*\.\s*)?exports(?![\w$])/g)){
  const rest=masked.slice(m.index+m[0].length);
  const single=new RegExp('^\\s*\\.\\s*('+word+')\\s*=(?!=)').exec(rest);
  if(kind==='none')kind='cjs';
  if(single){if(m[1]||!replaced)add(single[1]);continue;}
  const object=/^\s*=\s*\{/.exec(rest);
  if(m[1]&&object){
   // A replacement drops everything exported before it, if it always runs.
   if(alwaysRuns(masked,m.index)){names.clear();open=false;replaced=!rebound;}
   const found=objectKeys(masked,m.index+m[0].length+object[0].length-1);found.names.forEach(add);if(!found.sure)open=true;continue;}
  if(new RegExp('^\\s*\\.\\s*'+word).test(rest))continue; // only reading its own export
  open=true;
 }
 return {names,open,kind,has:name=>open||names.has(name)};
}

function uses(content,masked){
 const found=[];
 const target=quoteAt=>{const end=masked.indexOf(masked[quoteAt],quoteAt+1);return end<0?null:{spec:content.slice(quoteAt+1,end),end:end+1};};
 const listed=(text,from)=>text.includes('{')?[]:text.split(',').map(part=>part.trim()).filter(part=>part&&!part.startsWith('...')&&!/^type\s/.test(part)).map(part=>new RegExp('^('+word+')(?:\\s*$|\\s*:(?![^{[]*=)|\\s+as\\s)').exec(part)?.[1]).filter(Boolean).map(name=>({...from,name}));
 // import x, {a as b} from './file.js'  and  export {a} from './file.js'
 for(const m of masked.matchAll(/\b(import|export)(?:\s+|(?=[{*]))([^'"`;()]*?)\s*from\s*(['"])/g)){
  const file=target(m.index+m[0].length-1);if(!file)continue;
  // Without semicolons one match can start at an earlier  export {a}. Only the last statement has the file.
  const last=/^[\s\S]*\b(import|export)\b([\s\S]*)$/.exec(m[2]),clause=(last?.[2]??m[2]).trim(),from={spec:file.spec};found.push(from);
  const braces=/\{([^}]*)\}/.exec(clause);if(braces)found.push(...listed(braces[1],from));
  if((last?.[1]||m[1])==='export')continue;
  const all=new RegExp('\\*\\s*as\\s+('+word+')').exec(clause)?.[1];if(all)found.push({...from,all});
  const main=new RegExp('^('+word+')\\s*(?:,|$)').exec(clause)?.[1];if(main&&main!=='type')found.push({...from,name:'default',main});
 }
 for(const m of masked.matchAll(/\bimport\s*(['"])/g)){const file=target(m.index+m[0].length-1);if(file)found.push({spec:file.spec});}
 // const x=require('./file')  and  const {a}=await import('./file.js')
 for(const m of masked.matchAll(new RegExp('(?:\\b(?:const|let|var)\\s+('+word+'|\\{[^}]*\\})\\s*=\\s*)?(?:(?<![\\w$.])require|\\bawait\\s+import)\\s*\\(\\s*([\'"])','g'))){
  const file=target(m.index+m[0].length-1);if(!file||!/^\s*\)/.test(masked.slice(file.end)))continue;
  const from={spec:file.spec,script:/require/.test(m[0])},rest=masked.slice(file.end).replace(/^\s*\)/,'');found.push(from);
  const direct=new RegExp('^\\s*\\.\\s*('+word+')\\s*\\(').exec(rest)?.[1];
  if(direct&&from.script)found.push({...from,name:direct});
  if(!m[1]||/^\s*[.([]/.test(rest))continue;
  if(m[1].startsWith('{'))found.push(...listed(m[1].slice(1,-1),from));else found.push({...from,all:m[1],declared:1});
 }
 return found;
}

// Names called on a whole imported file, such as auth.isSignedIn(...).
function calledOn(name,masked,declared=0){
 const id=name.replaceAll('$','\\$'),seen=new Set();
 // The same word used as a parameter or declared twice may be something else.
 if(new RegExp('\\([^()]*(?<![\\w$.])'+id+'(?![\\w$])(?!\\s*[.([])[^()]*\\)\\s*(?:=>|\\{)|(?<![\\w$.])'+id+'\\s*=>').test(masked))return seen;
 if([...masked.matchAll(new RegExp('\\b(?:const|let|var|function|class)\\s+'+id+'(?![\\w$])','g'))].length>declared)return seen;
 if(new RegExp('\\b(?:const|let|var)\\s*[{[][^=;]*(?<![\\w$.])'+id+'(?![\\w$])[^=;]*[}\\]]\\s*=').test(masked))return seen;
 for(const m of masked.matchAll(new RegExp('(?<![\\w$.])'+id+'\\s*\\??\\.\\s*('+word+')\\s*\\(','g')))seen.add(m[1]);
 for(const called of [...seen]){
  const use='(?<![\\w$.])'+id+'\\s*\\??\\.\\s*'+called.replaceAll('$','\\$')+'(?![\\w$])';
  // Assigned here, or checked for first: the code handles it itself.
  if(new RegExp(use+'\\s*(?:=(?!=)|&&)|typeof\\s+'+use+'|if\\s*\\(\\s*'+use+'\\s*\\)|!\\s*'+use+'(?!\\s*\\()').test(masked)||called in Object.prototype||called in Function.prototype)seen.delete(called);
 }
 return seen;
}

export function wiringProblems(files,{final=false,later=new Set()}={}){
 const info=new Map(),problems=new Set(),masks=new Map();
 const masked=name=>{if(!masks.has(name))masks.set(name,mask(files.get(name)));return masks.get(name);};
 const exported=name=>{if(!info.has(name))info.set(name,moduleExports(files.get(name),masked(name)));return info.get(name);};
 for(const [name,content] of files){
  if(!isCodeFile(name)||typeof content!=='string')continue;
  for(const use of uses(content,masked(name))){
   if(!/^\.{1,2}(?:\/|$)/.test(use.spec)||/[?#]/.test(use.spec))continue;
   let spec=use.spec;
   if(!use.script&&spec.includes('%'))try{spec=decodeURIComponent(spec);}catch{continue;}
   const folder=path.posix.join(path.posix.dirname(name),spec).replace(/\/$/,''),base=folder==='.'?'index':folder;
   if(base.startsWith('..')||generated.test(base+'/'))continue;
   const ending=path.posix.extname(base).toLowerCase(),plain=!['.js','.mjs','.cjs'].includes(ending);
   if(plain&&['.json','.css','.svg','.html','.txt','.node','.wasm','.ts','.tsx','.jsx','.vue'].includes(ending))continue;
   const options=plain?[base,...['.js','.mjs','.cjs','.json','.jsx','.ts','.tsx','/index.js','/index.mjs','/index.cjs','/index.ts'].map(end=>base+end)]:[base,base.replace(/\.[cm]?js$/i,'.ts'),base.replace(/\.[cm]?js$/i,'.tsx')];
   const hit=options.find(option=>files.has(option));
   // A folder with its own package.json chooses its own main file.
   if(!hit&&files.has(folder==='.'?'package.json':folder+'/package.json'))continue;
   if(!hit){if(final&&!options.some(option=>later.has(option)))problems.add(name+' loads '+base+', which does not exist. Add that file or load the right one.');continue;}
   if(!isCode(hit)||typeof files.get(hit)!=='string')continue;
   const from=exported(hit),wanted=use.all?[...calledOn(use.all,masked(name),use.declared)]:use.name?[use.name]:[];
   for(const wantedName of wanted){
    // An older-style file always counts as its own default. A .mjs file never is one.
    if(wantedName==='default'&&from.kind!=='esm'&&!(from.kind==='none'&&/\.mjs$/i.test(hit)))continue;
    if(!from.has(wantedName))problems.add(name+' uses '+wantedName+', but '+hit+' does not provide it. Provide it there, or use a name that file already provides.');
   }
  }
 }
 return [...problems];
}
