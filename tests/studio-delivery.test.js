import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deliveryState} from '../src/services/studio-delivery.js';

const job=(status,state={})=>({status,state});
test('definition-of-done states are explicit and never grant acceptance automatically',()=>{
 assert.equal(deliveryState(job('ready',{})).status,'PLANNED');
 assert.equal(deliveryState(job('running',{phase:'builder',plan:{current:2,complete:false,items:[{},{}]}})).status,'IMPLEMENTED');
 assert.equal(deliveryState(job('running',{phase:'tester',tests:{executed:true,passed:true}})).status,'TESTED');
 assert.equal(deliveryState(job('running',{phase:'reviewer',tests:{executed:true,passed:true}})).status,'REVIEWED');
 assert.equal(deliveryState(job('awaiting_owner',{tests:{executed:true,passed:true},review:{decision:'approved'}})).status,'AWAITING_OWNER');
 assert.equal(deliveryState(job('paused',{phase:'reviewer',failure:{code:'x'}})).status,'BLOCKED');
 const accepted=deliveryState(job('accepted',{review:{decision:'approved'}}));
 assert.equal(accepted.status,'ACCEPTED');assert.equal(accepted.ownerAccepted,true);assert.equal(accepted.terminal,true);
});
