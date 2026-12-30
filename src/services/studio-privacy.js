const removed='[private value removed]';
// A Basic sign-in is base64 for "name:password", or a long key packed the same way. "Basic tune-up" or "Basic Service60" is just a name.
const isSignIn=code=>{const text=Buffer.from(code,'base64').toString('utf8');return text.includes(':')&&!/[\0-\x1f\x7f\ufffd]/.test(text)||/^[\x21-\x7e]{12,}$/.test(text);};
export const basicSignIn=/\bBasic\s+([a-z0-9+/]{2,}={1,2}|[a-z0-9+/]{8,})(?![-\w+/=])/gi,hideSignIn=shown=>(all,code)=>isSignIn(code)?shown:all;
const label=String.raw`(?:[a-z][\w-]*[_-])?(?:password|passwd|(?:client[_-]?)?secret|(?:api|access|private)[_-]?key|(?:access[_-]?|refresh[_-]?|id[_-]?)?token|authorization)`;
const credentialField=new RegExp(`^${label}$`,'i');
const quotedSetting=new RegExp(String.raw`\b${label}["']?[ \t]*[:=][ \t]*(?:"(?:\\.|[^"\\\r\n]){8,}"|'(?:\\.|[^'\\\r\n]){8,}')`,'gi');
// Keep unquoted matches on configuration lines so source expressions such as
// `const password = form.password` and normal discussion stay shareable.
const bareSetting=new RegExp(String.raw`^[ \t]*(?:export[ \t]+)?${label}[ \t]*[:=][ \t]*[a-z0-9_][\w.+/~%=:-]{7,}(?=[ \t]*(?:[#;]|$))`,'gim');
const token=/\b(?:sk-[\w-]{10,}|(?:gsk_|hf_|gh[pousr]_|github_pat_|AIza|AKIA|ASIA)[\w-]{12,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g;

export function workspaceCredentialValues(team){
 return [...new Set([...(team.coordinator?.configuredSecrets?.()||[]),team.paid?.settings?.key,team.config?.studioZapier?.callbackToken,team.webhook?.url].filter(value=>typeof value==='string'&&value.length))];
}

function variants(team){
 return [...new Set(workspaceCredentialValues(team).flatMap(value=>[value,JSON.stringify(value).slice(1,-1),encodeURIComponent(value),Buffer.from(value).toString('base64'),Buffer.from(value).toString('base64url')]))].sort((a,b)=>b.length-a.length);
}

function redact(text,known){
 let result=text.replace(basicSignIn,hideSignIn(removed)).replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,removed)
  .replace(/https?:\/\/hooks\.zapier\.com\/hooks\/catch\/[^\s"'<>]+/gi,removed)
  .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>/@]+:[^\s"'<>/@]+@/gi,removed)
  .replace(/\bAuthorization["']?[ \t]*[:=][ \t]*["']?(?:Bearer|Basic)[ \t]+[a-z0-9_+/.=-]+/gi,removed)
  .replace(/\bBearer[ \t]+(?=[a-z0-9_+/.=-]*[0-9_+/.=-])[a-z0-9_+/.=-]{8,}/gi,removed)
  .replace(quotedSetting,removed).replace(bareSetting,removed).replace(token,removed);
 for(const value of known)result=result.replaceAll(value,removed);
 return result;
}

export const redactWorkspaceCredentials=(team,text)=>redact(text,variants(team));

// Where the refused text is, for the worker that has to correct it. The value itself is never shown.
export function credentialPlaces(team,files){
 const known=variants(team),places=[];
 for(const file of Array.isArray(files)?files:[]){
  if(typeof file?.content!=='string')continue;
  const name=redact(String(file.path||'a file'),known).slice(0,160);
  // A sign-in code can stand on the line after the word Basic. Alone it would not be recognized.
  const codes=[...file.content.matchAll(basicSignIn)].filter(([all,code])=>hideSignIn('')(all,code)==='').map(([,code])=>code).sort((a,b)=>b.length-a.length);
  file.content.split(/\r?\n/).forEach((line,i)=>{const shown=codes.reduce((text,code)=>text.replaceAll(code,removed),redact(line,known));if(shown!==line&&places.length<5)places.push(name+' line '+(i+1)+': '+shown.trim().slice(0,160));});
 }
 return places;
}

export function containsWorkspaceCredentials(team,value){
 const known=variants(team);
 const hasText=text=>redact(text,known)!==text;
 const visit=current=>{
  if(typeof current==='string')return hasText(current);
  if(Array.isArray(current))return current.some(visit);
  if(!current||typeof current!=='object')return false;
  return Object.entries(current).some(([key,entry])=>{
   const labelled=credentialField.test(key)&&typeof entry==='string'&&entry.length>=8&&entry!==removed;
   return labelled||hasText(key)||visit(entry);
  });
 };
 return visit(value);
}
