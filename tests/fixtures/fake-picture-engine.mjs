// SIMULATION: stands in for the real picture engine in tests. It draws nothing.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const arg=name=>process.argv[process.argv.indexOf(name)+1],out=arg('--output-directory'),mode=process.env.FAKE_PICTURE_MODE||'ok';
const note=value=>fs.appendFileSync(path.join(out,'calls.jsonl'),JSON.stringify(value)+'\n');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
// The real engine writes how a picture was made into the file, before the picture itself.
const signed=graph=>{const text=Buffer.from('prompt\0'+JSON.stringify(graph),'latin1'),part=Buffer.alloc(12+text.length);part.writeUInt32BE(text.length);part.write('tEXt',4,'latin1');text.copy(part,8);return Buffer.concat([png.subarray(0,33),part,png.subarray(33)]);};
const jobs=new Map();let made=0;
note({started:process.pid,args:process.argv.slice(2),env:Object.keys(process.env)});
if(mode==='no-start')process.exit(1);
http.createServer(async(req,res)=>{
 let raw='';for await(const part of req)raw+=part;
 const json=value=>res.setHeader('content-type','application/json').end(JSON.stringify(value));
 if(req.url==='/system_stats')return json({});
 if(req.url==='/interrupt'){note({interrupt:true});for(const id of jobs.keys())jobs.set(id,{status:{status_str:'error',completed:false,messages:[]}});return json({});}
 if(req.url==='/prompt'){
  const {prompt}=JSON.parse(raw),id='job'+(++made);note({prompt});
  if(mode==='crash'&&made===2)process.exit(134);
  if(mode==='hang')jobs.set(id,null);
  else{const filename=prompt.out.inputs.filename_prefix+'_00001_.png';fs.writeFileSync(path.join(out,filename),signed(prompt));jobs.set(id,{status:{completed:true,status_str:'success'},outputs:{out:{images:[{filename}]}}});}
  return json({prompt_id:id});
 }
 const id=req.url.split('/').at(-1),job=jobs.get(id);json(job?{[id]:job}:{});
}).listen(Number(arg('--port')),'127.0.0.1');
