import {cleanReport} from './report-cleaning.js';
import {basicSignIn,hideSignIn,redactWorkspaceCredentials,workspaceCredentialValues} from './studio-privacy.js';

export const replyEvidenceCap=6144;
// The whole cleaned reply is kept once, on this PC, so the failure can be replayed.
export const fullReplyCap=400000;

// Save only the completed visible reply, never an SSE or CLI transcript.
export function replyEvidence(text,check,error){
 const offset=/\bposition (\d+)\b/.exec(error?.message||'');
 const line=/\bline (\d+) column (\d+)\b/.exec(error?.message||'');
 return {visibleText:typeof text==='string'?text:null,validation:{
  check,message:error instanceof SyntaxError?'Final reply could not be parsed as JSON.':'Final reply failed validation.',
  position:offset?Number(offset[1]):null,line:line?Number(line[1]):null,column:line?Number(line[2]):null
 }};
}

export function safeFailedReply(team,text,cap=replyEvidenceCap){
 if(typeof text!=='string')return null;
 let safe=text.replace(/<think\b[^>]*>[\s\S]*?(?:<\/think\s*>|$)/gi,'[reasoning omitted]')
  .replace(/"(?:reasoning(?:_content)?|thinking)"\s*:\s*(?:"(?:\\.|[^"\\])*(?:"|$)|[\[{][\s\S]*$|[^,}\r\n]*)/gi,'"reasoning":"[omitted]"')
  .replace(/^\s*(?:thinking|analysis|reasoning)\s*:[\s\S]*$/gim,'[reasoning omitted]');
 for(const secret of workspaceCredentialValues(team).filter(s=>typeof s==='string'&&s.length>=4)){
  for(const variant of [secret,JSON.stringify(secret).slice(1,-1),encodeURIComponent(secret),Buffer.from(secret).toString('base64')])safe=safe.replaceAll(variant,'[secret removed]');
 }
 safe=safe.replace(/\b(authorization["']?\s*[:=]\s*["']?)Basic\s+[^"\s,]+/gi,'$1[authorization removed]').replace(basicSignIn,hideSignIn('[authorization removed]')).replace(/\bBearer\s+[^"\s,]+/gi,'[authorization removed]')
  .replace(/\b(?:sk-[\w-]{10,}|gsk_[\w-]+|hf_[\w-]+|gh[pousr]_[\w-]+|github_pat_[\w-]+|AIza[\w-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g,'[token removed]')
  .replace(/\b(?:password|secret|api[_ -]?key|(?:access[_ -]?|refresh[_ -]?)?token|authorization)["']?\s*[:=]\s*(?:"(?:\\.|[^"\\])*(?:"|$)|'[^']*(?:'|$)|[^\s,;}]+)/gi,'[credential removed]')
  .replace(/https?:\/\/hooks\.zapier\.com\/[^"'\s]+/gi,'[webhook removed]');
 const bytes=Buffer.from(redactWorkspaceCredentials(team,safe)),prefix=bytes.subarray(0,cap).toString('utf8').replace(/\uFFFD$/,'');
 return {text:prefix,capBytes:cap,truncated:bytes.length>cap};
}

export function safeCouncilText(team,text){
 return cleanReport(redactWorkspaceCredentials(team,String(text??'')).slice(0,2600),workspaceCredentialValues(team),{keepProjectFiles:true}).slice(0,1400);
}
