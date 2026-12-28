import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const genuine=/^OpenAI\.Codex_([\d.]+)_x64__2p2nqsd0c76g0$/i;
let installed;
// Windows blocks listing the WindowsApps folder, so ask for the package names.
function installedPackages(){
  if(installed)return installed;
  const reg=path.join(process.env.SystemRoot||'C:/Windows','System32/reg.exe');
  const key='HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages';
  const result=spawnSync(reg,['query',key,'/k','/f','OpenAI.Codex_'],{encoding:'utf8',windowsHide:true,timeout:5000});
  const names=String(result.stdout||'').split(/\r?\n/).map(line=>line.trim().split('\\').at(-1));
  if(result.status===0)installed=names;
  return names;
}
const newestFirst=(a,b)=>genuine.exec(b)[1].localeCompare(genuine.exec(a)[1],'en',{numeric:true});

export function codexExecutable({platform=process.platform,env=process.env,exists=fs.existsSync,packages=installedPackages}={}) {
  const legacy = path.join(env.USERPROFILE || '', 'AppData/Local/Programs/OpenAI/Codex/bin/codex.exe');
  if (platform !== 'win32' || exists(legacy)) return legacy;

  const apps = path.join(env.ProgramFiles || 'C:/Program Files', 'WindowsApps');
  const packaged = /^OpenAI\.Codex_[\d.]+_x64__2p2nqsd0c76g0\\app\\resources\\codex\.exe$/i;
  for (const directory of (env.PATH || '').split(';')) {
    const executable = path.resolve(directory, 'codex.exe');
    if (packaged.test(path.relative(apps, executable)) && exists(executable)) return executable;
  }
  const names = packages().filter(name => genuine.test(name)).sort(newestFirst);
  return names.map(name => path.join(apps, name, 'app/resources/codex.exe')).find(file => exists(file)) || legacy;
}
