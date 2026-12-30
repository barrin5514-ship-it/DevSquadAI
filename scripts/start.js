// Starts Dev Squad, and starts it again when it asks for that to load an update.
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {RESTART_CODE} from '../src/services/update-check.js';
const root=fileURLToPath(new URL('../',import.meta.url)),flags=process.execArgv.includes('--use-system-ca')?process.execArgv:['--use-system-ca',...process.execArgv];
let child;
const run=()=>{
 child=spawn(process.execPath,[...flags,'src/server.js',...process.argv.slice(2)],{cwd:root,stdio:'inherit',env:{...process.env,DEVSQUAD_RESTARTS:'1'}});
 child.once('error',()=>{console.error('Dev Squad could not start.');process.exitCode=1;});
 child.once('exit',code=>{if(code===RESTART_CODE)run();else process.exitCode=code??1;});
};
process.on('SIGINT',()=>{}); // Ctrl+C reaches Dev Squad directly. It closes itself, then this ends too.
process.on('SIGTERM',()=>child.kill('SIGTERM'));
run();
