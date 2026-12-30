import {hashText} from './project-files.js';

const sensitive=/\b(?:authenticat\w*|authoriz\w*|login|sign[- ]in|permission\w*|credential\w*|secret\w*|password\w*|token\w*|private (?:data|account\w*|file\w*)|personal data|payment\w*|billing|sandbox\w*|isolation|traversal|cross[- ](?:account|project|tenant))\b/i;
const text=(v,max=400)=>typeof v==='string'&&v.trim()&&v.length<=max?v.trim():null;
const namedPass=(run,name)=>!!name&&run?.executed===true&&run.passed===true&&run.exitCode===0&&run.count>0&&run.names?.some(test=>test.name===name&&test.passed===true&&!test.skipped);
const namedCheck=(run,text)=>{const reported=[...(run?.names||[]).map(test=>typeof test==='string'?{name:test,passed:true}:test),...(run?.outputExcerpt||[]).flatMap(record=>String(record.stdout||'').split(/\r?\n/).flatMap(line=>{const match=/^ok\s+\d+\s+-\s+(?!.*# (?:SKIP|TODO)\b)(.+?)\s*$/i.exec(line);return match?[{name:match[1].trim(),passed:true}]:[]}))].filter((test,index,all)=>all.findIndex(other=>other.name===test.name)===index);if(!text){const main=reported.filter(test=>/^maincheck\b/i.test(test.name));return main.length===1?main[0]:null;}const exact=reported.find(test=>test.name===text);if(exact)return exact;const embedded=reported.filter(test=>text.includes(test.name));return embedded.length===1?embedded[0]:null;};

export function namedChecks(evidence){
 const mainCheck=text(evidence?.mainCheck,240),dataBoundary=text(evidence?.dataBoundary);
 return {...(mainCheck?{mainCheck}:{}),...(dataBoundary?{dataBoundary}:{})};
}

export function verificationRequirements(method,goal,files,evidence,prior){
 if(!method)return null;
 const security=prior?.security===true||evidence?.securityRelevant===true||sensitive.test(goal)||files.some(file=>sensitive.test(file.path.replace(/[_.-]/g,' ')));
 return {main:true,failure:true,security};
}

export function builderVerification(requirements,evidence,checkpoint,run){
 if(!requirements)return null;
 const check=text(evidence?.mainCheck,240),boundary=text(evidence?.dataBoundary);
 const matched=namedCheck(run,check),validRun=run?.executed===true&&run.passed===true&&run.exitCode===0&&run.count>0;
 return {requirements,check,boundary,checkpoint,executed:run?.executed===true,passed:!!matched&&validRun&&matched.passed===true&&!matched.skipped,
  exitCode:run?.exitCode??null,outputHash:run?.outputHash??null,
  names:matched?[matched]:[],
  outputExcerpt:(run?.outputExcerpt||[]).slice(-2).map(record=>({...record,stdout:record.stdout.slice(0,800),stderr:record.stderr.slice(0,300)})),
  summary:run?.summary||'No separate Builder smoke check was executed.'};
}

export function independentVerification(plan,run,build){
 if(!build)return null;
 const names=[...(run?.names||[]).map(test=>typeof test==='string'?{name:test,passed:true}:test),...(run?.outputExcerpt||[]).flatMap(record=>String(record.stdout||'').split(/\r?\n/).flatMap(line=>{const match=/^ok\s+\d+\s+-\s+(?!.*# (?:SKIP|TODO)\b)(.+?)\s*$/i.exec(line);return match?[{name:match[1].trim(),passed:true}]:[]}))].filter((test,index,all)=>all.findIndex(other=>other.name===test.name)===index);
 const failure=text(plan?.failureCheck,240)||names.find(test=>/^failurecheck\b/i.test(test.name))?.name||null;
 const security=text(plan?.securityCheck,240)||names.find(test=>/^securitycheck\b/i.test(test.name))?.name||null;
 const planText=text(plan?.testPlan,6000)||(names.length?'Independent runner tests: '+names.map(test=>test.name).join('; '):null);
 const pass=name=>!!name&&run?.executed===true&&run.passed===true&&run.exitCode===0&&run.count>0&&names.some(test=>test.name===name&&test.passed===true&&!test.skipped);
 return {builderHash:hashText(JSON.stringify(build)),
  plan:planText,failure:{name:failure,passed:pass(failure)},
  security:{name:security,passed:pass(security)&&security!==failure}};
}

export function verificationGaps(state){
 const build=state.builderVerification;
 if(!state.developmentMethod)return [];
 if(!build)return ['Verify the Builder workflow before accepting this implementation.'];
 const proof=state.tests?.verification,required=build.requirements,gaps=[];
 if(required.main&&!build.passed)gaps.push('Run and pass a named Builder smoke check for the main workflow.');
 if(required.security&&!build.boundary)gaps.push('Identify the private data or access boundary that must be protected.');
 if(proof?.builderHash!==hashText(JSON.stringify(build)))gaps.push('Record independent evidence for this Builder checkpoint.');
 if(required.failure&&!proof?.plan)gaps.push('Record the independent test plan from the original task and acceptance criteria.');
 if(required.failure&&!proof?.failure?.passed)gaps.push('Add and run an independent test for a meaningful failure case.');
 if(required.security&&!proof?.security?.passed)gaps.push('Add and run a separate independent test that attempts to cross the access boundary.');
 return gaps;
}
