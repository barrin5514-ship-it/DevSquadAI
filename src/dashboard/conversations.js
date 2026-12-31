// Messages are saved locally first. Only Send can start the existing workers; Save message is local only.
(() => {
 const drafts=new Map(),scrolls=new Map(),dismissedWarnings=new Set();let pendingScroll=null,activityUpdate=()=>{},clockUpdate=()=>{};
 try{for(const k of JSON.parse(localStorage.getItem('devsquad.dismissed-warnings.v1')||'[]'))if(typeof k==='string'&&/^[-a-zA-Z0-9_:]{1,240}$/.test(k))dismissedWarnings.add(k);}catch{};
 const key=s=>s.studioProject+':'+(s.studioChat||'new'),DRAFT_PREFIX='devsquad.composer-draft.v1:';
 const draftKey=s=>DRAFT_PREFIX+key(s);
 function loadStoredDraft(s){try{const value=JSON.parse(localStorage.getItem(draftKey(s))||'null');if(!value||value.version!==1||typeof value.text!=='string'||!Array.isArray(value.attachments)||!Array.isArray(value.references))return null;const attachments=value.attachments.filter(file=>file&&typeof file.name==='string'&&typeof file.content==='string'&&file.content.length<=4096).slice(0,2);return {text:value.text,attachments,references:value.references.filter(x=>typeof x==='string').slice(0,3),submissionId:/^[a-zA-Z0-9-]{1,100}$/.test(value.submissionId||'')?value.submissionId:crypto.randomUUID(),minimized:value.minimized===true,restored:true};}catch{return null;}}
 function saveDraft(s,d){try{const value={version:1,text:String(d.text||''),attachments:(d.attachments||[]).filter(file=>file&&!file.file&&typeof file.name==='string'&&typeof file.content==='string').map(file=>({name:file.name,content:file.content.slice(0,4096)})).slice(0,2),references:(d.references||[]).filter(x=>typeof x==='string').slice(0,3),submissionId:d.submissionId,minimized:!!d.minimized};localStorage.setItem(draftKey(s),JSON.stringify(value));}catch{}}
 // Another tab may have stored a newer draft for the same chat. Every edit gets
 // its own submissionId, so that shows whose text is stored.
 function storedElsewhere(k,d){try{const saved=JSON.parse(localStorage.getItem(DRAFT_PREFIX+k)||'null');return !!saved?.submissionId&&!!d&&saved.submissionId!==d.submissionId;}catch{return false;}}
 const keepDraft=(s,d)=>{if(!storedElsewhere(key(s),d))saveDraft(s,d);};
 function clearDraftKey(k){const mine=drafts.get(k);drafts.delete(k);if(storedElsewhere(k,mine))return;try{localStorage.removeItem(DRAFT_PREFIX+k);}catch{}}
 function clearDraft(s){clearDraftKey(key(s));}
 const draft=s=>{const k=key(s);if(!drafts.has(k)){const saved=loadStoredDraft(s);drafts.set(k,saved||{text:'',attachments:[],references:[],submissionId:crypto.randomUUID(),minimized:localStorage.getItem('devsquad-composer-minimized')==='true'});}return drafts.get(k);};
 const hiddenMediaEvent=kind=>['media_vision_call','media_route_unavailable'].includes(kind);
 const describe={blueprint_saved:'Shared blueprint',blueprint_mismatch:'Code does not match the blueprint',check_change_refused:'Check changed instead of the app',check_change_needs_owner:'Your decision is needed',handoff_checklist:'Handoff checklist',asked_again:'Asked to complete its answer',asked_again_answered:'Answer completed',builder_verification:'Builder verification',skills_chosen:'Skills used',design_chosen:'Design advice used',plan_created:'Implementation plan',plan_item_completed:'Plan item saved',plan_batch_completed:'Next Builder batch',plan_state:'Plan progress',repair_tally:'Repeat check',tool_results:'Approved project tool',verification_missing:'Required verification missing',method_selected:'Development method',method_clarification:'Task clarification',repair_fallback_offered:'Builder fallback available',repair_council_started:'Repair council started',repair_council_result:'Repair council',repair_findings_used:'Recorded findings used for the repair',rate_limit_wait:'Waiting for a busy AI service',repair_council_call:'Repair council consultation',repair_council_implementation:'Builder implementing agreed repair',media_spec_started:'Reading attachment',media_spec_saved:'Media spec saved',media_spec_reused:'Media spec reused',media_spec_failed:'Attachment could not be read',fallback_decision:'Fallback decision',provider_switched:'Provider handoff',fallback_policy_saved:'Handoff permissions saved',fallback_paused:'Automatic handoff paused',fallback_unavailable:'Fallback checks recorded',message_queued:'Message queued for your next Send',profile_switched:'Codex profile switched',worker_handoff:'Worker handoff',followup_origin:'Builder follow-up',session_created:'Session opened',run_requested:'Team run requested',retry_started:'Fresh attempt requested',worker_started:'Agent step requested',worker_report:'Agent response',project_context_read:'Project files checked',files_saved:'Files saved',build_saved:'Implementation saved',test_results:'Independent test results',tests_passed:'Tests passed',independent_review:'Independent review',ready_for_owner:'Ready for your inspection',owner_accepted:'Accepted by owner',stop_requested:'Stop requested',stopped:'Work stopped',error:'Work paused',interrupted:'Run interrupted',correction_needed:'Corrections needed',stuck:'Repeated problem — work paused',stuck_error:'Repeated worker problem',tests_started:'Independent tests started',execution_started:'Test command started',execution_finished:'Test command finished',handoff_created:'Checkpoint handoff created',handoff_sent:'Checkpoint handoff sent to Zapier',handoff_accepted:'Checkpoint handoff accepted',handoff_continue:'Checkpoint saved for the next role',handoff_resumed:'Local checkpoint resumed',handoff_local:'Local checkpoint handoff',handoff_blocked:'Checkpoint handoff blocked',handoff_paused:'Checkpoint handoff paused',correction_started:'Builder correction',correction_limit:'Earlier correction pause',council_fix_failed:'Earlier repair pause',workspace_write_acquired:'Write access active for this step',workspace_write_released:'Write access released',writer_lease:'Active writer lease',test_runner_lease:'Test writer lease',project_deleted:'Project deleted from Dev Squad'};
 const agentName=id=>({groq:'Groq',gemini:'Gemini',nvidia:'NVIDIA','codex-personal':'Codex (Personal)','codex-school':'Codex (School)',deepseek:'DeepSeek',nemotron:'NVIDIA Nemotron','claude-code':'Claude Code'}[id]||id||'Dev Squad AI');
 const actions={builder:'building the project',tester:'preparing independent tests',reviewer:'reviewing the work',council_diagnosis:'checking what went wrong',council_synthesis:'combining the repair advice'};
 const oldCorrection=/^Correction limit reached|^Tests failed after a council repair/i;
 const pauseText=state=>oldCorrection.test(state.alert||'')?'The last attempt paused with saved findings. Retry the Builder stage to continue correcting in this chat.':state.alert;
 function plainFailure(state){
  const f=state.failure||{},who=agentName(f.agent),phase=f.phase||state.phase;
  if(f.code==='project_context_limit')return f.message||'The current role needs more project text than this run can safely read.';
  if(f.code==='handoff_recovery')return state.alert||'The saved handoff is paused. Check its details before retrying.';
  if(f.code==='method_evidence_missing')return f.message||'The Builder did not supply the evidence required for this method.';
  if(f.code==='project_context_incomplete'||/selected project context is incomplete|project files exceed the worker input limit/i.test(f.message||''))return 'Paused: The saved files are too large to pass to the '+(phase||'next worker')+'. The next worker was not called.';
  if(/^The squad could not agree|^The repair council could not obtain|^A repair council response could not be confirmed/.test(state.alert||''))return 'Paused: '+state.alert;
  if(/^STUCK:/.test(state.alert||''))return state.alert.replace(/^STUCK/,'Stuck');
  if(f.code==='incomplete')return 'Paused: '+who+' did not return a complete reply for the '+(phase||'current')+' step. Your saved files are safe.';
  if(oldCorrection.test(state.alert||''))return pauseText(state);
  if(state.writeAccess?.unknownOutcome||/outcome is unknown/i.test(state.alert||''))return 'Dev Squad could not confirm completion. No new files from that step were accepted. Check the saved details before retrying.';
  if(/invalid JSON|not valid JSON/.test(f.message||''))return who+' sent a reply Dev Squad could not read, so no project files from that step were saved. Retry this step or open the details.';
  if(f.fallbackDecision?.reason==='no_eligible_worker')return 'No available independent worker could take over the '+(phase||'current')+' step. Your findings and saved files are safe. Check Team before retrying.';
  if(/auth|login|connection|provider|quota|usage|rate|timeout|payment|balance/.test(f.code||'')){const independence=f.fallbackDecision?.candidates?.some(x=>x.code==='review_conflict');return who+' could not finish the '+(phase||'current')+' step. Your saved files are safe. '+(independence?'No available worker could take over and keep the work independent. Check Team before retrying.':'Check Team or retry the step.');}
  if(/three minutes/i.test(state.alert||''))return 'No worker output for three minutes. Dev Squad paused the run. Check the saved details before retrying.';
  return 'Work paused. Your saved files are safe. Open the details to see what stopped this step.';
 }
 function plainEvent(event){
  const c=event.content||{},who=agentName(event.agent),next=String(c.nextPhase||'next worker');
  switch(event.kind){
   case 'method_selected':return (c.method?.label||'Development method')+' selected. '+(c.method?.reason||'');
   case 'design_chosen':{const used=(c.design?.items||[]).map(k=>k.name);return used.length?'Design advice given to the team: '+used.join(', ')+'.':'No design advice is used for this request.';}
   case 'skills_chosen':{const used=(c.skills?.items||[]).map(k=>k.name);return used.length?(used.length===1?'Skill':'Skills')+' given to the team: '+used.join(', ')+'.':'No skill fits this request.';}
   case 'method_clarification':return c.question;
   case 'builder_verification':return c.builderVerification?.passed?'The isolated runner passed the main workflow check supplied by the Builder. Independent testing is still required.':c.builderVerification?.summary;
   case 'verification_missing':return c.alert;
   case 'worker_started': return who+' is '+(actions[c.phase||c.activePhase]||'starting its assigned step')+' now.';
   case 'worker_report': return c.phase==='tester'?who+' sent back the test files. The independent tests have not run yet.':c.phase==='reviewer'?who+' sent back a review. Dev Squad is checking it against the saved work.':who+' sent back its reply. Dev Squad is checking it before continuing.';
   case 'build_saved':case 'files_saved': return who+' saved the project files.';
   case 'filesystem_changed': return 'The project folder changed. Open the details to see which files.';
   case 'handoff_local':case 'handoff_continue':case 'handoff_accepted':case 'handoff_local_fallback': return 'Dev Squad saved files and results for the '+next+'.';
   case 'handoff_resumed':return 'Dev Squad resumed the saved checkpoint for the '+next+' after restart.';
   case 'handoff_created':case 'handoff_sent': return 'Dev Squad is passing the saved work to the '+next+'.';
   case 'handoff_paused':case 'handoff_blocked': return c.alert||'Dev Squad could not pass the work to the next agent. Your files are safe. Open the details before retrying.';
   case 'provider_switched':case 'profile_switched': return agentName(c.from)+' could not continue. '+agentName(c.to)+' took over the '+c.phase+' step automatically.';
   case 'project_context_read':return 'Dev Squad checked project files for the '+c.phase+'.'+(c.blocked?' Some requests could not be read safely.':'');
   case 'tests_started':return 'Dev Squad is starting the saved test plan.';
   case 'execution_started':return c.verificationRole==='builder'?'Dev Squad is running the Builder main workflow check.':c.command?.[0]==='npm'?'Dev Squad is running the project’s saved npm test command.':'Dev Squad is running the independent tests now.';
   case 'test_results': {
    const result=c.tests?.projectSuite?.status==='failed'?'The project’s npm test command failed. The results are saved.':c.tests?.status==='blocked'?'Testing was blocked. '+c.tests.summary:!c.tests?.executed?'The independent tests did not run. No pass was recorded.':c.tests.passed?'The independent tests passed. The results are saved.':'The independent tests ran and failed. The results are saved. Open the details to see what failed.';
    return result+(c.tests?.debugging?' '+c.tests.debugging.summary:'');
   }
   case 'runner_missing':case 'test_evidence_missing': return 'Dev Squad could not run or verify the tests. No pass was recorded. Open the details before retrying.';
   case 'independent_review': return c.decision==='approved'?who+' finished the independent review and found no changes needed.':who+' reviewed the work and requested changes.';
   case 'correction_started': return 'Correction '+(c.corrections||1)+' — still working on '+(c.findings?.[0]||'the latest saved findings')+'.'+(c.councilEnabled===false?' The repair council is off for this run.':'');
   case 'correction_limit':case 'council_fix_failed':return 'An earlier attempt paused here. Its findings are still saved.';
   case 'repair_council_started': return 'Dev Squad is asking the available agents why this step failed and how to fix it.';
   case 'repair_council_call': return null;
   case 'repair_council_implementation': return who+' is applying the repair the council agreed on.';
   case 'repair_council_result': return c.outcome==='advice_only'?'The council left advice. Dev Squad could not verify the previous result, so nothing was applied.':c.outcome==='agreed'?c.summary||'The council agreed on a fix. '+(c.synthesis?.plan?.plan||'The Builder can apply it now.'):['repeated_cause','findings_only'].includes(c.outcome)?c.summary:c.outcome==='skipped'?'The earlier run skipped this council discussion.':c.outcome==='disagreement'&&c.synthesis?'The squad could not agree on a fix. No change was applied.':'The council did not establish a fix it could apply. Open the saved advice to see why.';
   case 'fallback_paused':return 'No available agent could independently take over this step. Check Team before retrying.';
   case 'error':case 'preflight_failed':case 'interrupted':return plainFailure(c);
   case 'ready_for_owner':return 'The work, independent tests and review are ready for you to inspect.';
   case 'worker_lifecycle': return c.status==='completed'?who+' finished its turn.':['unknown','interrupted'].includes(c.status)?'Dev Squad could not confirm whether '+who+' finished.':['failed','cancelled','timed_out'].includes(c.status)?who+' did not complete its turn.':null;
   default:return null;
  }
 }

 function checkpointDetails(plan,projectId,chatId){
  if(!Array.isArray(plan?.changedFiles))return null;
  const box=el('details','checkpoint-differences');box.append(el('summary','','View file differences'));
  if(!plan.complete)box.append(p('This older checkpoint kept only some file details. The list can be incomplete.','hint'));
  for(const file of plan.changedFiles){
   const item=el('section','checkpoint-file');
   item.append(p(file.path+' · '+file.change,'message-text'));
   const info=el('details');info.append(el('summary','','Compare saved and current versions'),p('Saved fingerprint: '+(file.before||'File did not exist'),'hint'),p('Current fingerprint: '+(file.after||'File is gone'),'hint'));
   const output=el('div');info.append(button('Load file text',async()=>{
    output.replaceChildren();
    try{
     const [saved,current]=await Promise.all([file.revisionId?api('/studio/chats/'+chatId+'/revisions/'+encodeURIComponent(file.revisionId)):null,file.after?api('/studio/projects/'+projectId+'/file?path='+encodeURIComponent(file.path)):null]);
     if(saved&&(saved.path!==file.path||saved.afterHash!==file.before)||current&&current.hash!==file.after)throw Error('The file changed again. Refresh to see the latest version.');
     output.append(p('Saved version','hint'),saved?el('pre','',saved.after):p(file.before?'Saved text is unavailable. The fingerprint is recorded.':'File did not exist.','hint'),p('Current file text','hint'),current?el('pre','',current.content):p('File is gone.','hint'));
    }catch(e){output.append(p('Text comparison is unavailable. '+e.message,'hint'));}
   },'quiet'),output);
   item.append(info);box.append(item);
  }
  return box;
 }
 // Current warnings follow this session's actual assignment; saved errors stay in history.
 function warningState(value){const state=value.state||{},failure=state.failure,assigned=state.executionMode==='builder-only'?{builder:state.builderOnlyAgent}:state.roles||{},releasedUnknown=state.writeAccess?.status==='released'&&state.writeAccess?.unknownOutcome===true,critical=false,historical=!!failure&&(failure.agent!==assigned[failure.phase]||state.executionMode==='builder-only'&&failure.phase!=='builder');return {failure,critical,releasedUnknown,historical,visible:critical||releasedUnknown||value.status==='paused'&&!!state.alert&&!state.builderCompleted&&!historical};}
 function councilPauseEvidence(value){if(!['paused','stopped'].includes(value.status))return [];const result=(value.events||[]).findLast(e=>e.kind==='repair_council_result'&&['disagreement','missing_quorum','advice_only'].includes(e.content?.outcome));if(!result)return [];const state=value.state||{},failure=state.failure||{},phase={builder:'Builder',tester:'Tester',reviewer:'Reviewer'}[failure.phase||state.phase]||'Unknown';const reason=failure.message||failure.diagnostics?.stdout||failure.code||'unavailable';const checkpoint=state.teamCheckpointHash||state.builderCheckpointHash||value.resume?.checkpointHash;const verified=state.writeAccess?.verifiedCheckpoint===true||!!checkpoint&&failure.checkpointHash===checkpoint;const council=result.content.outcome==='missing_quorum'?'Repair council: no fix applied; quorum was not reached.':'Repair council: no fix applied.';return ['Failed stage: '+phase,'Recorded reason: '+reason,council,'Builder checkpoint: '+(checkpoint?(verified?'saved and verified':'saved; verification status unavailable'):'not recorded')];}
 function invalidBuilderReply(value){
  if(!value.request_id||value.state.failure?.agent!=='deepseek'||value.state.failure?.phase!=='builder')return false;
  const attempt=value.executions?.findLast(e=>e.request_id===value.request_id&&e.phase==='builder');
  const response=attempt?.evidence?.deepseekResponse;
  return attempt?.agent==='deepseek'&&attempt.status==='failed'&&response?.failedCheck==='answer_json'&&response.completionObserved===true;
 }
 function statusLabel(job){if(job?.state?.builderCompleted)return 'Review pending';if(job?.status==='paused'&&job.state?.failure?.code==='handoff_recovery')return 'Handoff paused';if(job?.state?.writeAccess?.status==='released'&&job.state.writeAccess?.unknownOutcome)return 'Completion unconfirmed';if(job?.state?.executionMode==='builder-only'&&job.status==='ready'){if(!job.state.runApproval)return 'Awaiting approval';if(Date.parse(job.state.runApproval.expiresAt)<=Date.now())return 'Approval expired';}return {awaiting_owner:'Ready for you',running:'Working',stopping:'Stopping',accepted:'Finished',paused:'Paused',stopped:'Stopped',ready:'Ready to start'}[job?.status]||job?.status?.replaceAll('_',' ')||'New conversation';}
 function cleanup(){document.getElementById('workspace-sessions')?.remove();}
 async function openSession(s,id){s.studioChat=id;s.studioDraft='';await loadStudioChat(id);draw();}
 async function newSession(s){if(!s.studioProject)throw Error('Choose or add a project first.');const oldKey=key(s),waiting=draft(s),c=await api('/studio/projects/'+s.studioProject+'/sessions',{});s.studioChat=c.id;drafts.set(key(s),waiting);saveDraft(s,waiting);clearDraftKey(oldKey);s.studioDraft='';s.view='demo';await refresh();}
 function globalNavigation(s,sidebar){
  if(window.workspaceNavigation)return window.workspaceNavigation.mount(s,sidebar,{newSession:()=>newSession(s)});
  document.getElementById('workspace-session-nav')?.remove();const nav=el('div','session-navigation');nav.id='workspace-session-nav';
  add(nav,button('＋ New Session',()=>newSession(s),'primary new-session'),button('Sessions',()=>{if(!document.getElementById('workspace-sessions')){s.view='demo';draw();}const list=document.getElementById('workspace-sessions');if(list?.parentElement?.tagName==='DETAILS')list.parentElement.open=true;list?.focus();},'quiet'),button('Workspaces',()=>showProjects(),'quiet'));
  sidebar.insertBefore(nav,sidebar.querySelector('nav'));
 }
 function navigation(s,sidebar){cleanup();globalNavigation(s,sidebar);if(window.workspaceNavigation)return;
  const list=el('section','session-list');list.id='workspace-sessions';list.tabIndex=-1;list.setAttribute('aria-label','Saved sessions');list.append(el('h2','','Sessions'));
  const projects=s.data.studio.projects,picker=field('Current project',s.studioProject,'select',{choices:projects.map(p=>[p.id,p.name])});picker.input.onchange=async()=>{if(s.busy)return;s.studioProject=picker.input.value;s.studioChat=null;s.studioDraft='';draw();};list.append(picker.wrap);
  const chats=s.data.studio.chats.filter(c=>c.project_id===s.studioProject);for(const c of chats){const b=button(c.title,()=>openSession(s,c.id),'session-link'+(c.id===s.studioChat?' selected':''));b.title=c.title+' · '+c.status;b.setAttribute('aria-current',c.id===s.studioChat?'true':'false');b.append(el('small','',c.status.replaceAll('_',' ')));list.append(b);}if(!chats.length)list.append(p('No saved sessions in this project yet.','hint'));
  sidebar.insertBefore(list,sidebar.querySelector('.sidebar-bottom'));
 }
  async function mediaBlob(file){const project=state.studioProject;if(!project)throw Error('Choose a project first.');const name=String(file.path||'').split('/').pop();const response=await fetch('/api/console/studio/projects/'+project+'/references/'+encodeURIComponent(name),{headers:{'X-Dashboard-Token':state.token}});if(!response.ok)throw Error('The saved image or video could not be loaded.');return response.blob();}
  async function uploadAttachments(d){const project=state.studioProject;if(!project)throw Error('Choose a project first.');for(let i=0;i<d.attachments.length;i++){const item=d.attachments[i];if(!item.file)continue;const response=await fetch('/api/console/studio/projects/'+project+'/attachments',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Dashboard-Token':state.token,'X-File-Name':encodeURIComponent(item.name)},body:await item.file.arrayBuffer()});const value=await response.json();if(!response.ok)throw Error(value.error?.message||'The image or video could not be saved.');d.attachments[i]={...value.data.attachment};}}
  function attachmentView(file){const details=el('details','message-attachment');details.open=file.kind==='image'||file.kind==='video';details.append(el('summary','',file.path?'Referenced file: '+file.path:'Attachment: '+file.name));details.append(p('This is a saved copy for this message; it does not change the project file.','hint'));if(file.kind==='image'){const link=el('a','attachment-image-link');link.target='_blank';link.rel='noreferrer';const img=el('img','attachment-image');img.alt=file.name;img.loading='lazy';mediaBlob(file).then(blob=>{link.href=URL.createObjectURL(blob);img.src=link.href;}).catch(e=>details.append(p(e.message,'form-error')));link.append(img);details.append(link);}else if(file.kind==='video'){const video=el('video','attachment-video');video.controls=true;video.preload='metadata';mediaBlob(file).then(blob=>{video.src=URL.createObjectURL(blob);}).catch(e=>details.append(p(e.message,'form-error')));details.append(video);}else{const pre=el('pre','');pre.append(el('code','',file.content));details.append(pre);}return details;}
 function message(event){
  const user=['task','message','message_queued','retry_started'].includes(event.kind),row=el('article','chat-message '+(user?'from-owner':['worker_report','independent_review','test_results','media_spec_saved','media_spec_reused','media_spec_failed'].includes(event.kind)?'from-agent':'from-system'));row.dataset.eventId=event.id;
  const identity=el('div','message-identity');add(identity,el('span','message-avatar',user?'Y':event.agent?agentName(event.agent)[0]:'D'),el('strong','',user?'You':agentName(event.agent)));const time=el('time','',date(event.created_at));time.dateTime=event.created_at||'';identity.append(time);row.append(identity);
  if(!user)row.append(el('h3','message-event-title',describe[event.kind]||event.kind.replaceAll('_',' ')));
  const content=event.content||{},text=content.text||content.report||content.summary||pauseText(content);
  if(event.kind==='provider_draft'){
   const box=el('div','provider-files');
   const view=button('View code',async()=>{
     const draft=await api('/studio/projects/'+content.projectId+'/ai-drafts/'+content.draftId);
     box.replaceChildren();
     for(const f of draft.files)box.append(el('strong','',f.path),el('pre','message-code',f.content));
     view.hidden=true;
   },'quiet');
   row.append(p(content.summary,'message-text'),p('After this request: $'+(content.remaining/1000).toFixed(3)+' available after holds.','hint'),view,box);
   return row;
  }
  if(event.kind==='repair_fallback_offered'){row.append(p(content.summary+' Suggested Builder: '+agentName(content.agent)+'. Open Team, change the Builder, save, then retry the Builder stage.','message-text'));return row;}
  if(event.kind==='repair_council_result'){
   row.append(p(content.outcome==='skipped'?plainEvent(event):content.summary,'message-text'));
   const details=el('details','council-details');details.append(el('summary','','Diagnosis and execution details'));
   for(const d of content.diagnoses||[])details.append(p(agentName(d.agent)+' · '+d.confidence+' confidence · '+d.cause+' Proposed fix: '+d.fix+' · Execution '+d.executionId,'hint'));
   for(const a of content.absent||[])details.append(p(agentName(a.agent)+' was absent: '+a.reason+(a.executionId?' · Execution '+a.executionId:''),'hint'));
   if(content.synthesis)details.append(p('Synthesis · '+content.synthesis.why+' · Execution '+content.synthesis.executionId,'hint'));
   if(content.correctionRequestId)details.append(p('Builder correction request '+content.correctionRequestId,'hint'));
   row.append(details);return row;
  }
  const plain=plainEvent(event);
  if(plain&&!user){
   row.append(p(plain,'message-text'));
   const details=el('details','chat-event'),pre=el('pre');
   pre.append(el('code','',event.kind+'\n'+(event.kind==='correction_started'?JSON.stringify(content,null,2):text||JSON.stringify(content))));
   details.append(el('summary','','Technical details'),pre);
   if(event.kind==='independent_review')details.append(p('Reviewer did not run tests — inspected recorded test evidence.','review-evidence-label'));
   row.append(details);return row;
  }
  if(text){for(const part of String(text).split(/(```[\s\S]*?```)/g)){if(part.startsWith('```')){const pre=el('pre','message-code');pre.append(el('code','',part.replace(/^```[^\n]*\n?/, '').replace(/```$/, '')));row.append(pre);}else if(part)row.append(p(part,'message-text'));}} else if(event.kind==='worker_started')row.append(p('Dev Squad requested this step. Only a recorded completed response proves that the agent replied.','message-text'));else if(event.kind==='files_saved')row.append(p((content.files||[]).map(f=>f.path).join('\n')||'No changed files recorded.','message-text'));else if(!text)row.append(p(describe[event.kind]||'Saved development activity.','message-text'));
  if(Array.isArray(content.problems)&&content.problems.length)row.append(p(content.problems.join('\n'),'message-text'));
  if(event.kind==='execution_started')row.append(p(content.fixtureOnly?'MOCK ONLY: this saved fixture event did not execute a command.':'The isolated test runner started its fixed test command. See Development output for recorded details.','message-text'));if(event.kind==='execution_finished')row.append(p(content.fixtureOnly?'MOCK ONLY: no test subprocess ran.':content.exit===null?'The test process did not report a known exit. No pass is recorded.':'Test command exit: '+content.exit+'. '+(content.durationMs??'Duration not recorded')+(content.durationMs===undefined?'':' ms')+'. This is a command result; the test summary is recorded separately.','message-text'));
  if(event.kind==='test_results'&&content.tests)row.append(p(content.tests.executed?content.tests.summary:'Independent tests did not run.','message-text'));
  if(event.kind==='independent_review')row.append(el('p','review-evidence-label','Reviewer did not run tests — inspected recorded test evidence'),p('Decision: '+content.decision+'.','hint'));
  for(const f of [...(content.attachments||[]),...(content.references||[])])row.append(attachmentView(f));
  if(user&&window.workspacePromptActions?.has(event))row.append(window.workspacePromptActions.buttons(event));
  if(!['task','message','message_queued','retry_started','worker_report','independent_review','test_results'].includes(event.kind)){const record=el('details','chat-event');record.append(el('summary','',(describe[event.kind]||event.kind.replaceAll('_',' '))+' · '+date(event.created_at)),row);return record;}
  return row;
 }
 // One run is everything between two of the owner's messages. The card tells it as
 // a few steps. Every saved record stays underneath, in order, folded away.
 const ownerKinds=['task','message','message_queued','retry_started'];
 // These need the owner to read or act, so they are never folded away.
 const spotlightKinds=['method_clarification','check_change_needs_owner','repair_fallback_offered','provider_draft'];
 const stepText={builder:{waiting:'Build it',active:'Building it',done:'Built it'},tester:{waiting:'Test it',active:'Testing it',done:'Tested it'},reviewer:{waiting:'Get a second opinion',active:'Getting a second opinion',done:'Got a second opinion'}};
 const spell=ms=>{const s=Math.max(0,Math.round(ms/1000)),m=Math.floor(s/60),h=Math.floor(m/60);return h?h+' hr '+m%60+' min':m?m+' min '+s%60+' sec':s+' sec';};
 function summarizeRun(events,value,latest,now=Date.now()){
  const state=value?.state||{},time=e=>Date.parse(e.created_at)||0,running=latest&&['running','stopping'].includes(value?.status);
  const steps=(state.executionMode==='builder-only'?['builder']:['builder','tester','reviewer']).map(role=>({role,status:'waiting',agent:null,start:0,spent:0,files:new Set(),again:false}));
  let active=null,worked=false,ready=false,fixing=false,council=false,passed=false,approved=false;
  const close=until=>{if(active?.start){active.spent+=Math.max(0,until-active.start);active.start=0;}};
  for(const e of events){
   const c=e.content||{},step=steps.find(x=>x.role===(c.activePhase||c.phase)),tester=steps.find(x=>x.role==='tester'),reviewer=steps.find(x=>x.role==='reviewer');
   if(['run_requested','worker_started'].includes(e.kind))worked=true;
   if(e.kind==='worker_started'&&step){
    close(time(e));council=false;const place=steps.indexOf(step);
    steps.forEach((x,i)=>{if(i<place)x.status=['waiting','earlier'].includes(x.status)?'earlier':'done';else if(i>place){x.again||=x.status!=='waiting';x.status='waiting';}});
    if(place===0)passed=approved=false;
    Object.assign(step,{status:'active',agent:e.agent,start:time(e)});active=step;
   }else if(e.kind==='files_saved'&&active){for(const file of c.files||[])active.files.add(file.path);}
   else if(e.kind==='test_results'&&tester){passed=c.tests?.executed===true&&c.tests.passed===true;tester.status=passed?'done':'problem';}
   else if(e.kind==='independent_review'&&reviewer){approved=c.decision==='approved';reviewer.status=approved?'done':'problem';}
   else if(e.kind==='correction_started')fixing=true;
   else if(e.kind==='repair_council_started')council=true;
   else if(e.kind==='repair_council_result')council=false;
   else if(e.kind==='ready_for_owner')ready=true;
  }
  const first=events.length?time(events[0]):0,last=events.length?time(events.at(-1)):0,end=running?now:last;
  if(ready||latest&&['awaiting_owner','accepted'].includes(value?.status)){ready=true;for(const x of steps)if(x.status!=='earlier')x.status=x.agent?'done':'earlier';}
  const outcome=running?value.status:ready?(latest&&value?.status==='accepted'?'finished':'ready'):latest&&value?.status==='paused'?'paused':'stopped';
  if(!running){close(last);if(active?.status==='active')active.status='paused';}
  return {steps,active,worked,outcome,fixing,council,passed,approved,running,elapsed:end-first,now:end};
 }
 function runTitle(run){
  const doing={builder:'building',tester:'testing',reviewer:'getting a second opinion'}[run.active?.role];
  if(run.outcome==='stopping')return 'Stopping…';
  if(run.running)return run.council?'Working out how to fix a problem':run.fixing&&run.active?.role==='builder'?'Fixing a problem':{builder:'Building your project',tester:'Testing your project',reviewer:'Getting a second opinion'}[run.active?.role]||'Getting started';
  if(run.outcome==='ready')return 'Your project is ready';
  if(run.outcome==='finished')return 'Finished';
  return (run.outcome==='paused'?'Paused':'Stopped')+(doing?' while '+doing:'');
 }
 function stepNote(step,run){
  const who=agentName(step.agent);
  if(step.status==='earlier')return 'Already done in an earlier try';
  if(step.status==='waiting')return step.again?({tester:'Will test the fix',reviewer:'Will check the fix'}[step.role]||''):'';
  if(step.status==='paused')return who+' did not finish this step';
  if(step.role==='builder')return step.status==='done'?(step.files.size?who+' saved '+step.files.size+(step.files.size===1?' file':' files'):'Done by '+who):who+' is '+(run.fixing?'fixing the problem that was found':'writing the files');
  if(step.role==='tester')return step.status==='problem'?'Found something to fix':step.status==='done'?(run.passed?'The tests passed':'Done by '+who):who+' is checking that it works';
  return step.status==='problem'?'Asked for a change':step.status==='done'?(run.approved?who+' found no problems':'Done by '+who):who+' is looking over the finished work';
 }
 function runCard(actions){
  const box=el('section','run-card'),head=el('div','run-head'),slot=el('div','run-slot'),body=el('div','run-body'),details=el('details','run-details'),label=el('summary',''),rows=el('div','run-records'),events=[];
  box.setAttribute('aria-label','Progress');details.append(label,rows);box.append(head,body,slot,details);let run=null,clocks=()=>{};
  const card={box,slot,events,
   add(event,row){
    // A record that arrives late goes back to its own place, not to the end.
    const later=events.findIndex(e=>Number(e.id)>Number(event.id));
    if(later<0){events.push(event);rows.append(row);return;}
    const next=[...rows.children].find(x=>Number(x.dataset?.eventId)>Number(event.id));events.splice(later,0,event);next?rows.insertBefore(row,next):rows.append(row);
   },
   paint(value,latest){
    run=summarizeRun(events,value,latest);box.dataset.outcome=run.worked?run.outcome:'none';box.dataset.latest=String(latest);
    head.replaceChildren();body.replaceChildren();clocks=()=>{};label.textContent='Show technical details ('+events.length+')';
    if(!run.worked)return;
    const clock=el('span','run-clock'),place=run.steps.indexOf(run.active)+1,plan=latest&&value?.state?.plan;clock.setAttribute('aria-live','off');
    const prefix=[run.running&&place?'Step '+place+' of '+run.steps.length:'',run.running&&plan&&!plan.complete?'part '+(plan.current+1)+' of '+plan.items.length:''].filter(Boolean).join(', ');
    head.append(el('h3','run-title',runTitle(run)),clock);
    const showClock=()=>{clock.textContent=[prefix,run.elapsed>0?spell(run.elapsed):''].filter(Boolean).join(' · ');};showClock();
    if(!latest)return;
    if(run.running){const bar=el('div','run-bar');bar.setAttribute('role','progressbar');bar.setAttribute('aria-label','Dev Squad is working');bar.append(el('i',''));body.append(bar,p('You don’t need to do anything. You can leave this page open and come back.','run-hint'));}
    else if(run.outcome==='ready')body.append(p([run.passed&&'The tests passed',run.approved&&'the second opinion found no problems'].filter(Boolean).join(' and ').replace(/^t/,'T').replace(/$/,m=>run.passed||run.approved?'. ':m)+'Take a look, then keep it or ask for a change.','run-hint'));
    else if(run.outcome==='finished')body.append(p('You kept this version.','run-hint'));
    else body.append(p('Your saved files are safe. Nothing runs until you choose what to do next.','run-hint'));
    const list=el('ol','run-steps'),timers=[];
    run.steps.forEach((step,i)=>{
     const row=el('li','run-step'),words=stepText[step.role],text=el('div','run-step-text'),spent=el('span','run-step-time'),mark=el('span','run-mark',{done:'✓',earlier:'✓',problem:'!',paused:'!',active:''}[step.status]??String(i+1)),note=stepNote(step,run);
     row.dataset.status=step.status;mark.setAttribute('aria-hidden','true');if(step.status==='active')row.setAttribute('aria-current','step');
     text.append(el('strong','',['done','earlier'].includes(step.status)?words.done:step.status==='active'?words.active:words.waiting));if(note)text.append(el('small','',note));
     const showTime=()=>{const ms=step.spent+(step.start&&run.running?Math.max(0,run.now-step.start):0);spent.textContent=ms>=1000?spell(ms):'';};showTime();timers.push(showTime);
     row.append(mark,text,spent);list.append(row);
    });
    body.append(list);if(run.outcome==='ready')body.append(actions());
    clocks=()=>{if(!run.running)return;const now=Date.now();run.elapsed+=now-run.now;run.now=now;showClock();for(const show of timers)show();};
   },
   tick(){clocks();},get worked(){return run?run.worked:events.some(e=>['run_requested','worker_started'].includes(e.kind));}
  };
  return card;
 }
 function mount(s,main,sidebar){
  navigation(s,sidebar);const selected=s.data.studio.chats.find(c=>c.id===s.studioChat&&c.project_id===s.studioProject),detail=s.studioDetail?.id===selected?.id?s.studioDetail:null,d=draft(s),sessionKey=key(s);
  // Replace the task form, not the workflow behind it. No old records are rewritten.
  const heading=main.querySelector('.workspace-pane-head');main.replaceChildren();if(heading)main.append(heading);
  const compact=el('div','compact-session-controls'),projectPicker=field('Conversation project',s.studioProject,'select',{choices:s.data.studio.projects.map(p=>[p.id,p.name])}),sessionPicker=field('Open saved session',s.studioChat||'','select',{choices:[['','New conversation'],...s.data.studio.chats.filter(c=>c.project_id===s.studioProject).map(c=>[c.id,c.title])]});
  projectPicker.input.onchange=()=>{if(s.busy)return;s.studioProject=projectPicker.input.value;s.studioChat=null;draw();};sessionPicker.input.onchange=()=>guard(async()=>{if(sessionPicker.input.value)await openSession(s,sessionPicker.input.value);else{s.studioChat=null;draw();}});add(compact,projectPicker.wrap,sessionPicker.wrap,button('New Session',()=>newSession(s),'quiet'));main.append(compact);
  const notice=el('section','chat-notice');notice.setAttribute('role','alert');notice.hidden=true;main.append(notice);
  const taken=s.data.studio.projects.find(p=>p.id===s.studioProject)?.signedOut;
  if(taken){const box=el('section','folder-notice');box.setAttribute('aria-label','Folder in use');box.append(p('This folder is signed out by '+taken.who+(taken.task?' for “'+taken.task+'”':'')+(taken.since?' since '+new Date(taken.since).toLocaleString():'')+'. Dev Squad will wait until it is signed back in.','activity-note'),button('Clear sign-out',()=>{const d=window.workspaceControls.dialog('Clear sign-out');d.body.append(p('Only do this if you know '+taken.who+' has stopped. Otherwise two tools could change the same files at once. No files are deleted.'));d.action('Clear sign-out',async()=>{await api('/studio/projects/'+s.studioProject+'/sign-out/clear',{approvedBy:'owner',confirm:true,id:taken.id});d.close();await refresh();});},'quiet'));main.append(box);}
  let input=null,retryEdit=null;
  const events=[...(detail?.events||[])].sort((a,b)=>a.id-b.id),sentPrompts=new Set();
  for(let i=0;i<events.length;i++){const e=events[i];if(e.kind==='retry_started'){sentPrompts.add(e.id);continue;}if(!['task','message'].includes(e.kind))continue;if(e.kind==='task'){sentPrompts.add(e.id);continue;}const later=events.slice(i+1),nextUser=later.findIndex(x=>['task','message','retry_started'].includes(x.kind)),between=nextUser<0?later:later.slice(0,nextUser);if(between.some(x=>['run_requested','retry_started'].includes(x.kind)))sentPrompts.add(e.id);}
  const copyPrompt=async value=>{try{await navigator.clipboard.writeText(value);notify('Prompt copied.');}catch{try{const area=el('textarea');area.value=value;area.setAttribute('readonly','');area.style.position='fixed';area.style.opacity='0';document.body.append(area);area.select();const copied=document.execCommand('copy');area.remove();if(!copied)throw Error();notify('Prompt copied.');}catch{const d=window.workspaceControls.dialog('Copy prompt');d.body.append(p('Clipboard permission is unavailable. Select this prompt and copy it manually. Line breaks are preserved.'),el('pre','copyable-path',value));}}};
  const retryPrompt=async event=>{if(!selected||!event.content?.text)return;await api('/studio/chats/'+selected.id+'/retry',{requestId:crypto.randomUUID(),prompt:event.content.text,sourceEventId:event.id,expectedVersion:selected.version,mode:'resume',availabilityFallback:true});await refresh();};
  const editRetry=event=>{if(!input)return;retryEdit={eventId:event.id};input.value=event.content?.text||'';input.focus();input.dispatchEvent(new Event('input'));notify('Prompt loaded. Edit it, then press Send to continue the failed stage.');};
  const rebuildPrompt=event=>{const d=window.workspaceControls.dialog('Rebuild from Builder');d.body.append(p('This starts a new Builder attempt in the same chat and workspace. It replaces the saved implementation as the starting point for later stages; completed attempts remain in history.'),p(event.content?.text||'','hint'));d.action('Rebuild from Builder',async()=>{await api('/studio/chats/'+selected.id+'/retry',{requestId:crypto.randomUUID(),prompt:event.content?.text||'',sourceEventId:event.id,expectedVersion:selected.version,mode:'rebuild',availabilityFallback:true});d.close();await refresh();});};
  window.workspacePromptActions={has:e=>sentPrompts.has(e.id),buttons:e=>{const wrap=el('div','prompt-actions');const more=el('details','prompt-more');more.append(el('summary','','More'),button('Edit & Retry',()=>editRetry(e),'quiet prompt-edit'),button('Copy',()=>copyPrompt(e.content?.text||''),'quiet prompt-copy'),button('Rebuild from Builder',()=>rebuildPrompt(e),'quiet prompt-rebuild'));wrap.append(button('Try again',()=>retryPrompt(e),'quiet prompt-retry'),more);return wrap;}};
  const thread=el('div','conversation-scroll message-thread');thread.setAttribute('role','log');thread.setAttribute('aria-label','Conversation history');thread.setAttribute('aria-live','polite');thread.setAttribute('aria-relevant','additions');
  // Owner messages stay in the conversation. Work between them goes into one card.
  const cards=[],tail=el('div','run-tail');let openCard=null,lastPrompt=null;thread.append(tail);
  let live=detail;
  const checkMine=value=>button('Check my changes',async()=>{await api('/studio/chats/'+value.id+'/retry',{requestId:crypto.randomUUID(),expectedVersion:value.version,mode:'check',availabilityFallback:true});await refresh();},'primary');
  const finishActions=()=>{const wrap=el('div','run-actions'),web=[...(detail?.events||[]),...cards.flatMap(c=>c.events)].some(e=>e.kind==='files_saved'&&(e.content?.files||[]).some(f=>/\.html?$/i.test(f.path)));
   const keep=button('Keep it',async()=>{await api('/studio/chats/'+selected.id+'/accept',{});await refresh();},'quiet owner-decision');keep.title='Marks this work as finished. Nothing is published.';
   const edits=live?.handEdits,waiting=(live?.status||selected?.status)==='awaiting_owner';
   if(edits){const box=el('section','folder-notice'),names=edits.files.map(f=>f.path+(f.change==='modified'?'':' ('+f.change+')')),count=edits.files.length;box.setAttribute('aria-label','Files changed after the review');
    box.append(p((count?(count===1?'1 file':count+' files')+' changed':'Some files changed')+' since the team approved this work'+(count?': '+names.slice(0,6).join(', ')+(count>6?' and '+(count-6)+' more':''):'')+(edits.complete?'.':'. There may be others.')+' It needs a new check before you can keep it. The Tester and Reviewer look at the change, and your files are not rebuilt unless they find a problem. This can use paid DeepSeek if it is on your team.','activity-note'),
     checkMine(live));wrap.append(box);}
   wrap.append(web?button('See my page',async()=>{window.workspaceShell?.showTools('chat-preview-tools');await window.workspacePreview?.open();},'primary'):button('See the files',()=>window.workspaceShell?.showTools('chat-file-tools'),'primary'),button('Ask for a change',()=>{if(d.minimized){d.minimized=false;applyMinimize();}input.placeholder='Tell Dev Squad what to change…';input.focus();},'quiet'),...(edits||!waiting?[]:[keep]),...((detail?.events||[]).some(e=>e.kind==='correction_started')&&window.workspaceSkills?[button('Learn from this build',()=>window.workspaceSkills.fromBuild(selected.id),'quiet')]:[]));return wrap;};
  function place(e){
   if(ownerKinds.includes(e.kind)){
    if(e.kind!=='message_queued')openCard=null;let row=message(e);
    if(e.kind==='retry_started'&&e.content?.text===lastPrompt){const again=el('details','chat-event run-again');again.append(el('summary','',(e.content.mode==='check'?'You asked for a check of your changes · ':'You tried again · ')+date(e.created_at)),row);row=again;}
    if(e.content?.text)lastPrompt=e.content.text;thread.insertBefore(row,tail);return;
   }
   if(spotlightKinds.includes(e.kind)){thread.insertBefore(message(e),tail);return;}
   if(!openCard){openCard=runCard(finishActions);cards.push(openCard);thread.insertBefore(openCard.box,tail);}
   openCard.add(e,message(e));
  }
  function paintCards(value){const latest=cards.findLast(c=>c.worked);for(const c of cards)c.paint(value,c===latest);const host=latest?latest.slot:tail;if(activity.parentElement!==host)host.append(activity);return latest;}
  for(const e of events)if(!hiddenMediaEvent(e.kind))place(e);if(selected&&!detail)thread.append(p('Loading this session’s saved messages…','hint'));else if(!events.some(e=>['task','message','message_queued','worker_report','retry_started'].includes(e.kind))){thread.classList.add('empty-conversation');thread.append(add(el('div','conversation-welcome'),el('h2','','What would you like to work on?'),p('Choose a project, open a session or write your first message. Your conversation stays with this project.')));}
  const activity=el('section','chat-live-activity');activity.setAttribute('aria-label','Current agent activity');activity.setAttribute('aria-live','polite');paintCards(selected&&{...selected,...detail,status:detail?.status||selected.status,state:{...selected.state,...detail?.state}}); if(selected?.state?.plan){const plan=selected.state.plan,item=plan.items?.[plan.current],box=el('details','plan-progress');box.setAttribute('aria-label','Plan progress');box.append(el('summary','','Implementation plan · '+(plan.complete?plan.items.length:plan.current)+' / '+plan.items.length));if(!plan.complete&&item)box.append(p('Current batch: '+item.title,'activity-note'),p(item.acceptance,'hint'));for(const [index,entry] of (plan.items||[]).entries())box.append(p((index+1)+'. '+entry.title+' — '+entry.status,'hint'));thread.append(box);}
  if(selected?.state?.blueprint?.files?.length){const blueprint=selected.state.blueprint,box=el('details','plan-progress');box.append(el('summary','','Shared blueprint · '+blueprint.files.length+(blueprint.files.length===1?' file':' files')),p(blueprint.source==='builder'?'The Builder planned these files. All three agents get this list, and Dev Squad checks the code against it after every step.':'The Builder gave no blueprint, so Dev Squad made this list from the saved files. All three agents get it.','hint'));for(const entry of blueprint.files)box.append(p(entry.file+(entry.provides?.length?' — provides '+entry.provides.join(', '):'')+(entry.purpose?' ('+entry.purpose+')':''),'hint'));thread.append(box);}
  main.append(thread);if(detail?.resume&&selected&&['paused','stopped'].includes(selected.status)){const recovery=el('section','workflow-recovery');recovery.setAttribute('aria-label','Paused work');for(const line of councilPauseEvidence(detail))recovery.append(p(line,'recovery-evidence'));recovery.append(p(detail.resume.reason,'activity-note'));if(detail.recovery?.needed){recovery.append(p(detail.recovery.reason,'hint'));if(detail.recovery.available)recovery.append(button('Verify previous worker stopped',async()=>{await api('/studio/chats/'+selected.id+'/reconcile',{executionId:detail.recovery.executionId,version:selected.version});await refresh();},'quiet'));}if(detail.resume.available){const plan=detail.resume,team=selected.state.runApproval?.mode==='team-send',b=button(team?({builder:'Try building again',tester:'Try testing again',reviewer:'Try the review again'}[plan.phase]||'Try again'):'Resume '+({builder:'building',tester:'testing',reviewer:'review'}[plan.phase]||'saved step'),async()=>{if(team)await api('/studio/chats/'+selected.id+'/retry',{requestId:crypto.randomUUID(),expectedVersion:selected.version,mode:'resume',availabilityFallback:true});else await api('/studio/projects/'+s.studioProject+'/run',{chatId:selected.id,requestId:crypto.randomUUID(),checkpointHash:plan.checkpointHash});await refresh();},'quiet');if(team){b.disabled=!detail.resume.available;b.title=plan.correction?plan.reason:'Resume the failed stage from the saved checkpoint; the completed Builder step is not repeated.';}else{const scope=selected.state.runApproval,calls=(detail.executions||[]).filter(e=>e.request_id===scope?.requestId&&e.agent!=='application-tests'),expired=!!scope&&Date.parse(scope.expiresAt)<=Date.now(),consumed=!!scope&&(calls.length>=scope.maxCalls||calls.filter(e=>e.phase===plan.phase).length>=scope.perRole);b.disabled=expired||consumed||selected.state.executionMode==='builder-only'&&(!scope||!!detail.executions?.length);if(b.disabled)b.title=expired?'This task approval expired. No worker can resume with it.':'This attempt has no remaining authorization. Do not retry or reuse it.';}if(b.disabled)recovery.append(p(b.title,'hint'));recovery.append(b,p(team?(plan.correction?'Retry starts the next Builder correction using the saved findings and files.':'Resume continues the failed stage from the saved checkpoint. Use Rebuild from Builder only when you intend to replace the implementation.'):'Resume uses the saved files. Remaining assigned workers run; corrections can return to the paid Builder.','hint'));}if(selected.state.failure?.diagnostics){const details=el('details');details.append(el('summary','','Technical error details'),p(JSON.stringify(selected.state.failure.diagnostics),'hint'));recovery.append(details);}main.append(recovery);}pendingScroll=()=>{const saved=scrolls.get(sessionKey);thread.scrollTop=!saved||saved.atEnd?thread.scrollHeight:saved.top;};thread.onscroll=()=>scrolls.set(sessionKey,{top:thread.scrollTop,atEnd:thread.scrollHeight-thread.scrollTop-thread.clientHeight<24});
  // A saved session may opt into one draft-only call. Saving this choice never runs a worker.
  if(selected){const single=selected.state.executionMode==='builder-only',settings=el('section','builder-only-settings');settings.setAttribute('aria-label','Execution permission');const mode=field('Execution mode',single?'builder-only':'team','select',{choices:[['team','Three-agent team'],['builder-only','Builder only — one Codex draft']]});mode.input.setAttribute('aria-label','Execution mode');mode.input.disabled=selected.status!=='ready'||!!selected.state.runApproval;mode.input.onchange=()=>guard(async()=>{await api('/studio/chats/'+selected.id+'/execution-mode',{version:selected.version,mode:mode.input.value,builder:'codex-personal'});await refresh();});settings.append(mode.wrap);if(single){const profile=field('Builder profile',selected.state.builderOnlyAgent,'select',{choices:[['codex-personal','Codex Personal'],['codex-school','Codex School']]});profile.input.setAttribute('aria-label','Builder profile');profile.input.disabled=mode.input.disabled;profile.input.onchange=()=>guard(async()=>{await api('/studio/chats/'+selected.id+'/execution-mode',{version:selected.version,mode:'builder-only',builder:profile.input.value});await refresh();});settings.append(profile.wrap,p('Tester: disabled. Reviewer: disabled. Fallback: disabled. One Builder invocation, five minutes, 64 KiB output. Draft pauses for independent testing and review; it is never accepted automatically.','hint'));settings.append(p(selected.state.runApproval?(Date.parse(selected.state.runApproval.expiresAt)<=Date.now()?'Approval expired. No worker can start with it. Open a new session for a fresh approval.':detail?.executions?.length?'Approval used. Independent testing and review are pending; this call cannot repeat.':'One Builder call is approved until '+date(selected.state.runApproval.expiresAt)+'. Changed instructions require a new approval.'):'Separate owner approval required. Save your task first; choosing this mode does not run it.','activity-note'));if(!selected.state.runApproval){const approve=button('Approve one Builder invocation',async()=>{const approvedAt=new Date().toISOString();await api('/studio/chats/'+selected.id+'/run-approval',{version:selected.version,approvedBy:'owner',projectId:selected.project_id,rootHash:detail?.executionPermission?.rootHash,roles:{builder:selected.state.builderOnlyAgent},approvedAt,expiresAt:new Date(Date.parse(approvedAt)+1800000).toISOString(),requestId:crypto.randomUUID()});await refresh();},'quiet');approve.disabled=!selected.state.goal.trim()||selected.status!=='ready';settings.append(approve);} }else if(selected.state.runApproval){
   settings.append(p(selected.state.runApproval.mode==='team-send'?'The authorized Send and its handoffs are recorded for this session.':'Team approval saved. Send uses the approved files, roles and limits until '+date(selected.state.runApproval.expiresAt)+'.','hint'));
  }else if(selected.status==='ready'){
   settings.append(p('Send authorizes the saved team and listed fallback policy, including up to two extra read turns per role when needed. Provider eligibility is checked; Dev Squad budget and balance figures are display-only and never block dispatch. Provider account or billing errors are shown unchanged.','hint'));
  }
  main.append(settings);}

  const composer=el('form','message-composer');composer.setAttribute('aria-label','Message composer');if(selected?.state?.ownerQuestion){
   const q=selected.state.ownerQuestion,panel=el('section','owner-question');
   panel.append(el('h3','','Owner decision needed'),p([q.agent,q.phase].filter(Boolean).join(' · '),'hint'),p(q.text,'message-text'),p(q.why,'hint'));
   const answer=el('textarea'),choices=new Set();
   answer.placeholder='Answer the waiting agent…';
   const submit=button('Answer owner question',async()=>{
    const custom=answer.value.trim();
    if(!custom&&!choices.size)throw Error('Write an answer or select an option first.');
    await api('/studio/chats/'+selected.id+'/answer',{questionId:q.id,...(custom?{answer:custom}:{selections:[...choices]})});
    await refresh();
   },'primary');
   panel.append(answer,submit);
   for(const choice of q.choices||[]){
    const option=button(choice,()=>{
     if(q.type!=='multiple'){answer.value=choice;return;}
     if(choices.has(choice))choices.delete(choice);else choices.add(choice);
     option.setAttribute('aria-pressed',String(choices.has(choice)));
    },'quiet');
    if(q.type==='multiple')option.setAttribute('aria-pressed','false');
    if(choice===q.recommended)option.setAttribute('title','Recommended option');
    panel.append(option);
   }
   if(q.recommended)panel.append(p('Recommended: '+q.recommended,'hint'));
   composer.append(panel);
  }
  if(selected?.status==='running'&&selected.state.phase==='builder'&&selected.state.plan&&
     selected.state.plan.current+1<selected.state.plan.items.length&&selected.state.runApproval?.mode==='team-send'){
   if(selected.state.checkpointPauseRequested===selected.request_id)composer.append(p('Pause requested for the next saved batch.','hint'));
   else composer.append(button('Pause after this batch',async()=>{
    await api('/studio/chats/'+selected.id+'/checkpoint-pause',{requestId:selected.request_id});
    await refresh();
   },'quiet'));
  }
  if(selected?.status==='paused'&&selected.state.checkpointPause&&!selected.state.ownerQuestion&&detail?.version===selected.version&&
     selected.state.runApproval?.expiresAt&&Date.parse(selected.state.runApproval.expiresAt)>Date.now()&&
     !detail.recovery?.needed&&s.data.studio.projects.find(project=>project.id===selected.project_id)?.agentChangesAllowed!==false){
   composer.append(button('Resume project',async()=>{
    await api('/studio/chats/'+selected.id+'/checkpoint-resume',{requestId:selected.request_id,version:selected.version});
    await refresh();
   },'primary'));
  }
  if(detail?.instructionQueue?.length){
   const queue=el('details','instruction-queue');
   queue.append(el('summary','','Instructions ('+detail.instructionQueue.length+')'));
   const labels={queued:'Queued',needs_clarification:'Needs clarification',applied:'Applied to plan',in_progress:'Awaiting verification',completed:'Completed',cancelled:'Cancelled'};
   for(const [index,item] of detail.instructionQueue.entries()){
    const row=el('section','queued-instruction');
    row.append(p(item.text,'message-text'),p([String(index+1),labels[item.status]||item.status,item.stage,item.submittedAt].filter(Boolean).join(' · '),'hint'));
    if(item.reason)row.append(p(item.reason,'hint'));
    if(['queued','needs_clarification'].includes(item.status)){
     const edit=el('textarea');edit.value=item.text;edit.setAttribute('aria-label','Edit queued instruction');
     const route='/studio/chats/'+selected.id+'/instructions/'+item.id;
     row.append(edit,button('Save instruction edit',async()=>{await api(route,{version:item.version,text:edit.value});await refresh();},'quiet'),
      button('Cancel instruction',async()=>{await api(route,{version:item.version,cancel:true});await refresh();},'quiet'));
    }
    queue.append(row);
   }
   composer.append(queue);
  }
  const label=el('label','sr-only','Message');input=el('textarea');input.id='conversation-message';input.placeholder='Message Dev Squad AI…';input.value=d.text;label.htmlFor=input.id;add(composer,label,input);
  const extras=el('div','composer-attachments'),error=p('','form-error');error.setAttribute('role','alert');
  const project=s.data.studio.projects.find(p=>p.id===s.studioProject),canWrite=project?.agentChangesAllowed!==false&&!project?.readOnlyReason;const reviewed=!!selected&&['awaiting_owner','accepted'].includes(selected.status)&&!!selected.state.review&&!!detail?.events.some(e=>e.kind==='independent_review');const editable=!selected||!!detail&&(['ready','paused','stopped','running','stopping'].includes(selected.status)||reviewed);const activeNow=()=>['running','stopping'].includes(s.studioDetail?.id===selected?.id?(s.studioDetail?.status||selected?.status):selected?.status);input.disabled=false;
  const attach=el('input');attach.type='file';attach.multiple=true;attach.accept='image/*,video/*,*/*';attach.id='conversation-attachment';attach.className='attachment-input';attach.setAttribute('aria-label','Attach an image, video, or text file');attach.disabled=!editable;
  const sizeLabel=n=>n>=1024*1024?(n/1024/1024).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB';
  const redrawExtras=()=>{extras.replaceChildren();for(const [kind,items] of [['attachments',d.attachments],['references',d.references]])for(const file of items){if(typeof file==='string'){extras.append(button('× '+file,()=>{d[kind]=d[kind].filter(v=>v!==file);d.submissionId=crypto.randomUUID();redrawExtras();},'attachment-chip'));continue;}const chip=el('div','attachment-chip media-chip'),media=file.kind==='image'?el('img','attachment-thumb'):file.kind==='video'?el('video','attachment-thumb'):null;if(media&&file.previewUrl){media.src=file.previewUrl;media.alt=file.name;if(file.kind==='video'){media.controls=true;media.muted=true;}}const meta=el('span','attachment-meta',file.name+' · '+(file.size||file.bytes?sizeLabel(file.size||file.bytes):''));chip.append(...(media?[media]:[]),meta,button('×',()=>{if(file.previewUrl)URL.revokeObjectURL(file.previewUrl);d[kind]=d[kind].filter(v=>v!==file);d.submissionId=crypto.randomUUID();redrawExtras();},'attachment-remove'));extras.append(chip);}if(d.attachments.some(a=>a.file))extras.append(p('Not saved yet: attachments stay in this tab. Save message before reloading the page.','hint'));if(!editable)error.textContent='This session cannot receive messages during active work or without a saved review. Stop work or open a new session.';keepDraft(s,d);};
  // File refresh rebuilds this panel; paint the existing draft instead of hiding its files.
  redrawExtras();
  const addMediaFiles=async files=>{try{const incoming=Array.from(files||[]).filter(Boolean);if(!incoming.length)return;let media=d.attachments.filter(a=>a.kind==='image'||a.kind==='video').length;for(const file of incoming){const extension=(file.name.match(/\.[^.]+$/)||[''])[0].toLowerCase(),image=/^image\//.test(file.type)||/^\.(?:png|jpe?g|webp|gif)$/.test(extension),video=/^video\//.test(file.type)||/^\.(?:mp4|webm|mov)$/.test(extension);if(!image&&!video){error.textContent='Paste or drop an image or video file.';continue;}if(media>=1)throw Error('Attach at most one image or video per Send.');if(image&&file.size>25*1024*1024)throw Error('Images must be 25 MiB or smaller.');if(video&&file.size>200*1024*1024)throw Error('Videos must be 200 MiB or smaller.');media++;d.attachments.push({file,name:file.name,size:file.size,type:file.type,kind:image?'image':'video',previewUrl:URL.createObjectURL(file)});}d.submissionId=crypto.randomUUID();error.textContent='';redrawExtras();}catch(e){error.textContent=e.message;}};
  input.addEventListener('paste',event=>{const files=[...(event.clipboardData?.items||[])].filter(item=>item.kind==='file'&&/^image\//.test(item.type)).map(item=>item.getAsFile()).filter(Boolean);if(files.length){event.preventDefault();addMediaFiles(files);}});
  composer.addEventListener('dragover',event=>{if([...(event.dataTransfer?.items||[])].some(item=>item.kind==='file')){event.preventDefault();composer.classList.add('drag-over');}});
  composer.addEventListener('dragleave',()=>composer.classList.remove('drag-over'));
  composer.addEventListener('drop',event=>{const files=[...(event.dataTransfer?.files||[])];if(files.length){event.preventDefault();composer.classList.remove('drag-over');addMediaFiles(files);}});
  attach.onchange=async()=>{try{const files=Array.from(attach.files||[]);if(files.length+d.attachments.length>2)throw Error('Attach at most two files.');const accepted=[];let media=d.attachments.filter(a=>a.kind==='image'||a.kind==='video').length;for(const file of files){const extension=(file.name.match(/\.[^.]+$/)||[''])[0].toLowerCase(),image=/^image\//.test(file.type)||/^\.(?:png|jpe?g|webp|gif)$/.test(extension),video=/^video\//.test(file.type)||/^\.(?:mp4|webm|mov)$/.test(extension);if(image||video){if(media>=1)throw Error('Attach at most one image or video per Send.');if(image&&file.size>25*1024*1024)throw Error('Images must be 25 MiB or smaller.');if(video&&file.size>200*1024*1024)throw Error('Videos must be 200 MiB or smaller.');media++;accepted.push({file,name:file.name,size:file.size,type:file.type,kind:image?'image':'video',previewUrl:URL.createObjectURL(file)});}else{if(file.size>4096)throw Error('Text/code attachments must be 4 KB or smaller; images and videos use the larger limits.');const content=await file.text();if(content.includes('\0'))throw Error('Choose an image, video, or text file.');accepted.push({name:file.name,content});}}d.attachments.push(...accepted);d.submissionId=crypto.randomUUID();error.textContent='';redrawExtras();}catch(e){error.textContent=e.message;}finally{attach.value='';}};
  const controls=el('div','composer-controls'),attachLabel=el('label','attach-button','＋ Attach');attachLabel.htmlFor=attach.id;attachLabel.onclick=()=>{d.minimized=false;applyMinimize();};controls.append(attachLabel,attach);
  // The saved draft is the key, so words land in the right chat even if this box is redrawn while you talk.
  if(window.devSquadMic)controls.append(window.devSquadMic.button(d,{insert:text=>{d.text=window.devSquadMic.join(d.text,text);d.submissionId=crypto.randomUUID();if(input.isConnected){input.value=d.text;input.dispatchEvent(new Event('input'));input.focus();}else saveDraft(s,d);},error:text=>{error.textContent=text;}}));
  if(s.approvedDrafts&&canWrite&&s.studioProject)controls.append(button('AI draft',async()=>{
    const path='/studio/projects/'+encodeURIComponent(s.studioProject)+'/ai-drafts';
    const info=await api(path);
    const modal=el('dialog','action-dialog ai-draft'),body=el('div','action-dialog-body');
    const close=()=>{modal.close();modal.remove();};
    modal.oncancel=close;
    const action=(label,fn,cls='quiet')=>{
      const b=el('button',cls,label);b.type='button';
      b.onclick=async()=>{b.disabled=true;notice.textContent='';try{await fn();}catch(e){notice.textContent=e.message;}finally{b.disabled=false;}};
      return b;
    };
    const money=n=>'$'+(n/1000).toFixed(3),notice=p('','form-error');
    notice.setAttribute('role','alert');
    const head=el('div','dialog-head');
    head.append(el('h2','','AI draft · '+project.name),action('Close',close));
    const picker=el('select'),details=el('section'),history=el('details');
    picker.setAttribute('aria-label','Draft provider');
    for(const [id,name] of Object.entries({groq:'Groq',gemini:'Gemini',nvidia:'NVIDIA'})){
      const option=el('option','',name+' · '+info.models[id]);option.value=id;picker.append(option);
    }
    const prompt=input.value.trim();
    const display=draft=>{
      details.replaceChildren(el('strong','','Saved draft · Senior review required'));
      for(const file of draft.files)details.append(el('h4','',file.path),el('pre','',file.content));
    };
    const preview=action('Preview request',async()=>{
      details.replaceChildren();
      if(!prompt)throw Error('Type a coding request in the message box first.');
      if(d.attachments.length||d.references.length)throw Error('Remove attachments and references before requesting a text-only draft.');
      const q=await api(path+'/preview',{provider:picker.value,request:prompt});
      if(picker.value!==q.provider)return;
      const approve=action('Approve one draft · '+money(q.reserve)+' reserve',async()=>{
        picker.disabled=true;preview.disabled=true;history.hidden=true;
        details.replaceChildren(p('Waiting for '+q.model+'…'));
        try{
          const result=await api(path+'/approve',{confirmed:true,approval:q.approval});
          display(result.draft);
          details.append(p(money(result.remaining)+' remaining after holds.','hint'));
        }catch(e){details.replaceChildren();throw e;}
      },'primary');
      details.append(el('strong','',q.model),el('pre','',q.request),
        p('Only this text and DevSquad’s coding instructions go to the provider. No files or chat history. Up to '+q.limit+' output tokens. Approval expires in four minutes.','hint'),approve);
    });
    picker.onchange=()=>details.replaceChildren();
    history.append(el('summary','','Recent project drafts'));
    for(const row of info.history){
      const label=row.provider+' · '+new Date(row.created).toLocaleString();
      history.append(row.draft?action(label,async()=>display(await api(path+'/'+row.draft))):p(label+' · No saved draft yet. Check usage before retrying.'));
    }
    body.append(p('One JavaScript draft for review. No project files will change. NVIDIA is for prototyping only.'),
      p(money(info.remaining)+' available at opening. Each attempt reserves '+money(info.reserve)+' including timeouts. This is a local spending limit, not an invoice.','hint'),
      picker,preview,details,notice,history);
    modal.append(head,body);document.body.append(modal);modal.showModal();
  },'quiet'));

  controls.append(button('@ Reference',async()=>{d.minimized=false;applyMinimize();const id=s.studioProject;if(!id)throw Error('Choose a project first.');const result=await api('/studio/projects/'+id+'/references');if(s.studioProject!==id)return;referencePicker.replaceChildren();const f=field('Project file','','select',{choices:[['','Choose a project text file'],...result.files.map(p=>[p,p])]});add(referencePicker,f.wrap,button('Add reference',()=>{if(f.input.value&&!d.references.includes(f.input.value)){if(d.references.length>=3)throw Error('Use at most three references.');d.references.push(f.input.value);d.submissionId=crypto.randomUUID();redrawExtras();}referencePicker.replaceChildren();},'quiet'));},'quiet'));
  const teamArea=el('div','conversation-team-settings'),teamPanel=window.workspaceRoles?.mount(s,teamArea,selected);const teamButton=button('Team',()=>{if(!teamPanel){error.textContent='Reload Dev Squad to load team settings.';return;}teamPanel.open=!teamPanel.open;teamButton.setAttribute('aria-expanded',String(teamPanel.open));},'quiet');if(selected?.state.executionMode==='builder-only')teamButton.disabled=true;teamButton.className+=' composer-team-button';teamButton.title='Choose Builder, Tester and Reviewer; rotate or reorder roles without running agents.';teamButton.setAttribute('aria-expanded',String(teamPanel?.open===true));controls.append(teamButton);let applyMinimize=()=>{};const minimize=button('Minimize composer',()=>{d.minimized=!d.minimized;localStorage.setItem('devsquad-composer-minimized',String(d.minimized));applyMinimize();},'quiet');controls.append(minimize);
  const needsProposal=selected?.status==='ready'&&selected.state.executionMode!=='builder-only'&&!selected.state.runApproval;
  let proposal=null;
  const proposalNote=el('p','hint');
  const send=el('button','primary','Send');send.type='submit';send.value='run';send.disabled=!editable||!canWrite||(selected?.state.executionMode==='builder-only'&&(!selected.state.runApproval||!!detail?.executions?.length||Date.parse(selected.state.runApproval?.expiresAt)<=Date.now()));const save=el('button','quiet','Save message');save.type='submit';save.value='save';save.disabled=!editable;save.title='Save text and attachments into conversation history and future task instructions. No agent runs.';const stop=el('button','danger','Stop');stop.type='button';stop.onclick=async()=>{if(!selected)return;stop.disabled=true;try{await api('/studio/chats/'+selected.id+'/stop',{});await loadStudioChat(selected.id);updateActivity(s.studioDetail);}catch(e){error.textContent=e.message;}finally{stop.disabled=s.studioDetail?.status==='stopping';}};stop.hidden=!activeNow();controls.append(stop,save,send);
  const route=el('select','send-provider');
  route.setAttribute('aria-label','Send with');
  const singleAllowed=s.approvedDrafts&&editable&&canWrite&&!retryEdit&&(!selected||needsProposal)&&!selected?.state?.ownerQuestion;
  const single=()=>singleAllowed&&!!route.value;
  const disclosure=p('','composer-help provider-notice');
  disclosure.hidden=true;
  if(singleAllowed){
   for(const [value,title] of Object.entries({'':'Assigned team',groq:'Groq',gemini:'Gemini',nvidia:'NVIDIA'})){
    const opt=el('option','',title);opt.value=value;route.append(opt);
   }
   route.value=d.sendProvider||'';
   controls.insertBefore(route,save);
   composer.append(disclosure);
   route.onchange=()=>{
    d.sendProvider=route.value;
    const name=route.selectedOptions[0].textContent;
    disclosure.hidden=!single();proposalNote.hidden=single();
    composer.classList.toggle('single-provider',single());
    disclosure.textContent=single()?('Send approves one '+name+' coding draft and a $0.020 hold, including timeouts. Only this message and coding instructions are sent. 512 output tokens. No automatic retry or file changes.'+(route.value==='nvidia'?' Prototyping only.':'')):'';
    send.disabled=!canSend();
   };
  }
  const canSend=()=>single()?editable&&canWrite&&!!input.value.trim()&&!activeNow():editable&&canWrite&&!selected?.state?.ownerQuestion&&input.value.length<=100000&&(!needsProposal||!!proposal&&!proposal.issues.length)&&!(selected?.state.executionMode==='builder-only'&&(!selected.state.runApproval||!!detail?.executions?.length||Date.parse(selected.state.runApproval?.expiresAt)<=Date.now()));
  if(singleAllowed)route.onchange();else send.disabled=!canSend();

  const grow=()=>{if(!d.minimized&&Number.isFinite(input.scrollHeight)){input.style.height='auto';input.style.height=Math.min(136,Math.max(30,input.scrollHeight))+'px';}};input.oninput=()=>{d.text=input.value;d.submissionId=crypto.randomUUID();saveDraft(s,d);if(input.value.length>100000)error.textContent='This assignment is longer than the safe 100,000-character application limit. The draft is preserved; split it at a plan boundary or attach a text brief.';else if(/longer than the safe 100,000-character application limit/.test(error.textContent))error.textContent='';send.disabled=!canSend();grow();};input.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!send.disabled){e.preventDefault();composer.requestSubmit?.(send);}};input.setAttribute('aria-keyshortcuts','Control+Enter Meta+Enter');window.addEventListener('beforeunload',()=>{if(drafts.get(key(s))===d)keepDraft(s,d);});
  composer.onsubmit=async event=>{event.preventDefault();if(s.busy||!editable)return;
   if(single()&&event.submitter?.value!=='save'){
    if(d.attachments.length||d.references.length){error.textContent='Single-provider Send accepts text only. Remove attachments and references or select Assigned team.';return;}
    const prompt=input.value.trim(),provider=route.value,projectId=s.studioProject;
    if(!prompt||activeNow()||!canWrite)return;
    error.textContent='';send.disabled=save.disabled=route.disabled=input.disabled=true;
    send.textContent='Sending...';
    try{
     await guard(async()=>{
      let chat=selected;
      if(!chat){
       chat=await api('/studio/projects/'+projectId+'/sessions',{});
       const old=key(s);s.studioChat=chat.id;clearDraftKey(old);drafts.set(key(s),d);saveDraft(s,d);
      }
      const result=await api('/studio/projects/'+projectId+'/run',{chatId:chat.id,requestId:d.submissionId,expectedVersion:chat.version,sendProvider:provider,approvedReserve:20,message:{text:prompt}});
      clearDraftKey(projectId+':'+chat.id);
      scrolls.delete(projectId+':'+chat.id);
      if(s.studioProject===projectId&&s.studioChat===chat.id){
       input.value='';d.text='';d.submissionId=crypto.randomUUID();
       await refresh();
      }
     },true);
    }catch(e){error.textContent=e.message;}
    finally{route.disabled=input.disabled=false;send.textContent='Send';send.disabled=!canSend();save.disabled=!editable;}
    return;
   }
   const hasMedia=d.attachments.some(a=>['image','video'].includes(a.kind));if(hasMedia)retryEdit=null;if(retryEdit){const prompt=input.value.trim();if(!prompt){error.textContent='Edit the prompt before Send.';return;}send.disabled=true;save.disabled=true;error.textContent='';try{await guard(async()=>{await api('/studio/chats/'+selected.id+'/retry',{requestId:crypto.randomUUID(),prompt,sourceEventId:retryEdit.eventId,expectedVersion:selected.version,mode:'resume',availabilityFallback:true});retryEdit=null;input.value='';clearDraft(s);await refresh();},true);}catch(e){error.textContent=e.message;}finally{send.disabled=!canSend();save.disabled=!editable;}return;}const runRequested=event.submitter?.value!=='save'&&!activeNow();if(runRequested&&!canWrite){error.textContent='This project is read-only. Enable agent changes in Projects before Send.';return;}send.disabled=true;save.disabled=true;error.textContent='';try{await guard(async()=>{const text=input.value.trim();if(!text&&(d.attachments.length||d.references.length||!runRequested||!selected?.state.goal?.trim()||reviewed))throw Error('Write a message first.');if(d.attachments.some(a=>a.file)){await uploadAttachments(d);redrawExtras();}if(runRequested&&selected?.status==='awaiting_owner'&&!hasMedia){if(!text)throw Error('Write a message first.');await api('/studio/chats/'+selected.id+'/retry',{requestId:d.submissionId,prompt:text,expectedVersion:selected.version,mode:'new',availabilityFallback:true});clearDraft(s);scrolls.delete(key(s));await refresh();return;}if(runRequested&&needsProposal){if(!proposal||proposal.issues.length)throw Error('Refresh the team proposal before Send.');const message=text?{text:input.value,attachments:d.attachments,references:d.references,submissionId:d.submissionId}:undefined;await api('/studio/projects/'+proposal.projectId+'/run',{chatId:proposal.sessionId,requestId:d.submissionId,expectedVersion:proposal.version,proposalHash:proposal.hash,...(proposal.availabilityFallback?{availabilityFallback:true}:{}),...(proposal.limits?.council?{repairCouncil:true}:{}),...(message?{message}:{})});clearDraft(s);scrolls.delete(key(s));await refresh();return;}let savedMessage=null;if(text){const oldKey=key(s);if(!s.studioChat){const c=await api('/studio/projects/'+s.studioProject+'/sessions',{});s.studioChat=c.id;clearDraftKey(oldKey);drafts.set(key(s),d);saveDraft(s,d);}const saved=await api('/studio/chats/'+s.studioChat+'/messages',{text:input.value,attachments:d.attachments,references:d.references,submissionId:d.submissionId});savedMessage=saved;clearDraft(s);if(saved.id&&saved.id!==s.studioChat)s.studioChat=saved.id;scrolls.delete(key(s));}if(runRequested){
   if(selected&&['paused','stopped'].includes(selected.status)&&selected.state.executionMode!=='builder-only'){await api('/studio/chats/'+selected.id+'/retry',{requestId:d.submissionId,prompt:text?input.value:selected.state.goal,expectedVersion:savedMessage?.version??selected.version,mode:'resume',availabilityFallback:true});clearDraft(s);await refresh();return;}
   const next=reviewed||!selected?await api('/studio/chats/'+s.studioChat+'/send-proposal'):null;
   if(next?.issues.length)throw Error(next.issues.join(' '));
   if(next?.limits?.directTeam&&!window.confirm('Send this task, project context and test evidence to '+Object.values(next.roles).map(agentName).join(', ')+'? Up to three calls, $0.150 reserved in total. NVIDIA is for prototyping only.')){await refresh();return;}
   await api('/studio/projects/'+s.studioProject+'/run',{chatId:s.studioChat,requestId:next?d.submissionId:selected?.state.runApproval?.requestId||crypto.randomUUID(),...(next?{expectedVersion:next.version,proposalHash:next.hash,...(next.availabilityFallback?{availabilityFallback:true}:{}),...(next.limits?.council?{repairCouncil:true}:{})}:{})});clearDraft(s);
  }await refresh();},true);}catch(e){error.textContent=e.message;}finally{send.disabled=!canSend();save.disabled=!editable;}};
  const referencePicker=el('div','reference-picker');const help=el('details','composer-guidance');help.append(el('summary','','How Send, saved messages and attachments work'));add(help,p('Send starts the assigned team, including paid DeepSeek usage. Save message keeps it local and runs no agents. Send with no new text resumes unfinished work. Feedback after a review opens the next Builder task and preserves the old review.','composer-help'),p('Text/code attachments: 2 files, 4 KB each. Images: one per Send, up to 25 MiB. Videos: one per Send, up to 200 MiB. Paste or drag an image onto the message box, or use Attach. @ Reference adds a saved project-file copy. Team sets the project workers and roles. Save message adds instructions to history without running them.','composer-help'));add(composer,extras,referencePicker,controls,p(selected?.state.executionMode==='builder-only'?'Send uses only the separately approved Codex Builder. Save message runs no agents.':'Send runs the assigned team (including paid DeepSeek). Save message runs no agents.','composer-help'),help,error);teamArea.hidden=selected?.state.executionMode==='builder-only';if(needsProposal){
   proposalNote.textContent='Checking the saved team and project access…';composer.append(proposalNote);
   api('/studio/chats/'+selected.id+'/send-proposal').then(value=>{
    if(!composer.isConnected||s.studioChat!==selected.id)return;
    proposal=value;const roleNames=['builder','tester','reviewer'].map(r=>{const id=value.roles[r],model=id==='deepseek'?value.limits?.paid?.model:id==='nemotron'?value.limits?.free?.model:null;return r+' '+agentName(id)+(model?' ('+model+')':'');}).join(' · ');
    const fallback=value.policy.enabled?value.policy.allowedWorkers.map(agentName).join(', ')||'no eligible choices selected':'off';
    proposalNote.textContent=[value.project+' · '+roleNames+' · fallback '+fallback+'.',...(value.availabilityFallback?['If a worker cannot connect or is out of usage, Dev Squad can try Nemotron, then the other available independent workers.']:[]),...(value.limits?.council?['If a stage fails, Send also allows repair council discussions with '+value.limits.council.voters.map(agentName).join(', ')+'. The squad agrees on a fix before the Builder corrects failed tests or review findings. A repair can use your prepaid or subscription usage.']:[]),...(value.issues.length?value.issues:['Send authorizes this task once. Dev Squad budget and balance figures are display-only; provider account or billing errors are shown unchanged.'])].join(' ');
    if(value.limits?.directTeam)proposalNote.textContent=roleNames+' · Send shares the task, project context and test evidence with the selected providers. Three calls maximum, $0.050 held per call. No fallback. NVIDIA is for prototyping. '+value.issues.join(' ');
    send.disabled=!canSend();
   }).catch(e=>{proposalNote.textContent=e.message;});
  }
  main.append(teamArea,composer);// Collapse the whole writing area, not just the text field. Moving the same
  // Stop button keeps its handler and live state; the draft stays untouched.
  const collapsedBar=el('div','composer-collapse-bar');collapsedBar.append(el('span','composer-collapsed-label','Message Dev Squad AI…'));composer.insertBefore(collapsedBar,label);
  applyMinimize=()=>{const collapsed=d.minimized===true;input.hidden=collapsed;input.rows=1;controls.hidden=collapsed;teamArea.hidden=(collapsed&&!teamArea.dataset.inTools)||selected?.state.executionMode==='builder-only';extras.hidden=collapsed;referencePicker.hidden=collapsed;help.hidden=collapsed&&!help.dataset.inTools;collapsedBar.hidden=!collapsed;send.hidden=false;save.hidden=false;if(collapsed)collapsedBar.append(minimize,stop);else controls.append(minimize,stop,save,send);composer.classList.toggle('composer-minimized',collapsed);minimize.textContent=collapsed?'Expand composer':'Minimize composer';minimize.setAttribute('aria-label',collapsed?'Expand composer':'Minimize composer');minimize.title=collapsed?'Expand message box':'Collapse the entire message box';minimize.setAttribute('aria-expanded',String(!collapsed));};applyMinimize();queueMicrotask(grow);
  const activeLine=p('','activity-note');activeLine.dataset.liveWorkerStatus='true';
  function updateClock(value){if(!value||value.id!==selected?.id)return;for(const c of cards)c.tick();const text=window.workspaceLive?.activeStatus?.(value);if(text&&activeLine.textContent!==text)activeLine.textContent=text;}
  function updateActivity(value){if(!value||value.id!==selected?.id||!activity.isConnected)return;live=value;activity.replaceChildren();const evidence=councilPauseEvidence(value);if(evidence.length){const more=el('details','live-technical');more.append(el('summary','','What stopped it'),...evidence.map(line=>p(line,'recovery-evidence')));activity.append(more);}const e=value.executions?.findLast(x=>x.request_id===value.request_id),active=['running','stopping'].includes(value.status);
  const status=document.getElementById('chat-current-status');if(status){status.textContent=statusLabel(value);status.dataset.status=value.status;status.dataset.approval=value.state.executionMode==='builder-only'&&!value.state.runApproval?'required':'none';}
  if(active){activeLine.textContent=window.workspaceLive?.activeStatus?.(value)||agentName(value.state.currentAgent||e?.agent)+' is '+(actions[value.state.activePhase||value.state.phase]||'working on this step')+'.';activity.append(activeLine);}
  if(value.handoff){const h=value.handoff,details=el('details','live-technical');details.append(el('summary','','How the work was passed'),p(h.mode+' · '+h.phase+' → '+h.next_phase+' · '+h.status+(h.detail?.reason?' · '+h.detail.reason:''),'hint'),p('Dev Squad recorded the handoff from '+h.phase+' to '+h.next_phase+'.','hint'));activity.append(details);}
  const retryStage=()=>button(({builder:'Try building again',tester:'Try testing again',reviewer:'Try the review again'}[value.resume.phase]||'Try again'),async()=>{
   await api('/studio/chats/'+value.id+'/retry',{requestId:crypto.randomUUID(),expectedVersion:value.version,mode:'resume',availabilityFallback:true});
   await refresh();
  },'quiet');
  if(['paused','stopped'].includes(value.status)&&value.state.runApproval?.mode==='team-send'&&value.resume){
   if(!value.state.runApproval.council&&!value.state.runApproval.reviewOnly){
    activity.append(p('This run was not set to use the repair council.','hint'));
    if(value.resume.councilAvailable){const enable=button('Enable council and retry',async()=>{await api('/studio/chats/'+value.id+'/retry',{requestId:crypto.randomUUID(),expectedVersion:value.version,mode:'resume',availabilityFallback:true,repairCouncil:true});await refresh();},'quiet');enable.disabled=!canWrite||!value.resume.available;enable.title=enable.disabled?(canWrite?value.resume.reason:'Enable agent changes for this project before retrying.'):'Retry the saved stage and allow the council to use your prepaid or subscription access if repair is needed.';activity.append(enable);}
   }
   if(canWrite&&value.resume.available)activity.append(retryStage());
   else {activity.append(p(canWrite?value.resume.reason:'Enable agent changes for this project before retrying.','activity-note'));const compare=checkpointDetails(value.resume,s.studioProject,value.id);if(compare)activity.append(compare);}
  }
  notice.replaceChildren();const {failure,critical,releasedUnknown,historical,visible}=warningState(value),warningKey=value.id+':'+(value.events||[]).findLast(x=>['error','interrupted','stuck'].includes(x.kind))?.id+':'+(failure?.code||'state_alert');
  notice.hidden=(!visible&&!value.resume?.changedFiles)||dismissedWarnings.has(warningKey);if(visible||value.resume?.changedFiles){const badReply=!releasedUnknown&&invalidBuilderReply(value);const label=value.resume?.changedFiles?value.resume.reason:badReply?'DeepSeek sent a reply Dev Squad could not read, so no project files were saved. You can retry the Builder step.':failure?.code==='media_unreadable'?value.state.alert:plainFailure(value.state);notice.append(p(label,'chat-notice-label'),...(canWrite&&value.handEdits&&value.status!=='awaiting_owner'?[checkMine(value)]:[]),button('View details',()=>{window.workspaceShell?.showTools('chat-recovery-tools');const recovery=main.querySelector('.workflow-recovery');recovery?.focus?.();},'quiet'));const tech=el('details','live-technical');tech.append(el('summary','','Technical details'),p(badReply?'DeepSeek returned an invalid JSON reply.':releasedUnknown?'No verified checkpoint was accepted. '+(value.state.alert||''):pauseText(value.state)||value.resume?.reason||'No further technical details are recorded.','hint'));notice.append(tech);const compare=checkpointDetails(value.resume,s.studioProject,value.id);if(compare)notice.append(compare);if(badReply&&canWrite&&value.resume?.available&&value.resume.phase==='builder'&&value.state.runApproval?.mode==='team-send')notice.append(retryStage());if(!critical)notice.append(button('Dismiss warning',()=>{dismissedWarnings.add(warningKey);try{localStorage.setItem('devsquad.dismissed-warnings.v1',JSON.stringify([...dismissedWarnings].slice(-100)));}catch{}notice.hidden=true;},'quiet dismiss-warning'));}
  stop.hidden=!active;stop.disabled=value.status==='stopping';send.textContent=active?'Queue message':'Send';if(value.state.executionMode==='builder-only')send.disabled=!canWrite||!value.state.runApproval||!!value.executions?.length||Date.parse(value.state.runApproval?.expiresAt)<=Date.now();save.title=active?'Save for the next owner-requested task; do not interrupt or start a worker.':'Save locally; no worker starts.';const seen=new Set([...thread.querySelectorAll('[data-event-id]')].map(x=>String(x.dataset.eventId)));for(const event of value.events||[])if(!seen.has(String(event.id))&&event.kind!=='worker_lifecycle'&&!hiddenMediaEvent(event.kind)){seen.add(String(event.id));const nearEnd=thread.scrollHeight-thread.scrollTop-thread.clientHeight<60;place(event);if(nearEnd)thread.scrollTop=thread.scrollHeight;}const stay=thread.scrollHeight-thread.scrollTop-thread.clientHeight<60;paintCards(value);if(stay)thread.scrollTop=thread.scrollHeight;}
  activityUpdate=updateActivity;clockUpdate=updateClock;queueMicrotask(()=>updateActivity(s.studioDetail));if(!canWrite)main.append(p('Read-only project: '+(project?.readOnlyReason||'you can browse and Save message. Enable agent changes from Projects before Send.'),'project-readonly'));
  if(selected?.status==='awaiting_owner'&&detail&&!detail.handEdits&&!cards.some(c=>c.worked))main.append(button('Keep it',async()=>{await api('/studio/chats/'+selected.id+'/accept',{});await refresh();},'quiet owner-decision'));
 }
 window.workspaceConversation={plainEvent,plainFailure,pauseText,agentName,statusLabel,warningState,newSession,updateActivity:value=>activityUpdate(value),updateClock:value=>clockUpdate(value),mount,cleanup,globalNavigation,restoreScroll:()=>pendingScroll?.()};
})();
