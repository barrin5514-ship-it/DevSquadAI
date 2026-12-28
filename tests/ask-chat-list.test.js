import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context=vm.createContext({window:{},Intl,Date});
vm.runInContext(fs.readFileSync(new URL('../src/dashboard/ask-chats.js',import.meta.url),'utf8'),context);
const {chatNote,sameName}=context.window.devSquadChats,now=new Date(2026,11,28,15,0).getTime();
const chat=(id,title,last,extra={})=>({id,title,messages:[{role:'user',content:title},{role:'assistant',content:'Sure'},{role:'user',content:last},{role:'assistant',content:'Done'}],...extra});

test('each chat shows when it was last used and what was asked last',()=>{
 assert.match(chatNote(chat('a','Tip calculator','Use 22%\n instead of 18%',{at:new Date(2026,11,28,9,5).getTime()}),now),/^Today, 9:05\sAM · Use 22% instead of 18%$/);
 assert.match(chatNote(chat('a','T','Hi',{at:new Date(2026,11,27,9,5).getTime()}),now),/^Yesterday, /);
 assert.match(chatNote(chat('a','T','Hi',{at:new Date(2026,11,2,9,5).getTime()}),now),/^Dec 2 · Hi$/);
 assert.match(chatNote(chat('a','T','Hi',{at:new Date(2025,11,2).getTime()}),now),/^Dec 2, 2025 · Hi$/);
});
test('an older chat without a saved time still shows its last message, and one message is not repeated',()=>{
 assert.equal(chatNote(chat('a','T','Hi'),now),'Hi');
 assert.equal(chatNote({id:'a',title:'Only one',messages:[{role:'user',content:'Only one'}]},now),'');
 assert.equal(chatNote({id:'a',title:'T',messages:[]},now),'');
});
test('a chat that became a project says so',()=>{
 assert.match(chatNote(chat('a','T','Hi',{project:{id:'p'}}),now),/^Project · Hi$/);
});
test('chats with the same name are found, whatever their case, and different ones are not',()=>{
 const list=[chat('a','Tip calculator','x'),chat('b','tip  calculator','y'),chat('c','Bike shop','z')];
 assert.equal(sameName(list,list[0]),1);assert.equal(sameName(list,list[2]),0);assert.equal(sameName(list,null),0);
});
