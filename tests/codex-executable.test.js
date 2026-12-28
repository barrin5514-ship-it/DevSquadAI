import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {codexExecutable} from '../src/services/codex-executable.js';

const apps=path.join('C:/Program Files','WindowsApps'),exe=name=>path.join(apps,name,'app/resources/codex.exe');
const legacy=path.join('C:/Users/fixture','AppData/Local/Programs/OpenAI/Codex/bin/codex.exe');
const find=(installed,names)=>codexExecutable({platform:'win32',env:{USERPROFILE:'C:/Users/fixture',ProgramFiles:'C:/Program Files',PATH:''},exists:file=>installed.includes(file),packages:()=>names});
const older='OpenAI.Codex_26.9.100.0_x64__2p2nqsd0c76g0',newer='OpenAI.Codex_26.12.5.0_x64__2p2nqsd0c76g0';

test('Codex installed from the Store is found without a PATH entry, newest version first',()=>{
 assert.equal(find([exe(older),exe(newer)],[older,newer]),exe(newer));
 assert.equal(find([exe(older)],[older,newer]),exe(older));
});
test('only the genuine Codex package name is trusted',()=>{
 for(const name of ['OpenAI.Codex_26.12.5.0_x64__aaaaaaaaaaaaa','OpenAI.CodexOther_26.12.5.0_x64__2p2nqsd0c76g0','../fixture/OpenAI.Codex_1.0.0.0_x64__2p2nqsd0c76g0'])
  assert.equal(find([exe(name)],[name]),legacy);
});
test('the standalone install still wins, and a missing Codex reports the usual path',()=>{
 assert.equal(find([legacy,exe(newer)],[newer]),legacy);
 assert.equal(find([],[]),legacy);
});
