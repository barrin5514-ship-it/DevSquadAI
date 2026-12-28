// SIMULATION: stands in for the real speech program in tests. It does not listen to anything.
const parts=[];for await(const part of process.stdin)parts.push(part);
const mode=process.env.FAKE_SPEECH_MODE;
if(mode==='crash')process.exit(3);
if(mode==='hang')await new Promise(resolve=>setTimeout(resolve,60000));
if(mode==='report')console.log(JSON.stringify({bytes:Buffer.concat(parts).length,args:process.argv.slice(2),env:Object.keys(process.env)}).replaceAll('[','<').replaceAll(']','>'));
else console.log(mode==='invented'?'[THANKS FOR WATCHING]':mode==='noise'?'(birds chirping)':' How do I change\r\n a flat tire? [BLANK_AUDIO]');
