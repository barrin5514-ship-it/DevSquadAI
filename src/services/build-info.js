import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const files=['src/providers/deepseek-stream.js','src/providers/adapter.js','src/services/studio-workers.js','src/services/project-studio.js','src/services/studio-plan.js','src/services/studio-run-scope.js','src/services/studio-verification.js','src/services/native-diagnostics.js','src/services/studio-failover.js','src/services/demo-cli-transport.js','src/services/demo-workers.js'];
let cached=null;
export function buildInfo(){
 if(cached)return cached;
 const hash=createHash('sha256');
 for(const name of files){const file=root+name;hash.update(name);hash.update(fs.readFileSync(file));}
 cached={fingerprint:hash.digest('hex'),features:{adaptiveDeepSeekStreaming:true,durablePlanBatches:true,planCheckpointRecovery:true}};
 return cached;
}
