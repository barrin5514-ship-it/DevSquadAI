// Picks who builds, tests and reviews a job. This is a scorecard, not a trained model:
// the kind of job and how hard it is, what each AI is good at, how its earlier work here
// went, and who is out of action right now. The owner can always choose someone else.
import {availabilityFailures} from './studio-failover.js';

const family=id=>id.startsWith('codex-')?'codex':id;
const short={'codex-personal':'Codex','codex-school':'Codex (School)','claude-code':'Claude',deepseek:'DeepSeek',nemotron:'Nemotron (free)'};

// Opinions to start from, 0 to 10. Results on this computer move them.
const fit={
 builder:{simple:{deepseek:9,codex:7.5,'claude-code':7.5,nemotron:3},normal:{deepseek:7,codex:8.5,'claude-code':8.5,nemotron:2},hard:{deepseek:5,codex:9,'claude-code':9,nemotron:1}},
 tester:{codex:8.5,'claude-code':8,deepseek:7,nemotron:3},
 reviewer:{codex:8.5,'claude-code':8.5,deepseek:7.5,nemotron:5.5}
};
const goodAt={website:{'claude-code':2.5},tool:{codex:2.5},data:{codex:1.5}};
const weight={builder:3,tester:1,reviewer:1};

const signs=[
 ['sign-in',3,/\b(?:sign|log)(?:s|ed)?[\s-]?(?:in|up)\b|\blogins?\b|\bpasswords?\b|\buser accounts?\b/i],
 ['payments',2,/\bstripe\b|\bpaypal\b|\bcard payments?\b|\b(?:take|accept)s? payments?\b|\bpay(?:s|ing)? online\b/i],
 ['live updates',2,/\breal[\s-]?time\b|\blive (?:chat|updates?|scores?)\b|\bmultiplayer\b/i],
 ['saved data',1,/\bdatabase\b|\bserver\b|\bsqlite\b/i],
 ['people using it at the same moment',1,/\bsame moment\b|\bat the same time\b|\bdouble[\s-]?book/i],
 ['an admin page',1,/\badmin\b|\bowner(?:'s|’s)? page\b/i],
 ['another service',1,/\bAPI\b|\bweb ?hooks?\b|\bsends? (?:an? )?(?:e-?mails?|text messages?|sms)\b/i],
 ['reading files',1,/\bcsv\b|\bpdfs?\b|\bspreadsheets?\b|\buploads?\b/i],
 ['charts',1,/\b(?:charts?|graphs?)\b/i]
];
const kinds={tool:'command line tool',app:'app with saved data',data:'page that works with data',website:'website',game:'game',page:'page'};
const texts=value=>Array.isArray(value)?value.filter(v=>typeof v==='string'):typeof value==='string'?[value]:[];
// "No sign in" must not count as a sign-in, so what is ruled out is not read.
const wanted=text=>text.replace(/\b(?:no|not|never|without|don['’]t|doesn['’]t|leave out|skip)\b[^.,;:\n]*/gi,' ');

export function readJob(plan){
 const rules=texts(plan?.must),text=wanted([...texts(plan?.about),...rules,...texts(plan?.checks),...texts(plan?.goal)].join('\n'));
 const found=signs.filter(([,,test])=>test.test(text)),names=found.map(([name])=>name);
 const points=found.reduce((n,[,p])=>n+p,0)+(rules.length>15)+(rules.length>25);
 const level=points>=4?'hard':points>=2?'normal':'simple';
 const kind=/\bcommand[\s-]?line\b|\bCLI\b|\bterminal\b/i.test(text)?'tool'
  :level!=='simple'&&(names.includes('sign-in')||names.includes('saved data'))?'app'
  :names.includes('charts')||names.includes('reading files')?'data'
  :/\bweb ?sites?\b|\bhome ?page\b|\blanding page\b|\bportfolio\b|\bredesign\b/i.test(text)?'website'
  :/\bgames?\b|\bquiz\b/i.test(text)?'game':'page';
 return {kind,level,signs:names};
}

// One bad build says little and twenty say a lot. A clean record on easy jobs may
// lift an AI only slightly, so it does not win the hard ones that way.
const learned=row=>row?.total?Math.max(-5,Math.min(1.5,((row.good+4.5)/(row.total+6)-0.75)*12)):0;

export function pickTeam({plan,workers,record={},resting={}}){
 const job=readJob(plan),ready=workers.filter(w=>w.configured).map(w=>w.id);
 const score=(id,seat)=>{
  const f=family(id),base=seat==='builder'?(fit.builder[job.level][f]??0)+(goodAt[job.kind]?.[f]||0):fit[seat][f]??0;
  return weight[seat]*(base+learned(record[id]?.[seat])-(resting[id]?8:0));
 };
 let best=null;
 for(const builder of ready)for(const tester of ready)for(const reviewer of ready){
  if(new Set([builder,tester,reviewer].map(family)).size!==3)continue;
  const total=score(builder,'builder')+score(tester,'tester')+score(reviewer,'reviewer');
  if(!best||total>best.total+1e-9)best={total,roles:{builder,tester,reviewer}};
 }
 if(!best)return {job,roles:null,why:'Dev Squad needs three different AIs set up before it can pick a team. Check your connections.'};
 const {roles}=best,name=id=>short[id]||workers.find(w=>w.id===id)?.name||id,f=family(roles.builder),row=record[roles.builder]?.builder;
 const reason=goodAt[job.kind]?.[f]?'is a good fit for this kind of job':job.level==='simple'&&f==='deepseek'?'is good enough for a small job and saves your Codex and Claude limits':job.level==='hard'&&['codex','claude-code'].includes(f)?'is one of the strongest builders':'is the best fit of the AIs you can use now';
 const away=Object.keys(resting).filter(id=>ready.includes(id)&&!Object.values(roles).includes(id)&&!Object.values(roles).some(r=>family(r)===family(id)));
 return {job,roles,why:[
  'This looks like a '+{simple:'small ',normal:'medium ',hard:'difficult '}[job.level]+kinds[job.kind]+(job.level!=='simple'?' ('+job.signs.slice(0,3).join(', ')+')':'')+'.',
  name(roles.builder)+' builds it, because it '+reason+'. '+name(roles.tester)+' tests it and '+name(roles.reviewer)+' checks it last.',
  ...(row?.total>=5?['On your earlier builds, its work passed the first tests '+row.good+' of '+row.total+' times.']:[]),
  ...(away.length?[away.map(name).join(' and ')+' could not be reached or ran out of usage a short while ago, so '+(away.length>1?'they sit':'it sits')+' this one out.']:[])
 ].join(' ')};
}

// The Builder is judged by the first test run after each save. The Tester and the
// Reviewer are judged by whether they gave a usable answer. Outages count for nobody.
export function trackRecord({events,steps}){
 const record={},add=(id,seat,good)=>{const row=(record[id]??={})[seat]??={good:0,total:0};row.total++;if(good)row.good++;},open=new Map();
 for(const e of events){
  if(e.kind==='build_saved')open.set(e.chat,e.agent);
  else if(open.get(e.chat)){add(open.get(e.chat),'builder',!!e.passed);open.delete(e.chat);}
 }
 for(const s of steps){
  if(!['tester','reviewer'].includes(s.phase))continue;
  if(s.status==='completed')add(s.agent,s.phase,true);
  else if(s.status==='failed'&&badAnswers.has(s.code))add(s.agent,s.phase,false);
 }
 return record;
}
const badAnswers=new Set(['invalid_response','incomplete','output_limit','response_truncated','worker_error','unusable_reply']);
const spent=new Set(['usage_limit','quota_exhausted','payment_required','insufficient_balance']),HOUR=3600000;

// Reads what earlier builds on this computer left behind. Only names and outcomes.
export function teamHistory(db,now=Date.now()){
 const events=db.prepare("SELECT chat_id AS chat,kind,agent,json_extract(content,'$.tests.passed') AS passed FROM (SELECT * FROM studio_events WHERE kind IN ('build_saved','test_results') ORDER BY id DESC LIMIT 400) ORDER BY id").all();
 const steps=db.prepare("SELECT agent,phase,status,created_at AS at,json_extract(evidence,'$.code') AS code FROM (SELECT rowid AS n,* FROM studio_executions WHERE phase IN ('builder','tester','reviewer') ORDER BY rowid DESC LIMIT 400) ORDER BY n").all(),resting={};
 for(const s of steps){
  if(s.status==='completed')delete resting[s.agent];
  else if(availabilityFailures.has(s.code)&&now-Date.parse(s.at)<(spent.has(s.code)?5*HOUR:HOUR))resting[s.agent]=s.code;
 }
 return {record:trackRecord({events,steps}),resting};
}
