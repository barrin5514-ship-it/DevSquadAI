import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildInfo} from '../src/services/build-info.js';

test('health build fingerprint identifies adaptive streaming and durable plan batches',()=>{
 const first=buildInfo(),second=buildInfo();
 assert.match(first.fingerprint,/^[a-f0-9]{64}$/);
 assert.equal(first.fingerprint,second.fingerprint);
 assert.equal(first.features.adaptiveDeepSeekStreaming,true);
 assert.equal(first.features.durablePlanBatches,true);
 assert.equal(first.features.planCheckpointRecovery,true);
});
