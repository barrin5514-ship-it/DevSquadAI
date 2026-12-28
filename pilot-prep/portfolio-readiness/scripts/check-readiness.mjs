import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const root=path.resolve(import.meta.dirname,'..');
const required=['package.json','package-lock.json','index.html','src/App.tsx','src/main.tsx','src/styles.css','public/bedroom-reference.png','DESIGN_REFERENCE.md'];
const missing=required.filter(file=>!fs.existsSync(path.join(root,file)));
if(missing.length)throw new Error('Missing portfolio readiness files: '+missing.join(', '));
const art=fs.readFileSync(path.join(root,'public/bedroom-reference.png'));
const hash=createHash('sha256').update(art).digest('hex');
if(hash!=='a8415f86d2b089bf019ed2eec9da92e47ac10c38022bebb108dde47ead3672b0')throw new Error('Approved artwork hash changed');
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
if(!pkg.scripts?.build||!pkg.dependencies?.react||!pkg.devDependencies?.vite)throw new Error('Toolchain scripts or pinned dependencies are missing');
if(!fs.existsSync(path.join(root,'dist/index.html')))throw new Error('Production build output is missing; run npm run build');
console.log(JSON.stringify({ok:true,artHash:hash,bytes:art.length,dependencies:Object.keys(pkg.dependencies),devDependencies:Object.keys(pkg.devDependencies)},null,2));
