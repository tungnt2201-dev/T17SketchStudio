// Syntax check for every shipped script (the app has no bundler, so a typo would only show at runtime).
'use strict';
const {execFileSync}=require('node:child_process');const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..');
const files=['app.js','filters-v2.js','filters-worker.js','focus-mask.js','focus-render.js','focus-ui.js','harvester-ui.js','electron/main.cjs','electron/preload.cjs','electron/harvester-main.cjs','electron/harvester-render.cjs',...fs.readdirSync(path.join(root,'harvester')).filter(f=>f.endsWith('.cjs')).map(f=>'harvester/'+f),...fs.readdirSync(path.join(root,'filters')).filter(f=>f.endsWith('.js')).map(f=>'filters/'+f)];
for(const f of files)execFileSync(process.execPath,['--check',path.join(root,f)],{stdio:'inherit'});
// every script referenced by index.html and the worker must exist and be packaged
const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),worker=fs.readFileSync(path.join(root,'filters-worker.js'),'utf8');
const refs=[...html.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]).concat([...worker.matchAll(/'([\w\-/]+\.js)'/g)].map(m=>m[1]));
for(const r of refs)if(!fs.existsSync(path.join(root,r)))throw new Error('missing script referenced by the app: '+r);
console.log('syntax OK:',files.length,'files;',new Set(refs).size,'script references resolved');
