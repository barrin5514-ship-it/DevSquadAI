import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {loadConfig} from '../src/config/index.js';
import {ProjectFiles,hashText} from '../src/services/project-files.js';
import {transaction} from '../src/middleware/ai-validation.js';

// Offline, one-execution repair for the historical AutoTest claim.
const executionId='918bb4ed-fc32-4516-a8ee-6dac8a8c8865';
if(process.platform!=='win32')throw Error('Windows boot evidence required');
const powershell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
const boot=execFileSync(powershell,['-NoProfile','-NonInteractive','-Command',
  "(Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).LastBootUpTime.ToUniversalTime().ToString('o')"
],{encoding:'utf8',timeout:15000}).trim();
const bootTime=Date.parse(boot);
if(!Number.isFinite(bootTime)||bootTime>=Date.now())throw Error('Invalid Windows boot evidence');
process.loadEnvFile('.env');
const config=loadConfig(),db=new DatabaseSync(config.database);
try{
 const result=transaction(db,()=>{
  const lease=db.prepare('SELECT pid FROM team_runtime_lease').get();
  if(!Number.isSafeInteger(lease?.pid)||lease.pid<=0)throw Error('Missing backend runtime lease');
  let offline=false;
  try{process.kill(lease.pid,0);}catch(error){offline=error.code==='ESRCH';}
  if(!offline)throw Error('Backend lease process may still be active');
  if(db.prepare("SELECT 1 FROM studio_chats WHERE status IN ('running','stopping')").get()||
     db.prepare("SELECT 1 FROM studio_executions WHERE status IN ('starting','running','stopping')").get()||
     db.prepare("SELECT 1 FROM agent_executions WHERE status='running'").get()||
     db.prepare('SELECT 1 FROM team_task_locks').get())throw Error('Active work blocks offline recovery');
  const row=db.prepare(`SELECT e.id,e.status execution_status,e.agent,e.phase,e.root_hash,e.request_id,
    e.created_at,e.updated_at,e.evidence,c.id chat_id,c.status,c.request_id current_request,c.version,c.state,
    p.workspace_path,r.root FROM studio_executions e JOIN studio_chats c ON c.id=e.chat_id
    JOIN projects p ON p.id=c.project_id LEFT JOIN studio_roots r ON r.project_id=p.id WHERE e.id=?`).get(executionId);
  if(!row)throw Error('Target execution missing');
  const state=JSON.parse(row.state),evidence=JSON.parse(row.evidence),claim=state.writeAccess;
  if(row.status!=='paused'||row.execution_status!=='failed'||row.agent!=='codex-personal'||row.phase!=='tester'||
     row.current_request!==row.request_id||state.activeExecutionId!==executionId||claim?.status!=='held'||
     claim.executionId!==executionId||claim.requestId!==row.request_id||claim.unknownOutcome!==false||
     evidence.remoteOutcomeUnknown!==false)throw Error('Execution and held claim do not match');
  const timestamps=[row.created_at,row.updated_at,claim.acquiredAt,evidence.startedAt,evidence.endedAt].map(Date.parse);
  if(timestamps.some(time=>!Number.isFinite(time)||time>=bootTime))throw Error('Execution may postdate Windows boot');
  const repo=new ProjectFiles(row.root||path.resolve(config.workspace,row.workspace_path));
  if(hashText(repo.root)!==row.root_hash)throw Error('Workspace identity changed');
  if(db.prepare('SELECT 1 FROM studio_locks WHERE chat_id=? OR root=? COLLATE NOCASE').get(row.chat_id,repo.root)||
     db.prepare('SELECT 1 FROM studio_executions WHERE rowid>(SELECT rowid FROM studio_executions WHERE id=?) AND (chat_id=? OR (root_hash=? AND (julianday(created_at) IS NULL OR julianday(updated_at) IS NULL OR julianday(created_at)>=julianday(?) OR julianday(updated_at)>=julianday(?))))').get(executionId,row.chat_id,row.root_hash,new Date(bootTime).toISOString(),new Date(bootTime).toISOString())||
     db.prepare("SELECT 1 FROM studio_chats WHERE id!=? AND json_extract(state,'$.writeAccess.status')='held'").get(row.chat_id))
   throw Error('A lock or newer workspace execution exists');
  const stamp=new Date().toISOString(),reason='offline_verified_windows_reboot';
  const writeAccess={status:'released',executionId,requestId:row.request_id,releasedAt:stamp,reason,
   unknownOutcome:false,verifiedCheckpoint:false,checkpointHash:null,reservation:null,outcome:'failed'};
  const next={...state,writeAccess,activeExecutionId:null};
  const changed=db.prepare('UPDATE studio_chats SET state=?,version=version+1,updated_at=? WHERE id=? AND version=?')
   .run(JSON.stringify(next),stamp,row.chat_id,row.version);
  if(changed.changes!==1)throw Error('Claim changed');
  db.prepare("INSERT INTO studio_events (chat_id,kind,agent,content,created_at) VALUES (?,'workspace_write_released',?,?,?)")
   .run(row.chat_id,row.agent,JSON.stringify({writeAccess,windowsBootAt:boot}),stamp);
  return {executionId,chat:row.chat_id,boot,reason};
 });
 console.log(JSON.stringify(result));
}finally{db.close();}

