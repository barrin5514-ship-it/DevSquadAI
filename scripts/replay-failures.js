// Free, offline replay: feeds every failed AI reply saved on this PC back
// through the real engine with simulated workers. The main database is opened
// read-only. No network, credentials or real AI is used, and reply text is never printed.
// Usage: node scripts/replay-failures.js
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import {parseEnv} from 'node:util';
import {faultLab,broken} from '../tests/helpers/fault-lab.js';

const db=new DatabaseSync(path.resolve(parseEnv(fs.readFileSync('.env','utf8')).DATABASE_PATH),{readOnly:true}),saved=new Map();
// Older failures kept a whole reply only when it was short.
for(const row of db.prepare("SELECT id,agent,phase,evidence FROM studio_executions WHERE json_extract(evidence,'$.failureEvidence.reply.text') IS NOT NULL").all()){
 const reply=JSON.parse(row.evidence).failureEvidence.reply;if(!reply.truncated)saved.set(row.id,{...row,reply:reply.text,changed:null});
}
if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='studio_failed_replies'").get())
 for(const row of db.prepare('SELECT e.id,e.agent,e.phase,f.reply,f.changed FROM studio_failed_replies f JOIN studio_executions e ON e.id=f.execution_id').all())saved.set(row.id,row);
db.close();
const phases=['builder','tester','reviewer','council_diagnosis','council_synthesis'],tally={};
for(const row of saved.values()){
 if(!phases.includes(row.phase))continue;
 // A council only meets after a failure, so its replies need one first.
 const council=row.phase.startsWith('council_'),lab=await faultLab({fault:()=>row.reply,at:row.phase,first:council?'garbled':null});let result;
 try{
  const first=await lab.run(),bad=broken(first);
  if(first.status==='paused'){const after=await lab.recover();bad.push(...broken(after).map(text=>'after '+after.how+': '+text));if(after.status!=='awaiting_owner')bad.push('could not be recovered');result='paused, then '+after.how+' worked';}else result='finished';
  if(!first.fired)bad.push('reply was never used');if(bad.length)result='PROBLEM: '+bad.join('; ');
  console.log([row.id.slice(0,8),row.agent,row.phase,row.changed===0?'exact reply':row.changed===1?'secrets removed':'older cleaned copy',row.reply.length+' characters',result,'calls '+first.calls].join(' | '));
 }catch(error){result='PROBLEM: '+error.message;console.log(row.id.slice(0,8),row.phase,result);}
 finally{await lab.close().catch(()=>{});}
 const key=result.split(':')[0];tally[key]=(tally[key]||0)+1;
}
console.log('SCORE',JSON.stringify(tally));
process.exit(0);
