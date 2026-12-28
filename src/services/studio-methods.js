import {ApiError} from '../middleware/errors.js';
import {hashText} from './project-files.js';

const vague=/^(?:(?:please|can you|could you)\s+)*(?:fix(?: it| this| the (?:bug|issue|problem))?|help(?: me)?|make (?:it|this) better|improve (?:it|this)|do (?:it|this|the thing)|continue|build (?:it|this|something)|update (?:it|this)|something is wrong|there is a bug)[.!? ]*$/i;
const symptom=/\b(?:bug|defect|regression|broken|crash(?:es|ed)?|fail(?:s|ed|ing|ure)?|error|incorrect|unexpected|wrong|stuck)\b|\b(?:does not|doesn't|will not|won't|cannot|can't) (?:work|load|save|start|open|respond)\b|\b(?:nothing happens|stopped working|HTTP [45]\d{2})\b/i;
const corrective=/\b(?:fix|repair|debug|diagnose|investigate|reproduce|resolve|correct)\b/i;
const build=/\b(?:build|create|implement|add|develop|launch|design)\b/i;
const scoped=/\b(?:rename|typo|wording|copy edit|one[- ]line|single (?:file|button|label)|only change)\b/i;
const broad=/\b(?:full[- ]stack|end[- ]to[- ]end|multi[- ](?:step|page|service|component)|entire app|across (?:multiple|several|the frontend|the backend))\b/i;
const areas=[
 /\b(?:authenticat\w*|authoriz\w*|login|sign[- ]in|roles|permissions)\b/i,
 /\b(?:database|persist\w*|storage|save[ds]?|migrations?|schema)\b/i,
 /\b(?:dashboard|interface|pages?|forms?|frontend|screen)\b/i,
 /\b(?:backend|API|endpoints?|server|webhooks?)\b/i,
 /\b(?:export\w*|reports?|search|notifications?|analytics|billing|payments?)\b/i,
];
const labels={debugging:'Systematic debugging','bmad-style':'BMAD-style',lightweight:'Lightweight build-and-test'};
const selected=(id,reason)=>({id,label:labels[id],reason});

export function chooseDevelopmentMethod(goal,paths,{hasContext=false}={}){
 const notes=goal.split('\nOwner follow-up: ').map(text=>text.trim()).filter(Boolean);
 const meaningful=notes.find(note=>!vague.test(note));
 if(!meaningful&&!hasContext)return {question:'What should change, and what result should Dev Squad verify?'};
 const text=(meaningful||notes[0]||'').replace(/[’‘]/g,"'");
 // A second explicit objective is context. The first stated goal drives the method.
 const stated=/\b(?:my |the )?(?:primary|main) goal(?:\s+is(?:\s+to)?\s+|:\s*)(.+)/i.exec(text)?.[1];
 const primary=(stated||text).split(/(?:[.;]\s*|\s+)(?:and\s+)?also\s+|\s+(?:and|then)\s+(?=(?:fix|repair|debug|build|create|implement|add)\b)/i)[0];
 if(symptom.test(primary)&&(corrective.test(primary)||!build.test(primary)&&!scoped.test(primary)))return selected('debugging','The primary request reports a defect or incorrect behavior.');
 if(scoped.test(primary))return selected('lightweight','The primary request describes a small, targeted edit.');
 const count=areas.filter(area=>area.test(primary)).length;
 const existingCode=paths.some(file=>/\.(?:[cm]?[jt]sx?|py|go|rs|html|cs|java)$/i.test(file));
 const newApp=/\b(?:app(?:lication)?|portal|platform|service|website|system|tool)\b/i.test(primary);
 if(build.test(primary)&&(broad.test(primary)||count>=3||!existingCode&&newApp&&count>=2))
  return selected('bmad-style','The primary build spans several project areas or describes a substantial new application.');
 return selected('lightweight','Default for an actionable request without a clear defect or substantial multi-part scope.');
}

const instructions={
 'bmad-style':{
  builder:'Identify requirements and testable acceptance criteria. Break the implementation into small ordered steps, but in this reply write files for only the first step. Dev Squad saves it and asks for each later step separately, so never put the whole project in one reply. Keep each step to about 15,000 characters of files, and split anything larger into more steps. Each step must leave files that load without errors, and the last step must include the smoke test that contains mainCheck. In methodEvidence return requirements, acceptanceCriteria, and steps as short lists: at most 6 requirements, 6 criteria and 8 steps, each under 90 characters. Also return methodEvidence.blueprint before any code is judged: a list of {file, step, provides, purpose} for every file of the whole project. step is the number of the step that writes it, provides lists only the exact names other files may import from it, and purpose is a few words. Later steps are held to it.',
  tester:'Use the saved Builder acceptance criteria to write independent checks. Cover the requested behavior across the affected parts of the project.',
  reviewer:'Check the implementation and recorded test evidence against each saved acceptance criterion. Report gaps. Only the owner can accept the work.',
 },
 debugging:{
  builder:'Trace the reported symptom through the relevant files, identify the likely root cause, and make a focused fix. In methodEvidence.reproduction return status planned or blocked and short attempt, expected, observed and rootCause fields. Planned means the local runner can attempt the reproduction later. If blocked, say what you attempted and keep the cause provisional. Never claim you executed a reproduction.',
  tester:'Write an independent regression that fails on the original behavior and passes with the fix, plus nearby checks. In methodEvidence.regressionTest give the exact Node test name so Dev Squad can compare it on the saved before and after versions.',
  reviewer:'Compare the stated cause, patch, and recorded before/after regression evidence. Treat any blocked or unverified reproduction as provisional. Inspect nearby tests without claiming you ran them.',
 },
 lightweight:{
  builder:'Make the targeted edit now. Keep unrelated work out of the patch. No separate planning phase is needed.',
  tester:'Write independent checks that cover the requested change and any directly affected behavior.',
  reviewer:'Verify the targeted change matches the request and has relevant passing evidence. Flag unrelated changes.',
 },
};
const savedPlanInstruction='The plan is already saved. If plan is present, write files for that plan item only. Otherwise fix only the listed problems. Keep to the blueprint. Return methodEvidence null, or only the fields that changed: mainCheck, dataBoundary, or blueprint with the corrected entries.';
export const methodInstructions=(method,phase,{planSaved=false}={})=>planSaved&&method?.id==='bmad-style'&&phase==='builder'?savedPlanInstruction:instructions[method?.id]?.[phase];
const invalid=message=>Object.assign(new ApiError(409,message),{code:'method_evidence_missing',stopped:true});
const short=(value,max=240)=>typeof value==='string'&&value.trim()&&value.length<=max?value.trim():null;
function items(values){
 if(!Array.isArray(values)||values.length<1||values.length>32||values.some(value=>!short(value)))throw invalid('The Builder did not supply a bounded list of requirements, acceptance criteria and implementation steps.');
 return values.map(value=>value.trim());
}
export function builderMethodEvidence(method,value,{planSaved=false}={}){
 if(method?.id==='bmad-style'){
  // Once the plan is saved, a reply may update a single field without repeating it.
  if(planSaved&&['requirements','acceptanceCriteria','steps'].some(key=>!Array.isArray(value?.[key])||!value[key].length))return null;
  const plan={requirements:items(value?.requirements),acceptanceCriteria:items(value?.acceptanceCriteria),steps:items(value?.steps)};
  if(Buffer.byteLength(JSON.stringify(plan))>2400)throw invalid('The Builder plan exceeds the handoff limit. Keep requirements, criteria and steps concise.');
  return plan;
 }
 if(method?.id!=='debugging')return null;
 const raw=value?.reproduction,fields=['attempt','expected','observed','rootCause'];
 if(!['planned','blocked'].includes(raw?.status)||fields.some(key=>!short(raw?.[key],400)))throw invalid('The Builder did not record reproduction steps and a provisional diagnosis.');
 return {reproduction:{status:raw.status,...Object.fromEntries(fields.map(key=>[key,raw[key].trim()]))}};
}
export const regressionName=value=>short(value?.regressionTest);

export function keepDebugBaseline(prior,checkpointHash,revisions){
 if(prior?.overflow)return prior;
 const key=file=>process.platform==='win32'?file.toLowerCase():file;
 const saved=prior?.revisions||[],seen=new Set(saved.map(row=>key(row.path)));
 const combined=[...saved,...revisions.filter(row=>!seen.has(key(row.path)))];
 return combined.length>80?{overflow:true}:{checkpointHash:prior?.checkpointHash||checkpointHash,revisions:combined};
}

export function beforeFix(db,chat,baseline){
 if(!baseline?.revisions?.length)return null;
 const read=db.prepare('SELECT relative_path,previous_content,previous_hash FROM studio_revisions WHERE id=? AND chat_id=?');
 const edits=baseline.revisions.map(({id,path})=>{
  const row=read.get(id,chat);
  if(!row||row.relative_path!==path||row.previous_hash!==(row.previous_content===null?null:hashText(row.previous_content)))throw invalid('The saved pre-fix files could not be verified.');
  return {path,content:row.previous_content};
 });
 return {checkpointHash:baseline.checkpointHash,edits};
}

export function debuggingEvidence(plan,name,before,after){
 const summary=plan?.status==='blocked'?'Builder reported reproduction blocked.':!name?'The Tester did not name a regression to compare.':!before?.executed?'The pre-fix regression could not run.':null;
 const passedAfter=!!after?.passed&&after.names?.some(test=>test.name===name&&test.passed);
 const failedBefore=before?.executed&&Number.isInteger(before.exitCode)&&before.exitCode!==0&&before.names?.some(test=>test.name===name&&!test.passed);
 const verified=!summary&&failedBefore&&passedAfter;
 return {status:verified?'verified':'provisional',regressionTest:name||null,
  summary:summary||(verified?'The named regression failed before the fix and passed on the saved implementation.':'The saved tests did not establish a fail-before and pass-after result for the same regression.'),
  before:before?{executed:before.executed,exitCode:before.exitCode??null,revisionHash:before.revisionHash??null,outputHash:before.outputHash??null,summary:before.summary}:null};
}
