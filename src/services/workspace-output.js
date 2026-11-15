// Saved output is evidence, not an interactive shell or a claim that tests run now.
import {redactWorkspaceCredentials} from './studio-privacy.js';

export function outputText(team,value){return redactWorkspaceCredentials(team,String(value??'')).replace(/Bearer\s+(?!\[)[^\s"']+/gi,'Bearer [removed]').replace(/[A-Za-z]:[\\/][^\r\n"<>]*/g,'[local path removed]').slice(0,16000);}
export function cleanOutput(team,value){if(typeof value==='string')return outputText(team,value);if(Array.isArray(value))return value.map(v=>cleanOutput(team,v));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,/^(?:password|apiKey|token|authorization|secret)$/i.test(k)?'[private value removed]':cleanOutput(team,v)]));return value;}
export function developmentOutput(studio,id){const chat=studio.detail(id),clean=value=>cleanOutput(studio.team,value);return {chatId:id,projectId:chat.project_id,status:chat.status,records:chat.events.filter(e=>!['message','task','session_created'].includes(e.kind)).map(e=>({id:e.id,kind:e.kind,agent:e.agent,time:e.created_at,content:clean(e.content)})),tests:chat.state.tests?clean(chat.state.tests):null};}
