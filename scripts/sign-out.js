// The sign-out sheet for AI tools that share a project folder.
//   node scripts/sign-out.js take  --folder <path> --who "Codex" --task "what you will do"
//   node scripts/sign-out.js check --folder <path>
//   node scripts/sign-out.js done  --folder <path> --id <ticket>
// Exit code 0: yours or free. 1: another tool has it. 2: the command was wrong.
import fs from 'node:fs';
import {parseArgs} from 'node:util';
import {readSignOut,signOut,signIn,describe} from '../src/services/sign-out.js';
try{
 const {values,positionals}=parseArgs({allowPositionals:true,options:{folder:{type:'string'},who:{type:'string'},task:{type:'string'},id:{type:'string'}}}),action=positionals[0];
 if(!['take','check','done'].includes(action)||positionals.length!==1||!values.folder)throw Error('Use take, check or done with --folder.');
 const root=fs.realpathSync(values.folder);
 if(!fs.statSync(root).isDirectory())throw Error('Choose a project folder.');
 if(action==='take'){
  if(!values.who||!values.task)throw Error('Add --who and --task.');
  const result=signOut(root,{who:values.who,task:values.task});
  if(result.ok)console.log('Signed out to '+describe(result.claim)+'.\nWhen finished: node scripts/sign-out.js done --folder "'+root+'" --id '+result.claim.id);
  else{console.log('Do not change this folder. It is signed out by '+describe(result.claim)+'.');process.exitCode=1;}
 }else if(action==='check'){
  const claim=readSignOut(root);
  console.log(claim?'Signed out by '+describe(claim)+'.':'Free.');if(claim)process.exitCode=1;
 }else{
  if(!values.id)throw Error('Add --id with the ticket from take.');
  console.log(signIn(root,values.id)?'Signed back in.':'This folder was not signed out.');
 }
}catch(error){console.error(error.message);process.exitCode=2;}
