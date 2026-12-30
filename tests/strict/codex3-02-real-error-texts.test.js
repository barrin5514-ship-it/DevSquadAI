import {test,a,lab,team,D,C,L,N,text,calls,safe,finish} from './codex3-lab.js'
const stderr=message=>({cli(child){
 child.stderr.emit('data',Buffer.from(message+'\r\n'))
 child.finish(1)
}})
const event=value=>({cli(child,out){out(value);child.finish(1)}})
const http=(status,message)=>({http:()=>Response.json({error:{message,code:status}},{status})})
async function lose(t,agent,error){
 const roles=agent===D?team(C,L,D):agent===C?team(D,L,C):team(D,C,agent)
 const f=await lab(t,{roles,wire:id=>id===agent?error:null})
 const result=await f.run()
 a.ok(result.fired,f.trace())
 finish(f,result)
 a.equal(calls(f,'builder').length,1)
 a.equal(calls(f,'tester').length,1)
 a.notEqual(calls(f,'reviewer').at(-1).agent,agent)
 a.ok(result.calls<=7,f.trace())
}

// Safety: A Codex busy websocket error could strand tested files despite an independent spare.
test('G011 Codex busy websocket',async t=>{
 await lose(t,C,stderr('ERROR: exceeded retry limit, last status: 503 Service Unavailable'))
})

// Safety: A Codex refresh token expired error could strand tested files despite an independent spare.
test('G012 Codex refresh token expired',async t=>{
 await lose(t,C,event({type:'turn.failed',error:{message:'Your access token could not be refreshed because your refresh token was already used. Please log out and sign in again.'}}))
})

// Safety: A Codex DNS resolution error could strand tested files despite an independent spare.
test('G013 Codex DNS resolution',async t=>{
 await lose(t,C,stderr('error sending request for url (https://api.openai.com/v1/responses): dns error: No such host is known. (os error 11001)'))
})

// Safety: A Codex Rust panic after startup error could strand tested files despite an independent spare.
test('G014 Codex Rust panic after startup',async t=>{
 await lose(t,C,stderr("thread 'main' panicked at core/src/client.rs:312:9: channel closed"))
})

// Safety: A Claude OAuth unauthorized error could strand tested files despite an independent spare.
test('G015 Claude OAuth unauthorized',async t=>{
 await lose(t,L,event({type:'result',subtype:'success',is_error:true,result:'API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth token has expired."}} · Please run /login'}))
})

// Safety: A Claude overloaded at capacity error could strand tested files despite an independent spare.
test('G016 Claude overloaded at capacity',async t=>{
 await lose(t,L,stderr('API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'))
})

// Safety: A Claude session allowance exhausted error could strand tested files despite an independent spare.
test('G017 Claude session allowance exhausted',async t=>{
 await lose(t,L,event({type:'result',subtype:'success',is_error:true,result:"You've hit your session limit · resets 3pm (America/New_York)"}))
})

// Safety: A DeepSeek invalid key at review error could strand tested files despite an independent spare.
test('G018 DeepSeek invalid key at review',async t=>{
 await lose(t,D,http(401,'Authentication Fails, Your api key is invalid'))
})

// Safety: A DeepSeek upstream gateway timeout error could strand tested files despite an independent spare.
test('G019 DeepSeek upstream gateway timeout',async t=>{
 await lose(t,D,{http:()=>new Response('<html>504 Gateway Time-out</html>',{status:504})})
})

// Safety: A OpenRouter no upstream endpoints error could strand tested files despite an independent spare.
test('G020 OpenRouter no upstream endpoints',async t=>{
 await lose(t,N,http(503,'No available providers are available for your selected model.'))
})
