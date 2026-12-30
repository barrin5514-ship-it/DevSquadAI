import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {ApiError} from '../middleware/errors.js';
import {transaction} from '../middleware/ai-validation.js';
const local=new Map();
// Windows gives old process numbers to new programs. A different program with the
// number of an ended Dev Squad is not Dev Squad. If that cannot be told, it still counts as one.
export function sameProgram(pid,run=execFileSync){
 if(process.platform!=='win32')return true;
 try{const name=run('tasklist.exe',['/FI','PID eq '+pid,'/FO','CSV','/NH'],{encoding:'utf8',timeout:5000,windowsHide:true}).match(/^\s*"([^"]+)","(\d+)"/);return !name||Number(name[2])!==pid||name[1].toLowerCase()===path.basename(process.execPath).toLowerCase();}
 catch{return true;}
}
// Prevent a second backend from treating an active worker as a crashed operation.
export function claimRuntime(db,filename){
 transaction(db,()=>{
  const old=db.prepare('SELECT pid FROM team_runtime_lease WHERE id=1').get();
  if(local.get(filename)?.isOpen)throw new ApiError(409,'Another backend already owns this task database');
  if(old&&old.pid!==process.pid){let alive=true;try{process.kill(old.pid,0);}catch(e){alive=e.code!=='ESRCH';}if(alive&&sameProgram(old.pid))throw new ApiError(409,'Another backend process may still own this task database');}
  db.prepare('INSERT INTO team_runtime_lease VALUES (1,?) ON CONFLICT(id) DO UPDATE SET pid=excluded.pid').run(process.pid);
 });
 local.set(filename,db);
}
