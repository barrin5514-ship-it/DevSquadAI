import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/index.js';
import {currentProject,planningNote,PLANNING_RULES,PLAN_FORMAT} from '../src/services/ask-plan.js';

// Every model reply in this file is a fixture. Ollama itself is never contacted.
const user=content=>({role:'user',content}),bot=content=>({role:'assistant',content});
const GROOMER='Help me plan a small website, then write the finished plan in one reply. Maple & Mutt is a dog groomer. People book a visit. A Full Groom is $85. '+'Bookings can never overlap. '.repeat(15);
const TACOS='Help me plan a small web app, then write the finished plan in one reply. Ember & Lime is a taco truck. Street Corn is $5.00. '+'Orders show in the kitchen. '.repeat(15);
const old=[user(GROOMER),bot('Groomer plan. Each visit is booked.')];

test('a full request for a new project starts afresh in an old chat, and changes to a project do not',()=>{
 assert.deepEqual(currentProject([...old,user(TACOS),bot('Plan'),user('Make the corn $6')]),[user(TACOS),bot('Plan'),user('Make the corn $6')]);
 assert.deepEqual(currentProject([user(GROOMER)]),[user(GROOMER)]);
 const long=' Keep everything else the same as it was.'.repeat(12);
 for(const more of ['Make the button bigger.'+long,'Fix these things in the plan and write it again.'+long,'Also build a calculator into the site for prices.'+long,'Add a new page to the app that shows a tracker.'+long,'Build a game','How do I create a website?'])assert.equal(currentProject([...old,user(more)]).length,3,more.slice(0,50));
 assert.equal(currentProject([...old,{...bot(TACOS)},user('ok')]).length,4,'only the person can start a project');
});
test('booking rules from an earlier project do not reach the next one',()=>{
 assert.doesNotMatch(planningNote(currentProject([...old,user(TACOS)])),/real calendar date/);
 assert.match(planningNote(currentProject([user(TACOS),bot('Plan'),user(GROOMER)])),/real calendar date/);
});
test('plans must not keep saved things only in memory',()=>{assert.match(PLANNING_RULES,/never only in memory/i);});
test('the model gets only the new project, both for the chat and for turning it into a project',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ask-new-')),sent=[];
 const fetchImpl=async(url,options)=>{assert.ok(url.startsWith('http://127.0.0.1:11434/'));if(url.endsWith('/api/tags'))return Response.json({models:[{name:'my-ai-fast:latest'}]});
  const body=JSON.parse(options.body);sent.push(JSON.stringify(body.messages));
  return body.format?Response.json({message:{content:JSON.stringify({about:'A taco truck app.',must:['Street Corn is $5.00'],name:'Ember Lime',questions:[],tests:['A groom costs $85','Corn costs $5.00'],users:'Customers'})},done_reason:'stop'}):new Response('{"message":{"content":"Plan"}}\n{"done":true,"done_reason":"stop"}\n');};
 const runtime=createApp(loadConfig({DATABASE_PATH:path.join(dir,'db.sqlite'),WORKSPACE_DIR:path.join(dir,'w'),BACKUP_DIR:path.join(dir,'b')}),{fetchImpl}),server=runtime.app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.closeAllConnections();await new Promise(done=>server.close(done));runtime.db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port,token=(await(await fetch(base+'/api/console/session')).json()).data.token;
 const send=(route,messages)=>fetch(base+'/api/ask/'+route,{method:'POST',headers:{'content-type':'application/json','x-dashboard-token':token},body:JSON.stringify({model:'my-ai-fast',messages})});
 await(await send('chat',[...old,user(TACOS)])).text();assert.match(sent.at(-1),/Ember/);assert.doesNotMatch(sent.at(-1),/Maple|Every booking has/);
 const plan=await(await send('plan',[...old,user(TACOS),bot('Plan')])).json();assert.match(sent.at(-1),/Ember/);assert.doesNotMatch(sent.at(-1),/Maple/);
 assert.deepEqual(plan.data.checks,['Corn costs $5.00'],'amounts of the old project are not accepted either');
});
test('a detailed request has room for all its rules',()=>{assert.ok(PLAN_FORMAT.properties.must.maxItems>=50);});
