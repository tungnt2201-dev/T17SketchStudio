// Doc Compose (F5) end to end in the real Electron app: two "photos" of paper documents, cut text lines,
// a stamp (lasso) and a signature from them onto one page, blend modes, colour edits, white removal,
// undo / redo, mouse move, export pixels, project save + reopen.
//   xvfb-run -a node scripts/compose-smoke.cjs [screenshotDir]
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');const {_electron}=require('playwright');
const ROOT=path.join(__dirname,'..'),shots=process.argv[2]||null;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'t17-compose-')),file=path.join(tmp,'ghep.t17proj');
let pass=0,fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);c?pass++:fail++};
const launch=()=>_electron.launch({executablePath:require('electron'),args:[ROOT,'--no-sandbox'],env:Object.assign({},process.env,{T17_EXE_DIR:tmp})});
const shot=async(p,name)=>{if(!shots)return;fs.mkdirSync(shots,{recursive:true});await p.screenshot({path:path.join(shots,name)})};
// synthetic photos of paper documents: off-white paper with uneven light, dark text, red round stamp / blue signature
async function makePhotos(p){
 const list=await p.evaluate(()=>{const mk=(kind)=>{const c=document.createElement('canvas');c.width=1600;c.height=1200;const x=c.getContext('2d');
   const g=x.createLinearGradient(0,0,1600,1200);g.addColorStop(0,'#f1ede4');g.addColorStop(1,'#d9d3c6');x.fillStyle=g;x.fillRect(0,0,1600,1200);
   const d=x.getImageData(0,0,1600,1200);for(let i=0;i<d.data.length;i+=4){const n=(Math.random()-.5)*10;d.data[i]+=n;d.data[i+1]+=n;d.data[i+2]+=n}x.putImageData(d,0,0);
   x.fillStyle='#1b1b1f';x.font='bold 64px serif';
   if(kind===1){x.fillText('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM',140,160);x.font='48px serif';x.fillText('Độc lập - Tự do - Hạnh phúc',460,240);x.font='40px serif';
    x.fillText('Hà Nội, ngày 20 tháng 12 năm 2026',700,420);
    x.strokeStyle='#c8102e';x.lineWidth=10;x.beginPath();x.arc(1180,860,170,0,Math.PI*2);x.stroke();x.lineWidth=4;x.beginPath();x.arc(1180,860,128,0,Math.PI*2);x.stroke();
    x.fillStyle='#c8102e';x.font='bold 46px sans-serif';x.textAlign='center';x.fillText('T17 STUDIO',1180,876);x.font='30px sans-serif';x.fillText('★ ĐÃ DUYỆT ★',1180,930)}
   else{x.font='44px serif';x.fillText('Người đề nghị',220,300);x.fillText('Giám đốc',1020,300);x.strokeStyle='#1d3a9c';x.lineWidth=6;x.beginPath();x.moveTo(1000,520);
    for(let t=0;t<=1;t+=.02)x.lineTo(1000+t*360,520-Math.sin(t*14)*60*(1-t)-t*40);x.stroke();x.fillStyle='#1b1b1f';x.font='bold 44px serif';x.fillText('Nguyễn Văn A',1030,660)}
   return c.toDataURL('image/png')};return [mk(1),mk(2)]});
 return list.map((u,i)=>{const f=path.join(tmp,['cong-van.png','chu-ky.png'][i]);fs.writeFileSync(f,Buffer.from(u.split(',')[1],'base64'));return f});
}
(async()=>{
 let app=await launch(),p=await app.firstWindow();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
 await p.setViewportSize&&0;await p.waitForTimeout(1500);
 const files=await makePhotos(p);await p.setInputFiles('#files',files);await p.waitForTimeout(2000);
 await p.keyboard.press('F5');await p.waitForTimeout(800);
 ok(await p.evaluate(()=>document.body.classList.contains('compose')&&!document.getElementById('composeStage').hidden&&T17App.state.app==='compose'),'F5 opens Ghép văn bản');
 ok(await p.evaluate(()=>!!document.querySelector('[data-app=compose].active')),'mode button is highlighted');
 const C=()=>p.evaluate(()=>T17App.compose.state());
 // image 1 is active: G = cut from the photo
 await p.keyboard.press('g');await p.waitForTimeout(900);
 ok((await C()).view==='source','G shows the source photo');
 await shot(p,'compose-0-source.png');
 // drag a rectangle with the mouse around the heading (photo px 120..1480 x 90..260)
 const box=await p.evaluate(()=>{const r=document.getElementById('composeStage').getBoundingClientRect(),a=T17App.compose.toScreen(120,90),b=T17App.compose.toScreen(1480,262);return {x0:r.left+a[0],y0:r.top+a[1],x1:r.left+b[0],y1:r.top+b[1]}});
 await p.mouse.move(box.x0,box.y0);await p.mouse.down();await p.mouse.move((box.x0+box.x1)/2,(box.y0+box.y1)/2,{steps:4});await p.mouse.move(box.x1,box.y1,{steps:4});await p.mouse.up();await p.waitForTimeout(300);
 const sel=(await C()).sel;ok(sel&&sel.rect&&Math.abs(sel.rect.x-120)<6&&Math.abs(sel.rect.w-1360)<10,'mouse drag selects a rectangle '+JSON.stringify(sel&&sel.rect&&Object.fromEntries(Object.entries(sel.rect).map(([k,v])=>[k,Math.round(v)]))));
 ok(await p.evaluate(()=>!document.querySelector('.cp-bar').hidden),'"Thêm vào trang" bar is shown');
 await shot(p,'compose-1-select.png');
 await p.keyboard.press('Enter');await p.waitForTimeout(500);
 let s=await C();ok(s.doc.layers.length===1&&s.doc.layers[0].key.on,'Enter adds the cut as a layer with background removal on ('+(s.doc.layers[0]&&s.doc.layers[0].key.color)+')');
 ok(s.doc.layers[0].blend==='multiply','new cut uses Multiply by default');
 // date line + stamp with lasso
 await p.evaluate(()=>{T17App.compose.setSelection({rect:{x:680,y:370,w:760,h:70}});T17App.compose.addSelection()});await p.waitForTimeout(300);
 await p.keyboard.press('l');
 const poly=[];for(let a=0;a<Math.PI*2;a+=Math.PI/24)poly.push([1180+190*Math.cos(a),860+190*Math.sin(a)]);
 await p.evaluate(pl=>{T17App.compose.setSelection({poly:pl})},poly);await p.keyboard.press('Enter');await p.waitForTimeout(400);
 s=await C();ok(s.doc.layers.length===3&&/Lasso/.test(s.doc.layers[2].name),'lasso cut of the stamp is layer 3');
 // second photo: the signature block
 await p.keyboard.press('ArrowRight');await p.waitForTimeout(900);
 ok(await p.evaluate(()=>T17App.state.active===1),'→ in the source view goes to the next photo');
 await p.evaluate(()=>{T17App.compose.setSelection({rect:{x:960,y:240,w:440,h:460}});T17App.compose.addSelection()});await p.waitForTimeout(400);
 s=await C();ok(s.doc.layers.length===4&&s.sources.length===4,'four layers from two photos');
 // the same photo cleaned by Smart Scan as the source (flattened light, whiter paper)
 await p.click('#composePanel [data-cp=srcMode][data-v=scan]');await p.waitForFunction(()=>!document.getElementById('busy').classList.contains('on'),null,{timeout:60000});await p.waitForTimeout(1500);
 await shot(p,'compose-0b-scan-source.png');
 const nScan=await p.evaluate(()=>{T17App.compose.setSelection({rect:{x:100,y:100,w:400,h:300}});return T17App.compose.addSelection().then(()=>T17App.compose.state().doc.layers.length)});
 ok(nScan===5,'cut from the Smart Scan-cleaned photo works');
 await p.evaluate(()=>T17App.compose.layerOp('delete'));await p.click('#composePanel [data-cp=srcMode][data-v=original]');await p.waitForTimeout(800);
 await p.keyboard.press('g');await p.waitForTimeout(600);ok((await C()).view==='page','G goes back to the page');
 // move the signature down with the mouse
 const L4=s.doc.layers[3];const c4=await p.evaluate(L=>{const r=document.getElementById('composeStage').getBoundingClientRect(),a=T17App.compose.toScreen(L.x,L.y);return [r.left+a[0],r.top+a[1]]},L4);
 await p.mouse.move(c4[0],c4[1]);await p.mouse.down();await p.mouse.move(c4[0],c4[1]+60,{steps:5});await p.mouse.up();await p.waitForTimeout(300);
 s=await C();ok(s.doc.sel===L4.id&&s.doc.layers[3].y>L4.y+50,'drag moves the selected layer ('+Math.round(L4.y)+' → '+Math.round(s.doc.layers[3].y)+')');
 await p.keyboard.press('Control+z');await p.waitForTimeout(300);s=await C();ok(Math.abs(s.doc.layers[3].y-L4.y)<1,'Ctrl+Z undoes the move');
 await p.keyboard.press('Control+y');await p.waitForTimeout(300);s=await C();ok(s.doc.layers[3].y>L4.y+50,'Ctrl+Y redoes it');
 // panel: blend mode + hue + re-ink of the stamp
 await p.evaluate(id=>T17App.compose.selectLayer(id),s.doc.layers[2].id);await p.waitForTimeout(200);
 await p.selectOption('#composePanel select[data-cp=blend]','overlay');await p.waitForTimeout(200);
 await p.evaluate(()=>{const i=document.querySelector('#composePanel input[data-g=A][data-k=hue]');i.value=-40;i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}))});await p.waitForTimeout(300);
 s=await C();ok(s.doc.layers[2].blend==='overlay'&&s.doc.layers[2].adj.hue===-40,'blend Overlay + Hue −40 set from the panel');
 await p.selectOption('#composePanel select[data-cp=blend]','multiply');
 await p.evaluate(id=>T17App.compose.selectLayer(id),s.doc.layers[3].id);await p.click('#composePanel [data-cp=ink][data-v="#1f3fbf"]');await p.waitForTimeout(300);
 s=await C();ok(s.doc.layers[3].adj.tint&&s.doc.layers[3].adj.tintColor==='#1f3fbf','signature re-inked blue');
 for(const k of ['r','sat','contrast'])await p.evaluate(k=>{const i=document.querySelector('#composePanel input[data-g=A][data-k='+k+']');i.value=10;i.dispatchEvent(new Event('input',{bubbles:true}))},k);
 s=await C();ok(s.doc.layers[3].adj.r===10&&s.doc.layers[3].adj.sat===10,'RGB / saturation sliders work');
 // the paper of the cut is gone: the page stays white between the letters of the heading
 const px=await p.evaluate(()=>{const c=T17App.compose.renderFull(),x=c.getContext('2d'),st=T17App.compose.state(),L=st.doc.layers[0];
  // every pixel of the heading layer's box: count non-white ones (= ink) and light-gray ones (= leftover paper)
  const w=Math.round(1360*L.scale),h=Math.round(172*L.scale),d=x.getImageData(Math.round(L.x-w/2),Math.round(L.y-h/2),w,h).data;let ink=0,paper=0,n=d.length/4;
  for(let i=0;i<d.length;i+=4){const v=(d[i]+d[i+1]+d[i+2])/3;if(v<120)ink++;else if(v<235)paper++}return {w:c.width,h:c.height,ink:ink/n,paper:paper/n}});
 ok(px.w===2480&&px.h===3508,'export size A4 300 dpi');
 ok(px.ink>.02&&px.paper<.06,'cut text kept ('+(px.ink*100).toFixed(1)+'% ink) and its gray paper removed ('+(px.paper*100).toFixed(1)+'% leftover)');
 // turning the removal off shows the gray paper again (proves the key does the work)
 const off=await p.evaluate(()=>{const st=T17App.compose.state(),id=st.doc.layers[0].id;T17App.compose.selectLayer(id);T17App.compose.update(d=>{d.layers[0].key.on=false;d.layers[0].blend='normal'},'test');const c=T17App.compose.renderFull(),x=c.getContext('2d'),L=T17App.compose.state().doc.layers[0];
  const v=x.getImageData(Math.round(L.x-600*L.scale),Math.round(L.y+60*L.scale),1,1).data;T17App.compose.undo();return [v[0],v[1],v[2]]});
 ok(off[0]<245,'without removal the photo paper shows ('+off+')');
 // context menu on a layer, layer list, keys
 ok(await p.evaluate(()=>document.querySelectorAll('#composePanel .cp-layer[data-layer]').length===4),'layer list shows 4 layers');
 await p.keyboard.press('Control+j');await p.waitForTimeout(200);s=await C();ok(s.doc.layers.length===5,'Ctrl+J duplicates');
 await p.keyboard.press('Delete');await p.waitForTimeout(200);s=await C();ok(s.doc.layers.length===4,'Delete removes');
 // background: photo 1 as page background, overlay a piece on it
 await p.evaluate(()=>{T17App.activate(0)});await p.waitForTimeout(400);
 await p.click('#composePanel [data-cp=bg][data-v=paper]').catch(()=>{});
 await p.evaluate(()=>T17App.compose.setBackgroundFrom(T17App.state.images[0]));await p.waitForTimeout(600);
 s=await C();ok(s.doc.bg.kind==='image'&&s.sources.some(x=>x.id===s.doc.bg.src),'photo set as page background');
 await p.evaluate(()=>T17App.compose.update(d=>{d.bg={kind:'paper',color:'#ffffff',src:null,fit:'cover'}},'Giấy trắng'));
 await p.evaluate(()=>T17App.compose.selectLayer(null));await p.waitForTimeout(300);
 await shot(p,'compose-2-page.png');
 await p.evaluate(id=>T17App.compose.selectLayer(id),s.doc.layers[2].id);await p.waitForTimeout(300);
 await shot(p,'compose-3-layer-panel.png');
 await p.evaluate(()=>{const e=document.querySelector('#composePanel [data-sec=key]');if(e)e.scrollIntoView()});await p.waitForTimeout(200);await shot(p,'compose-3b-colour.png');await p.evaluate(()=>{document.getElementById('composePanel').scrollTop=0});
 // right-click menu on the page
 const cpos=await p.evaluate(L=>{const r=document.getElementById('composeStage').getBoundingClientRect(),a=T17App.compose.toScreen(L.x,L.y);return [r.left+a[0],r.top+a[1]]},s.doc.layers[2]);
 await p.mouse.click(cpos[0],cpos[1],{button:'right'});await p.waitForTimeout(300);
 ok(await p.evaluate(()=>{const m=document.querySelector('.t17-menu');return !!m&&/Overlay/.test(m.textContent)&&/Nhân đôi/.test(m.textContent)}),'right-click menu has blend modes and layer actions');
 await shot(p,'compose-4-context.png');await p.keyboard.press('Escape');
 // project: save, reopen, check
 const before=JSON.stringify((await C()).doc);
 await p.evaluate(f=>{T17App.project.state.path=f;T17App.project.state.name='ghep'},file);
 await p.keyboard.press('Control+s');await p.waitForFunction(()=>!T17App.project.state.dirty&&!T17App.project.state.saving,null,{timeout:30000});
 ok(fs.existsSync(file),'Ctrl+S saves the project ('+(fs.existsSync(file)?(fs.statSync(file).size/1024|0)+' KB':'missing')+')');
 await p.evaluate(()=>T17ProjectHost.setDirty(false));await app.close();
 app=await launch();p=await app.firstWindow();p.on('pageerror',e=>errs.push(e.message));await p.waitForTimeout(1500);
 await p.evaluate(f=>T17App.project.open(f),file);await p.waitForTimeout(3000);
 const after=await p.evaluate(()=>({app:T17App.state.app,st:T17App.compose.state(),undo:T17App.compose.history.canUndo}));
 ok(after.app==='compose','reopened in Ghép văn bản');
 ok(JSON.stringify(after.st.doc)===before,'all layers, blend modes and colour settings restored');
 ok(after.st.sources.length>=4&&after.undo,'pieces and undo history restored ('+after.st.sources.length+' pieces)');
 const px2=await p.evaluate(()=>{const c=T17App.compose.renderFull(),x=c.getContext('2d'),d=x.getImageData(0,0,c.width,c.height).data;let ink=0;for(let i=0;i<d.length;i+=16)if(d[i]<120)ink++;return ink});
 ok(px2>1000,'reopened page renders the pieces');
 await shot(p,'compose-5-reopened.png');
 await p.evaluate(()=>T17ProjectHost.setDirty(false));
 ok(errs.length===0,'no page errors'+(errs.length?': '+errs.slice(0,3).join(' | '):''));
 await app.close();
 console.log('\n'+pass+' passed, '+fail+' failed');process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
