import {test} from 'node:test';
import assert from 'node:assert/strict';
import {builderMethodEvidence} from '../src/services/studio-methods.js';
import {createPlan,completePlanItem,currentPlanItem,planState} from '../src/services/studio-plan.js';

const evidence=n=>({requirements:['Build it'],acceptanceCriteria:['Works'],steps:Array.from({length:n},(_,index)=>'Step '+(index+1)),mainCheck:'smoke',dataBoundary:'none',securityRelevant:false,testPlan:'test',failureCheck:'failure',securityCheck:'security',regressionTest:null,reproduction:null});
test('a plan can continue beyond eight items while remaining bounded',()=>{
 const approved=builderMethodEvidence({id:'bmad-style'},evidence(10));
 assert.equal(approved.steps.length,10);
 let plan=createPlan(approved);
 assert.equal(plan.items.length,10);
 for(let index=0;index<10;index++){
  assert.equal(currentPlanItem(plan).id,'item-'+(index+1));
  plan=completePlanItem(plan,{checkpointHash:String(index+1).padStart(64,'0'),executionId:'exec-'+index});
 }
 assert.equal(plan.complete,true);assert.equal(plan.current,10);assert.equal(plan.items.filter(item=>item.status==='complete').length,10);
 const state=planState(plan);assert.equal(state.complete,true);assert.equal(state.total,10);
 assert.throws(()=>builderMethodEvidence({id:'bmad-style'},evidence(33)),/bounded list|handoff limit/i);
});
