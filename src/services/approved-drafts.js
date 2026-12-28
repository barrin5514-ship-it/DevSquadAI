import {randomUUID} from 'node:crypto';

import {ProviderAdapter} from '../providers/adapter.js';

import {providerDefinitions} from '../providers/config.js';

import permit from '../providers/draft-permit.cjs';

import {object,text} from '../middleware/ai-validation.js';

import {ApiError} from '../middleware/errors.js';



const models = new Map([

  ['groq','openai/gpt-oss-120b'],

  ['gemini','gemini-3.8-flash'],

  ['nvidia','nvidia/nemotron-3.5-super-vl-120b-a12b']

]);

const allowance=698, reserve=20, limit=512; // thousandths of a dollar, conservative holds

export function draftRoutes(router,team,ai,send,transport=fetch){

  const db=team.db, quotes=new Map();

  db.exec('CREATE TABLE IF NOT EXISTS approved_project_drafts (approval TEXT PRIMARY KEY, project TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, reserved INTEGER NOT NULL, created INTEGER NOT NULL, draft TEXT)');

  const remaining=()=>allowance-db.prepare('SELECT COALESCE(SUM(reserved),0) AS spent FROM approved_project_drafts').get().spent;

  const path='/studio/projects/:id/ai-drafts';

  function project(req){

    const id=req.params.id;

    team.studio.projectsManager?.active(id);

    team.store.project(id);

    return id;

  }

  function settings(id){

    const model=models.get(id);

    if(!model)throw new ApiError(400,'Choose Groq, Gemini or NVIDIA.');

    const p=team.config.ai.providers.find(x=>x.id===id);

    if(!p?.key)throw new ApiError(409,'Provider key unavailable.');

    return {...p,...providerDefinitions[id],model};

  }

  function validateText(request){

    if(Buffer.byteLength(JSON.stringify(request))>2400)throw new ApiError(400,'Shorten this draft request to 2400 encoded bytes.');

    if(team.config.ai.providers.some(x=>x.key&&request.includes(x.key)))throw new ApiError(400,'Remove credentials before submitting.');

  }

  router.get(path,(req,res)=>{

    const id=project(req);

    const history=db.prepare('SELECT provider,model,draft,created FROM approved_project_drafts WHERE project=? AND substr(approval,1,5)<>\'team-\' ORDER BY rowid DESC LIMIT 10').all(id);

    send(res,{remaining:remaining(),reserve,limit,history,models:Object.fromEntries(models)});

  });

  router.get(path+'/:draft',(req,res)=>{

    if(!db.prepare('SELECT 1 FROM approved_project_drafts WHERE project=? AND draft=?').get(project(req),req.params.draft))throw new ApiError(404,'Unknown project draft.');

    send(res,ai.draft(req.params.draft));

  });

  router.post(path+'/preview',(req,res)=>{

    object(req.body,['request','provider'],['request','provider']);

    const id=project(req),p=settings(req.body.provider),request=text(req.body.request,'request',2000);

    validateText(request);

    if(remaining()<reserve)throw new ApiError(409,'Draft allowance exhausted. A new budget requires approval.');

    for(const [k,v] of quotes)if(v.until<=Date.now())quotes.delete(k);

    if(quotes.size>=100)throw new ApiError(429,'Too many open previews.');

    const approval=randomUUID(),until=Date.now()+240000;

    quotes.set(approval,{id,provider:p.id,request,until});

    send(res,{approval,provider:p.id,model:p.model,request,reserve,remaining:remaining(),limit,until});

  });

  router.post(path+'/approve',async(req,res)=>{

    object(req.body,['approval','confirmed'],['approval','confirmed']);

    const id=project(req),{approval,confirmed}=req.body,q=quotes.get(approval);

    if(!q||q.id!==id||confirmed!==true||Date.now()>=q.until)throw new ApiError(409,'Preview missing, expired or already used.');

    quotes.delete(approval);

    const result=await generate(id,q,approval);

    send(res,result,201);

  });



  // Regular Send may explicitly choose a single coding provider. All team runs

  // continue through the existing proposal and role checks on the next route.

  const inFlight=new Set();

  router.post('/studio/projects/:id/run',async(req,res,next)=>{

    if(!Object.hasOwn(req.body??{},'sendProvider'))return next();

    const fields=['sendProvider','chatId','requestId','expectedVersion','message','approvedReserve'];

    object(req.body,fields,fields);

    const {sendProvider,chatId,requestId,expectedVersion,message,approvedReserve}=req.body;

    const id=project(req),p=settings(sendProvider);

    object(message,['text'],['text']);

    const request=text(message.text,'request',2000);

    validateText(request);

    if(approvedReserve!==reserve||typeof requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(requestId))

      throw new ApiError(400,'Send requires a fresh submission and the displayed spending limit.');

    const studio=team.studio,chat=studio.get(chatId);

    studio.projectsManager?.assertWrite(id);

    studio.service.verify(id,studio.root(id).root);

    if(chat.project_id!==id||chat.status!=='ready'||chat.version!==expectedVersion||

       chat.state.ownerQuestion||chat.state.runApproval||chat.state.executionMode==='builder-only'||inFlight.has(chatId))

      throw new ApiError(409,'Choose a new or idle conversation and refresh before sending.');

    const approval='send-'+requestId;

    if(db.prepare('SELECT 1 FROM approved_project_drafts WHERE approval=?').get(approval))

      throw new ApiError(409,'This message has already been submitted.');

    inFlight.add(chatId);

    let saved=false;

    try{

      const result=await generate(id,{provider:p.id,request},approval,()=>{

        studio.message(chatId,{text:request,submissionId:requestId});

        saved=true;

      });

      studio.event(chatId,'provider_draft',{draftId:result.draft.id,projectId:id,

        model:p.model,taskId:result.taskId,summary:'Draft saved for senior review - '+p.model,

        remaining:result.remaining},p.id);

      send(res,{chatId,draftId:result.draft.id,state:result.state,remaining:result.remaining},201);

    }catch(error){

      if(!saved)throw error;

      const status=error.draftHttpStatus;
      const reason=status>=400?'HTTP '+status:status===200?'Draft validation failed':'No response confirmed';
      studio.event(chatId,'provider_failed',{summary:reason+'. No confirmed draft from '+p.model+'. Check project drafts and usage before retrying. No fallback was sent.'},p.id);

      send(res,{chatId,state:'failed',reason,remaining:remaining()});

    }finally{inFlight.delete(chatId);}

  });

  async function generate(id,q,approval,before=()=>{}){

    const p=settings(q.provider);

    let sent=false;

    const adapter=new ProviderAdapter({...p,free:false,requiresVerification:true,

      evaluationAccess:()=>!sent,verificationReason:()=>sent?'Already sent':null,

      verifyBeforeGenerate:()=>{if(sent)throw new Error('Approval used');},

      structured:true,reasoningEffort:p.id==='nvidia'?'none':undefined

    },{tokenLimit:limit,timeout:150000,fetchImpl:(url,o)=>{

      const target=p.base+(p.id==='gemini'?'/models/'+p.model+':generateContent':'/chat/completions');

      const b=JSON.parse(o.body);

      if(sent||url!==target||o.method!=='POST'||o.redirect!=='error'||Buffer.byteLength(o.body)>4096||

        (b.generationConfig?.maxOutputTokens??b.max_completion_tokens??b.max_tokens)!==limit||

        (p.id!=='gemini'&&b.model!==p.model)||b.tools||b.stream||b.n)throw new Error('Outside approved scope');

      sent=true;

      return transport(url,permit.authorize(o));

    }});

    db.prepare('INSERT OR IGNORE INTO ai_providers (id,provider_name,model_name,enabled) VALUES (?,?,?,0)').run(p.id,p.id,p.model);

    const claim=db.prepare('INSERT INTO approved_project_drafts SELECT ?,?,?,?,?,?,NULL WHERE (SELECT COALESCE(SUM(reserved),0) FROM approved_project_drafts)+?<=?')

      .run(approval,id,p.id,p.model,reserve,Date.now(),reserve,allowance);

    if(!claim.changes)throw new ApiError(409,'Draft budget exhausted.');

    try{

      before();

      const result=await ai.generate(id,{request:q.request},adapter);

      db.prepare('UPDATE approved_project_drafts SET draft=? WHERE approval=?').run(result.draft.id,approval);

      return {...result,remaining:remaining()};

    }finally{

      if(!sent)db.prepare('DELETE FROM approved_project_drafts WHERE approval=?').run(approval);

    }

    }

}

