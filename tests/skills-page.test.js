import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const window={};vm.runInNewContext(fs.readFileSync(new URL('../src/dashboard/skills.js',import.meta.url),'utf8'),{window});
const read=(...a)=>({...window.workspaceSkills.readFile(...a)});
test('a skill file with a header fills in the name and text',()=>{
 assert.deepEqual(read('\uFEFF---\r\nname: "tidy-tables"\r\ndescription: Use for tables\r\nwords: table, grid\r\n---\r\n# Tables\r\nRight-align numbers.'),{name:'tidy tables',words:'table, grid',text:'Use for tables\n\n# Tables\nRight-align numbers.'});
});
test('a plain file uses its heading or its file name',()=>{
 assert.equal(read('# Good photos\nUse small files.').name,'Good photos');assert.deepEqual(read('Just text.','my_notes.txt'),{name:'my notes',words:'',text:'Just text.'});
});
