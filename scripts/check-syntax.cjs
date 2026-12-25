// Syntax check for every shipped script (the app has no bundler, so a typo would only show at runtime).
'use strict';
const {execFileSync}=require('node:child_process');const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..');
const files=['app.js','history.js','project.js','focus-worker.js','filters-v2.js','filters-worker.js','focus-mask.js','focus-render.js','focus-layers.js','focus-ui.js','harvester-ui.js','shortcuts.js',...fs.readdirSync(path.join(root,'harvester')).filter(f=>f.endsWith('.cjs')).map(f=>'harvester/'+f),...fs.readdirSync(path.join(root,'electron')).filter(f=>f.endsWith('.cjs')).map(f=>'electron/'+f),...fs.readdirSync(path.join(root,'electron/vision')).filter(f=>f.endsWith('.cjs')).map(f=>'electron/vision/'+f),...fs.readdirSync(path.join(root,'vision')).filter(f=>f.endsWith('.js')).map(f=>'vision/'+f),...fs.readdirSync(path.join(root,'filters')).filter(f=>f.endsWith('.js')).map(f=>'filters/'+f),...fs.readdirSync(path.join(root,'scan')).filter(f=>f.endsWith('.js')).map(f=>'scan/'+f),...fs.readdirSync(path.join(root,'compose')).filter(f=>f.endsWith('.js')).map(f=>'compose/'+f),...fs.readdirSync(path.join(root,'pdf')).filter(f=>f.endsWith('.js')).map(f=>'pdf/'+f),...fs.readdirSync(path.join(root,'grade')).filter(f=>f.endsWith('.js')).map(f=>'grade/'+f)];
for(const f of files)execFileSync(process.execPath,['--check',path.join(root,f)],{stdio:'inherit'});
// every script referenced by index.html and the worker must exist and be packaged
const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),worker=fs.readFileSync(path.join(root,'filters-worker.js'),'utf8')+fs.readFileSync(path.join(root,'focus-worker.js'),'utf8');
const refs=[...html.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]),pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
// workers started by the Semantic Vision engine
const eng=fs.readFileSync(path.join(root,'vision/vision-engine.js'),'utf8');for(const m of eng.matchAll(/'(vision\/[\w-]+\.js)'/g))refs.push(m[1]);
// Smart Scan worker and the script it imports (relative to scan/)
const sui=fs.readFileSync(path.join(root,'scan/scan-ui.js'),'utf8'),swk=fs.readFileSync(path.join(root,'scan/scan-worker.js'),'utf8');for(const m of sui.matchAll(/new Worker\('([^']+)'\)/g))refs.push(m[1]);for(const m of swk.matchAll(/importScripts\('([^']+)'\)/g))refs.push('scan/'+m[1]);
// Photo Grade worker and its imports (relative to grade/)
refs.push('grade/grade-worker.js');for(const m of fs.readFileSync(path.join(root,'grade/grade-worker.js'),'utf8').match(/importScripts\((.*?)\)/)[1].matchAll(/'([^']+)'/g))refs.push('grade/'+m[1]);
// PDF Studio worker and its libraries
for(const f of ['pdf-core.js','pdf-worker.js','vendor/pdf-lib.min.js','vendor/fontkit.min.js','vendor/pdf.min.mjs','vendor/pdf.worker.min.mjs'])refs.push('pdf/'+f);
const refs0=refs.concat([...worker.matchAll(/'([\w\-/]+\.js)'/g)].map(m=>m[1]));
for(const r of refs0.concat([...worker.matchAll(/'([\w\-/]+\.js)'/g)].map(m=>m[1]))){if(!fs.existsSync(path.join(root,r)))throw new Error('missing script referenced by the app: '+r);const top=r.split('/')[0];if(!pkg.build.files.some(g=>g===r||g===top+'/**/*'))throw new Error('script not packaged (package.json build.files): '+r)}
console.log('syntax OK:',files.length,'files;',new Set(refs).size,'script references resolved');
