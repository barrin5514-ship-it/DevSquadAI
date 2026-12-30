import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createApp} from '../../src/app.js'
import {loadConfig} from '../../src/config/index.js'
import a from 'node:assert/strict'
export {a}
export {default as test} from 'node:test'
export const B='claude-code', T='codex-personal', R='deepseek', S='codex-school'
export const check='verification/page.test.mjs'
export const question=(text='Which accent colour?',why='The page needs one accent.')=>({files:[],report:'Need your choice.',ownerQuestion:{text,why}})
export function outage(code='usage_limit'){throw Object.assign(Error(code),{code,stopped:true,writeAccessEnded:true})}
export function green(){
 return {executed:true,passed:true,count:3,failed:0,skipped:0,exitCode:0,summary:'All passed',failures:[],
 names:['main','failure','security'].map(name=>({name,passed:true,durationMs:1}))}
}
export function lab(t,options={}){
 const dir=fs.mkdtempSync(fileURLToPath(new URL('./case-',import.meta.url)))
 const config=loadConfig({DATABASE_PATH:path.join(dir,'data/db.sqlite'),WORKSPACE_DIR:path.join(dir,'projects'),BACKUP_DIR:path.join(dir,'backup')})
 const calls=[],runs=[],counts={},roles={builder:B,tester:T,reviewer:R,...options.roles}
 let r,s,id,root
 const x={calls,runs,roles,options,value:'Blue',get s(){return s},get id(){return id},get root(){return root},
 job:()=>s.get(id),detail:()=>s.detail(id),read:(file='page.txt')=>fs.readFileSync(path.join(root,file),'utf8'),
 write:(file,value)=>fs.writeFileSync(path.join(root,file),value),
 rev:(file='page.txt')=>r.db.prepare('SELECT * FROM studio_revisions WHERE chat_id=? AND relative_path=? ORDER BY rowid').all(id,file),
 trace:()=>calls.map(c=>c.phase+'@'+c.agent),
 sequence:(...phases)=>a.deepEqual(x.trace(),phases.map(p=>p.includes('@')?p:p+'@'+roles[p])),
 async settle(){await new Promise(setImmediate);await s.wait(id);a.ok(calls.length<=32,'runaway '+x.trace());return x.job()},
 async start(){const p=s.runScope.sendProposal(id);s.start(project.id,{chatId:id,repairCouncil:!!options.council,requestId:crypto.randomUUID(),expectedVersion:p.version,proposalHash:p.hash});return x.settle()},
 async retry(mode='resume',extra={}){s.retry(id,{mode,requestId:crypto.randomUUID(),expectedVersion:x.job().version,...extra});return x.settle()},
 async change(value,extra={}){x.value=value;return x.retry('new',{prompt:'Change the heading to '+value+'.',...extra})},
 async answer(answer='Blue'){s.answerQuestion(id,{questionId:x.job().state.ownerQuestion.id,answer});return x.settle()},
 async restart(){await close();open()},
 paused(){const j=x.job();a.equal(j.status,'paused',x.trace().join());a.ok(j.state.alert);a.throws(()=>s.accept(id))},
 saved(value=x.value){a.equal(x.read(),value);a.equal(x.rev().at(-1).next_content,value)},
 ready(value=x.value){const j=x.job();a.equal(j.status,'awaiting_owner',JSON.stringify([j.state.alert,x.trace()]));x.saved(value)
 a.equal(j.state.review.artifactHash,s.root(project.id).fingerprint());a.equal(j.state.tests.testedRevisionHash,j.state.review.artifactHash)
 a.equal(x.read(check),x.rev(check).at(-1).next_content)},
 keep(value=x.value){x.ready(value);s.accept(id);a.equal(x.job().status,'accepted');x.saved(value)}}
 const workers={preflight:async j=>options.preflight?.(j),availability:async agent=>({ok:!options.off?.includes(agent)}),
 async call(agent,p,folder,signal){
 const phase=p.phase,n=counts[phase]=(counts[phase]||0)+1
 calls.push({phase,agent,p})
 if(calls.length>32){s.stop(id);outage()}
 let good
 if(phase==='builder')good={report:'Heading saved.',methodEvidence:{mainCheck:'main',dataBoundary:'Local text only.'},files:[{path:'page.txt',content:x.value},{path:'smoke.test.mjs',content:'// smoke '+x.value}]}
 else if(phase==='tester')good={report:'Checked heading.',methodEvidence:{testPlan:'Read heading',failureCheck:'failure',securityCheck:'security'},files:[{path:check,content:'// independent '+n+' '+x.value}]}
 else if(phase==='reviewer')good={report:'Reviewed.',files:[],review:{...p.reviewBinding,decision:'approved',summary:'Inspected.',findings:[]}}
 else {
 const common={causeKey:'heading-colour',fixKey:'use-blue'}
 good={files:[],review:null,report:JSON.stringify(phase==='council_diagnosis'?{...common,cause:'Wrong heading colour.',fix:'Use blue.',confidence:'high'}:{...common,supports:p.diagnoses.map(d=>d.executionId),plan:'Use blue.',why:'All agree.'})}
 }
 return await options[phase]?.(good,n,x,p,agent,signal)??good
 },
 async tests(folder,signal,record,o){
 runs.push(o)
 const result=green()
 return await options.runner?.(result,o,x)??result
 }}
 function open(){r=createApp(config,{fetchImpl:async()=>{throw Error('Offline')},messengerAutoPoll:false,studioOptions:{workers}});s=r.team.studio}
 async function close(){await s.close();r.team.messenger.close();r.team.preview.close();r.team.fileActions.close();r.db.close()}
 open()
 t.after(async()=>{await close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})})
 const project=s.project({name:'Heading'})
 id=s.create(project.id,options.goal||'Change the page heading to Blue.').id
 root=s.root(project.id).root
 r.db.prepare("UPDATE studio_chats SET state=json_set(state,'$.roles',json(?)) WHERE id=?").run(JSON.stringify(roles),id)
 return x
}
