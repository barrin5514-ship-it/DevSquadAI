// Notices when a Builder makes a failing check easier instead of fixing the app.
import {mask} from './studio-wiring.js';
const isTest=name=>/(?:^|\/)(?:tests?|__tests__)\//i.test(name)||/\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(name);
// A check is read to its closing bracket, however many lines it takes. One in a comment does not count.
function checks(text){
 const code=mask(text),shown=mask(text,{keepText:true}),start=/(?<![\w$.])(?:assert(?:\.\w+)*|expect)\s*\(/g,found=[];
 for(let m;(m=start.exec(code));){
  let end=m.index+m[0].length,depth=1;
  for(;end<code.length&&(depth||/[^\n]/.test(code[end])||/^\n\s*\./.test(code.slice(end,end+200)));end++){if('([{'.includes(code[end]))depth++;else if(')]}'.includes(code[end])&&depth)depth--;}
  found.push(shown.slice(m.index,end).replace(/\s+/g,' ').trim());start.lastIndex=end;
 }
 return found;
}
const skips=text=>(mask(text).match(/\b(?:test|it|describe|t)\.(?:skip|todo|only)\b|[{,]\s*(?:skip|todo|only)\s*:/g)||[]).length;

// changed: test files whose earlier checks were removed, altered or skipped.
// onlyChecks: true when nothing else was changed at all.
export function changedChecks(repo,files){
 const known=new Set(repo.list()),changed=[];let others=false;
 for(const file of files){
  const before=known.has(file.path)?repo.read(file.path,512000).toString('utf8'):null;
  if(before===file.content)continue;
  if(!isTest(file.path)){others=true;continue;}
  if(before===null)continue;
  const now=checks(file.content),removed=checks(before).filter(line=>{const at=now.indexOf(line);if(at<0)return true;now.splice(at,1);return false;});
  if(removed.length||skips(file.content)>skips(before))changed.push({file:file.path,removed:removed.slice(0,3).map(line=>line.slice(0,200)),added:now.slice(0,3).map(line=>line.slice(0,200))});
 }
 return {changed:changed.slice(0,4),onlyChecks:changed.length>0&&!others};
}
