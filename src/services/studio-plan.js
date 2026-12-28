import {hashText} from './project-files.js';

const clean=value=>typeof value==='string'?value.trim().slice(0,240):'';
export function createPlan(evidence){
 const steps=Array.isArray(evidence?.steps)?evidence.steps.map(clean).filter(Boolean):[];
 if(!steps.length)return null;
 const criteria=Array.isArray(evidence?.acceptanceCriteria)?evidence.acceptanceCriteria.map(clean).filter(Boolean):[];
 const items=steps.map((title,index)=>({id:'item-'+(index+1),title,acceptance:criteria[index]||criteria.join(' ').slice(0,240)||'Meet the saved acceptance criteria.',status:'pending',checkpointHash:null,executionId:null}));
 return {version:1,createdAt:new Date().toISOString(),items,current:0,complete:false,planHash:hashText(JSON.stringify(items))};
}
export function currentPlanItem(plan){return plan&&!plan.complete?plan.items[plan.current]||null:null;}
export function planPrompt(plan){
 const item=currentPlanItem(plan);if(!item)return null;
 return {id:item.id,title:item.title,acceptance:item.acceptance,index:plan.current+1,total:plan.items.length,instruction:'Implement this saved plan item in this batch. Save a complete, valid project patch. Do not claim later items are complete. Return files for this item only; return methodEvidence only if the plan is not already saved.'};
}
export function completePlanItem(plan,{checkpointHash,executionId}={}){
 if(!plan||plan.complete)return plan;
 const item=currentPlanItem(plan);if(!item)return {...plan,complete:true};
 const items=plan.items.map((entry,index)=>index===plan.current?{...entry,status:'complete',checkpointHash:checkpointHash||null,executionId:executionId||null,completedAt:new Date().toISOString()}:entry);
 const current=plan.current+1,complete=current>=items.length;
 return {...plan,items,current,complete,updatedAt:new Date().toISOString(),planHash:hashText(JSON.stringify(items))};
}
// A correction to a saved item belongs to that item, so later checks compare
// against the corrected files and the turn that wrote them.
export function correctPlanItem(plan,{checkpointHash,executionId}){
 if(!plan||!plan.current)return plan;
 return {...plan,items:plan.items.map((entry,index)=>index===plan.current-1?{...entry,checkpointHash,executionId}:entry)};
}
export function planState(plan){
 if(!plan)return null;
 const item=currentPlanItem(plan);
 return {planHash:plan.planHash,current:plan.current,total:plan.items.length,complete:!!plan.complete,currentItem:item?{id:item.id,title:item.title,acceptance:item.acceptance,index:plan.current+1}:null,items:plan.items.map(({id,title,acceptance,status,checkpointHash,completedAt})=>({id,title,acceptance,status,checkpointHash,completedAt}))};
}
export function planForPacket(plan){return planState(plan);}
