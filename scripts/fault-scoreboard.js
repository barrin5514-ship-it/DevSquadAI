// Free, offline scoreboard: breaks simulated AI replies in every place and
// reports how Dev Squad coped. No network, credentials or real AI is used.
// Usage: node scripts/fault-scoreboard.js [part/parts] [fault name]
import {faultLab,broken,places,replyFaults,connectionFaults,reviewFaults} from '../tests/helpers/fault-lab.js';

const [part,parts]=(process.argv[2]||'0/1').split('/').map(Number),only=process.argv[3];
const list=[{fault:null,name:'no fault',at:'builder'}];
for(const fault of [...Object.keys(replyFaults),...connectionFaults,'crash'])for(const place of places)if(place.at!=='council_diagnosis')for(const times of fault==='crash'?[1]:[1,Infinity])list.push({fault,...place,times});
for(const fault of Object.keys(reviewFaults))for(const times of [1,Infinity])list.push({fault,...places.find(p=>p.at==='reviewer'),times});
const mine=list.filter(c=>!only||c.fault===only).filter((_,i)=>i%parts===part);
const tally={finished:0,'paused, Retry worked':0,'paused, only Rebuild worked':0,'paused, folder stays locked':0,problem:0};
for(const c of mine){
 const lab=await faultLab(c);let line,kind,rebuilt=false,locked=false;
 try{
  const first=await lab.run(),bad=broken(first);let after=null;
  if(first.status==='paused'){after=await lab.recover();rebuilt=after.how==='Rebuild';
   // Known limit: nobody saw the old worker close, so its folder lock is kept on purpose.
   locked=c.fault==='crash'&&after.locked&&/Lock retained/.test(after.refused||'');if(!locked)   bad.push(...broken(after).map(text=>'after Retry: '+text));if(!locked&&after.status!=='awaiting_owner'&&!after.refused)bad.push('after Retry: still '+after.status+' '+(after.code||''));}
  if(c.fault&&!first.fired)bad.push('the fault never fired');
  kind=bad.length?'problem':first.status==='awaiting_owner'?'finished':locked?'paused, folder stays locked':rebuilt?'paused, only Rebuild worked':'paused, Retry worked';
  line=[c.fault||'none',c.name,c.times===Infinity?'every time':'once',kind,'calls '+first.calls,'repairs '+first.repairs,first.code||'-',bad.join('; '),kind==='finished'?'':first.alert.slice(0,150)].join(' | ');
 }catch(error){kind='problem';line=[c.fault||'none',c.name,'LAB ERROR',error.message].join(' | ');}
 finally{await lab.close().catch(error=>console.log('close problem',error.message));}
 tally[kind]++;console.log(line);
}
console.log('SCORE',JSON.stringify(tally),'of',mine.length);
process.exit(0);
