// Notices when a Builder makes a failing check easier instead of fixing the app.
import {mask} from './studio-wiring.js';
const isTest=name=>/(?:^|\/)(?:tests?|__tests__)\//i.test(name)||/\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(name);
// A check is read to its closing bracket, however many lines it takes. One in a comment does not count.
function checks(text){
 const code=mask(text),shown=mask(text,{keepText:true}),start=/(?<![\w$.])(?:assert(?:\.\w+)*|expect)\s*\(/g,found=[];
 for(let m;(m=start.exec(code));){
  let end=m.index+m[0].length,depth=1;
  for(;end<code.length&&(depth||/[^\n;)\]}]/.test(code[end])||/^\n\s*\./.test(code.slice(end,end+200)));end++){if('([{'.includes(code[end]))depth++;else if(')]}'.includes(code[end])&&depth)depth--;}
  if(code[end]===';')end++;
  found.push(shown.slice(m.index,end).replace(/\s+/g,' ').trim());start.lastIndex=end;
 }
 return found;
}
// Checks that can never fail: after a plain return, inside a try with an empty catch, or comparing a thing with itself.
function idle(text){
 const code=mask(text),shown=mask(text,{keepText:true}),start=/(?<![\w$.])(?:assert(?:\.\w+)*|expect)\s*\(/g,found=[];let live=0;
 const close=from=>{let i=from,depth=1;for(;i<code.length&&depth;i++){if('([{'.includes(code[i]))depth++;else if(')]}'.includes(code[i]))depth--;}return i;};
 for(let m;(m=start.exec(code));){
  const end=close(m.index+m[0].length),line=shown.slice(m.index,end).replace(/\s+/g,' ').trim();
  let open=m.index-1,depth=0;for(;open>=0;open--){if('}])'.includes(code[open]))depth++;else if('{[('.includes(code[open])&&!depth--)break;}
  // Only what stands before the check in its own block, with inner blocks blanked out.
  let before=code.slice(open+1,m.index);for(let inner;(inner=before.replace(/[{([][^{}()[\]]*[})\]]/g,part=>part[0]==='('?'@'+' '.repeat(part.length-1):' '.repeat(part.length)))!==before;)before=inner;
  const stopped=/(?:^|[;\n}])\s*return\s*(?:;|\n|$)/.test(before)&&!/(?:@|\belse)\s*return\s*(?:;|\n|$)/.test(before);
  const swallowed=open>=0&&code[open]==='{'&&/\btry\s*$/.test(code.slice(0,open))&&/^\s*catch\s*(?:\([^)]*\)\s*)?\{\s*\}/.test(code.slice(close(open+1)));
  const same=/^assert\.(?:equal|strictEqual|deepEqual|deepStrictEqual)\( ?([A-Za-z_$][^,]*?) ?, ?\1 ?[,)]/.test(line);
  if(stopped||swallowed||same)found.push(line);else live++;
  start.lastIndex=end;
 }
 return {found,live};
}
// True when a test file has tests, but none of them can ever fail.
export function provesNothing(text){
 const code=mask(text),tests=(code.match(/(?<![\w$.])(?:test|it)\s*\(/g)||[]).length;if(!tests)return false;
 if((code.match(/(?:=>|\bfunction\s*\w*\s*\([^)]*\))\s*\{\s*\}\s*\)/g)||[]).length>=tests)return true;
 const {found,live}=idle(text);
 return found.length>0&&!live&&!/\bthrow\b/.test(code);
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
  const now=checks(file.content),bare=line=>line.replace(/;$/,''),removed=checks(before).filter(line=>{const at=now.findIndex(other=>bare(other)===bare(line));if(at<0)return true;now.splice(at,1);return false;});
  const off=idle(file.content).found.filter(line=>!idle(before).found.includes(line));
  if(off.length&&!removed.length)removed.push(...off),now.unshift('the same check, but it can no longer fail');
  if(removed.length||skips(file.content)>skips(before))changed.push({file:file.path,removed:removed.slice(0,3).map(line=>line.slice(0,200)),added:now.slice(0,3).map(line=>line.slice(0,200))});
 }
 return {changed:changed.slice(0,4),onlyChecks:changed.length>0&&!others};
}
