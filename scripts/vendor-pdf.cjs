// Copies the PDF libraries and fonts used by PDF Studio from node_modules into pdf/vendor (committed, so the app
// needs no network and no bundler). Run after changing a version in package.json:  node scripts/vendor-pdf.cjs
'use strict';
const {execFileSync}=require('node:child_process');const fs=require('node:fs'),path=require('node:path');const root=path.join(__dirname,'..'),nm=path.join(root,'node_modules'),out=path.join(root,'pdf/vendor');
const cp=(a,b)=>{const d=path.join(out,b);fs.mkdirSync(path.dirname(d),{recursive:true});fs.cpSync(path.join(nm,a),d,{recursive:true})};
// Fonts are cut to Latin + Vietnamese + common symbols once, here (pip install fonttools): the files are small enough
// to embed whole, because fontkit's own subsetter fails on Arimo / Tinos.
const RANGES='U+0020-007E,U+00A0-024F,U+02C6-02DD,U+0300-0323,U+0391-03C9,U+1E00-1EFF,U+2010-2027,U+2030-203A,U+2044,U+2070-2089,U+20AB,U+20AC,U+2116,U+2122,U+2190-2195,U+2212,U+221A,U+221E,U+2248,U+2260,U+2264,U+2265,U+25A0-25CF';
const font=(p,a,b)=>{fs.mkdirSync(path.join(out,'fonts'),{recursive:true});execFileSync('pyftsubset',[path.join(nm,'@expo-google-fonts',p,a),'--unicodes='+RANGES,'--no-hinting','--layout-features=','--name-IDs=*','--output-file='+path.join(out,'fonts',b)],{stdio:'inherit'})};
fs.rmSync(out,{recursive:true,force:true});
cp('pdfjs-dist/legacy/build/pdf.min.mjs','pdf.min.mjs');cp('pdfjs-dist/legacy/build/pdf.worker.min.mjs','pdf.worker.min.mjs');
cp('pdfjs-dist/cmaps','cmaps');cp('pdfjs-dist/standard_fonts','standard_fonts');cp('pdfjs-dist/LICENSE','LICENSE.pdfjs.txt');
cp('@cantoo/pdf-lib/dist/pdf-lib.min.js','pdf-lib.min.js');cp('@cantoo/pdf-lib/LICENSE.md','LICENSE.pdf-lib.txt');
cp('@pdf-lib/fontkit/dist/fontkit.umd.min.js','fontkit.min.js');
for(const [p,f] of [['arimo','Arimo'],['tinos','Tinos']]){font(p,'400Regular/'+f+'_400Regular.ttf',f+'-Regular.ttf');font(p,'700Bold/'+f+'_700Bold.ttf',f+'-Bold.ttf');cp('@expo-google-fonts/'+p+'/LICENSE_FONT','fonts/LICENSE.'+f+'.txt')}
const v=p=>JSON.parse(fs.readFileSync(path.join(nm,p,'package.json'),'utf8'));
fs.writeFileSync(path.join(out,'VERSIONS.txt'),['pdfjs-dist','@cantoo/pdf-lib','@pdf-lib/fontkit','@expo-google-fonts/arimo','@expo-google-fonts/tinos'].map(p=>{const j=v(p);return p+' '+j.version+' ('+j.license+')'}).join('\n')+'\n');
console.log(fs.readFileSync(path.join(out,'VERSIONS.txt'),'utf8'));
