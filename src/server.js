import fs from 'node:fs';
import { loadConfig } from './config/index.js';
import { createApp } from './app.js';
import { RESTART_CODE } from './services/update-check.js';
try {
  if (fs.existsSync('.env')) process.loadEnvFile('.env');
  const options={},supported={'--task-grant=':'taskGrantFile','--paid-review-grant=':'paidReviewGrantFile','--hello-grant=':'helloGrantFile','--demo-grant=':'demoGrantFile'};
  for(const arg of process.argv.slice(2)){const prefix=Object.keys(supported).find(p=>arg.startsWith(p));if(!prefix||options[supported[prefix]]||!arg.slice(prefix.length))throw new Error('Unsupported startup option');options[supported[prefix]]=arg.slice(prefix.length);}
  // Only scripts/start.js can start Dev Squad again, so without it there is no restart to offer.
  let server;
  const stop=async()=>{await team.studio.close();team.messenger.close();server.close(()=>db.close());};
  const canRestart=process.env.DEVSQUAD_RESTARTS==='1';delete process.env.DEVSQUAD_RESTARTS;
  if(canRestart)options.restart=async()=>{
    setTimeout(()=>process.exit(RESTART_CODE),10000).unref();
    server.once('close',()=>setImmediate(()=>process.exit(RESTART_CODE)));
    await stop();server.closeAllConnections();
  };
  const config = loadConfig(), { app, db, team } = createApp(config,options);
  server = app.listen(config.port, config.host, () => { if(config.logLevel==='info') console.log(`Dev Squad AI listening on port ${config.port}`); });
  server.requestTimeout = config.timeout;
  server.on('error', () => { console.error('Server could not start'); db.close(); process.exitCode=1; });
  for(const signal of ['SIGINT','SIGTERM']) process.once(signal,stop);
} catch { console.error('Startup failed. Check configuration and storage permissions.'); process.exitCode=1; }
