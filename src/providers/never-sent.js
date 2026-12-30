// A call that failed before a connection existed was surely never received, so
// another worker may take over. Anything less certain stays an unknown outcome.
const beforeConnection=new Set(['ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ENETUNREACH','EHOSTUNREACH','ENETDOWN','UND_ERR_CONNECT_TIMEOUT']);
export function neverSent(error){
 // The "Dev Squad Free" start file refuses paid addresses and unknown models itself, before anything is sent.
 if(['Free provider mode','Free model required','Zero price not verified'].includes(error?.message))return true;
 for(let at=error,depth=0;at&&depth<5;at=at.cause,depth++)if(beforeConnection.has(at.code))return !at.errors?.some(e=>!beforeConnection.has(e?.code));
 return false;
}
