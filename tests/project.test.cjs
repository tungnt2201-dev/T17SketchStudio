// Project files (.t17proj): container format, integrity checks, history save / restore.
const test=require('node:test');const assert=require('node:assert/strict');
const P=require('../project.js'),Hist=require('../history.js');

const png=n=>{const a=new Uint8Array(n);for(let i=0;i<n;i++)a[i]=(i*31+7)&255;return a};

test('pack / unpack keeps the state and the original photos byte for byte',()=>{
 const imgs=[{name:'ảnh 1.jpg',type:'image/jpeg',data:png(5000)},{name:'a/b:c.png',type:'image/png',data:png(1234)}];
 const state={name:'Thử',mode:'focus',active:1,images:imgs.map(x=>({name:x.name,type:x.type,scene:{objects:[1,2]}})),studio:{style:'ink',settings:{ink:{strength:.4}}}};
 const bytes=P.pack(state,imgs),r=P.unpack(bytes);
 assert.equal(r.state.format,P.FORMAT);assert.equal(r.state.mode,'focus');assert.deepEqual(r.state.studio,state.studio);
 assert.equal(r.images.length,2);assert.equal(r.images[0].name,'ảnh 1.jpg');assert.deepEqual([...r.images[1].data],[...imgs[1].data]);
 assert.deepEqual(r.images[0].scene,{objects:[1,2]});
 // a standard ZIP: the end record and the local header signature
 assert.equal(bytes[0],0x50);assert.equal(bytes[1],0x4b);
});

test('a damaged or foreign file is refused with a clear message',()=>{
 const b=P.pack({images:[{name:'x.png'}]},[{name:'x.png',data:png(300)}]);
 const bad=b.slice();bad[b.length-200]^=0xff; // flip a byte inside the photo data
 assert.throws(()=>P.unpack(bad),/hỏng|CRC/);
 assert.throws(()=>P.unpack(new Uint8Array([1,2,3,4,5])),/Không phải/);
 assert.throws(()=>P.unpack(P.zip([{name:'project.json',data:'{"format":"other"}'}])),/Không phải tệp dự án/);
 assert.throws(()=>P.unpack(P.zip([{name:'project.json',data:JSON.stringify({format:P.FORMAT,version:99})}])),/bản mới hơn/);
 assert.throws(()=>P.unpack(P.zip([{name:'project.json',data:JSON.stringify({format:P.FORMAT,version:1,images:[{name:'a',file:'images/missing'}]})}])),/thiếu ảnh/);
});

test('undo history survives save and reopen (undo / redo work after loading)',()=>{
 const st={v:0};const mk=()=>Hist.create({capture:()=>JSON.stringify(st),apply:s=>Object.assign(st,JSON.parse(s))});
 const h=mk();for(let i=1;i<=7;i++){h.commit('bước '+i);st.v=i}h.undo();h.undo();
 const saved=JSON.parse(JSON.stringify(h.serialize()));
 st.v=5;const h2=mk();h2.load(saved);
 assert.equal(h2.list().past.length,5);assert.equal(h2.list().future.length,2);assert.equal(h2.undoLabel,'bước 5');
 h2.undo();assert.equal(st.v,4);h2.redo();h2.redo();h2.redo();assert.equal(st.v,7);
 h2.load(null);assert.equal(h2.canUndo,false);
});

test('baseName strips folders and the extension',()=>{
 assert.equal(P.baseName('C:\\Users\\a\\Documents\\T17 Sketch Studio\\Projects\\Phố cổ.t17proj'),'Phố cổ');
 assert.equal(P.baseName('/home/a/x.T17PROJ'),'x');
});
