const removed='[private value removed]';
// A Basic sign-in is base64: no hyphens, and it has digits, padding or mixed capitals. "Basic tune-up" is just a name.
export const basicSignIn=/\b[Bb](?:asic|ASIC)\s+(?=[A-Za-z0-9+/=]*(?:[0-9+=]|[a-z][A-Z]))[A-Za-z0-9+/=]{8,}(?![-\w+/=])/g;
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
 let result=text.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,removed)
  .replace(/https?:\/\/hooks\.zapier\.com\/hooks\/catch\/[^\s"'<>]+/gi,removed)
  .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>/@]+:[^\s"'<>/@]+@/gi,removed)
  .replace(/\bAuthorization["']?[ \t]*[:=][ \t]*["']?(?:Bearer|Basic)[ \t]+[a-z0-9_+/.=-]+/gi,removed)
  .replace(basicSignIn,removed)
  .replace(/\bBearer[ \t]+(?=[a-z0-9_+/.=-]*[0-9_+/.=-])[a-z0-9_+/.=-]{8,}/gi,removed)
  .replace(quotedSetting,removed).replace(bareSetting,removed).replace(token,removed);
 for(const value of known)result=result.replaceAll(value,removed);
 return result;
}

export const redactWorkspaceCredentials=(team,text)=>redact(text,variants(team));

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
