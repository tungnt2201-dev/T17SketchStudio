// Manual UI audit (needs Playwright + Chromium): node scripts/ui-layout-audit.cjs <repo dir>. Uses /tmp/repro/t.jpg as the test photo.
// Stress: every focusable element, in every mode/panel, at several window sizes. Report any page shift.
const {chromium}=require('playwright');
const url='file://'+process.argv[2]+'/index.html';
(async()=>{const b=await chromium.launch();const bad=[];
for(const vp of [{width:1906,height:926},{width:1340,height:860},{width:820,height:560}]){
 const p=await b.newPage({viewport:vp});const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.goto(url);await p.setInputFiles('#files','/tmp/repro/t.jpg');await p.waitForTimeout(1500);
 const state=()=>p.evaluate(()=>({sh:document.documentElement.scrollHeight,ih:innerHeight,st:document.scrollingElement.scrollTop,app:document.getElementById('app').scrollTop,menu:Math.round(document.getElementById('menubar').getBoundingClientRect().top),opt:Math.round(document.getElementById('optbar').getBoundingClientRect().bottom)}));
 const sweep=async(label)=>{
  const n=await p.evaluate(()=>{window.__f=[...document.querySelectorAll('button,input,select,textarea,[tabindex],canvas,svg,label')].filter(e=>e.offsetParent!==null||getComputedStyle(e).position==='fixed');return __f.length});
  for(let i=0;i<n;i++){const r=await p.evaluate(i=>{const e=__f[i];try{e.focus();if(e.tagName==='LABEL')e.click()}catch(_){}return document.scrollingElement.scrollTop+document.getElementById('app').scrollTop||Math.round(document.getElementById('menubar').getBoundingClientRect().top)},i);
   if(r){bad.push([vp.width+'x'+vp.height,label,i,await p.evaluate(i=>{const e=__f[i];return e.tagName+'#'+e.id+'.'+(e.className.baseVal??e.className)},i),r]);await p.evaluate(()=>{document.scrollingElement.scrollTop=0;document.getElementById('app').scrollTop=0})}}
  const s=await state();if(s.sh>s.ih||s.menu!==0)bad.push([vp.width+'x'+vp.height,label,'state',JSON.stringify(s)]);
 };
 await sweep('studio-styles');
 await p.click('[data-tab=adjust]');await sweep('studio-adjust');
 await p.click('[data-tab=semantic]');await p.waitForTimeout(500);await sweep('semantic');
 await p.keyboard.press('F2');await p.waitForTimeout(2500);await sweep('focus');
 for(let i=0;i<60;i++)await p.keyboard.press('Tab');const s=await state();if(s.menu!==0)bad.push([vp.width,'focus-tab60',JSON.stringify(s)]);
 await p.keyboard.press('F1');await p.waitForTimeout(500);
 await p.evaluate(()=>document.querySelector('[data-act="vision:manager"]').click());await p.waitForTimeout(800);await sweep('manager');
 if(errs.length)bad.push([vp.width,'errors',errs.join('|')]);
 await p.close()}
console.log(bad.length?bad.map(x=>x.join(' | ')).join('\n'):'NO SHIFT FOUND');await b.close()})();
