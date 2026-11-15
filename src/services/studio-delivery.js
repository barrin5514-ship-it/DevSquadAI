const terminal=new Set(['accepted']);
export function deliveryState(job){
 const state=job?.state||{},tests=state.tests,review=state.review;
 let status='PLANNED';
 if(job?.status==='accepted')status='ACCEPTED';
 else if(job?.status==='awaiting_owner'||state.ownerQuestion)status='AWAITING_OWNER';
 else if(['paused','stopped'].includes(job?.status)&&(state.failure||state.alert)&&state.phase!=='builder')status='BLOCKED';
 else if(job?.status==='running'&&state.phase==='reviewer')status='REVIEWED';
 else if(tests?.passed&&tests?.executed)status='TESTED';
 else if(state.plan&&state.plan.current>0)status='IMPLEMENTED';
 else if(job?.status==='running')status='IN_PROGRESS';
 return {status,planComplete:state.plan?.complete===true,planItems:state.plan?.items?.length||0,currentBatch:state.plan?state.plan.current:0,testsPassed:!!tests?.passed,testsExecuted:!!tests?.executed,reviewApproved:review?.decision==='approved',ownerAccepted:job?.status==='accepted',blocked:status==='BLOCKED',terminal:terminal.has(job?.status)};
}
