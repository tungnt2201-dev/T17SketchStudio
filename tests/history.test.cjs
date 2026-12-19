// Multi-step undo / redo (history.js) and the Sketch Focus worker compositor.
const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const Hist=require('../history.js');

function editor(opts){
 const st={v:0,name:'a'};
 const h=Hist.create(Object.assign({capture:()=>JSON.stringify(st),apply:s=>Object.assign(st,JSON.parse(s))},opts));
 return {st,h,set(k,v,label,cfg){h.commit(label||('set '+k),cfg);st[k]=v}};
}

test('many undo steps, then redo them all back',()=>{
 const e=editor();for(let i=1;i<=50;i++)e.set('v',i);
 assert.equal(e.h.list().past.length,50);
 for(let i=49;i>=0;i--){e.h.undo();assert.equal(e.st.v,i)}
 assert.equal(e.h.canUndo,false);assert.equal(e.h.undo(),false);
 for(let i=1;i<=50;i++){e.h.redo();assert.equal(e.st.v,i)}
 assert.equal(e.h.canRedo,false);
});

test('a new change after undo drops the redo branch',()=>{
 const e=editor();e.set('v',1);e.set('v',2);e.set('v',3);e.h.undo();e.h.undo();
 assert.equal(e.st.v,1);assert.equal(e.h.list().future.length,2);
 e.set('name','b');assert.equal(e.h.canRedo,false);e.h.undo();assert.deepEqual(e.st,{v:1,name:'a'});
});

test('labels describe the step that undo / redo would revert',()=>{
 const e=editor();e.set('v',1,'Đổi phong cách');e.set('v',2,'Chỉnh Cường độ');
 assert.equal(e.h.undoLabel,'Chỉnh Cường độ');assert.equal(e.h.undo(),'Chỉnh Cường độ');
 assert.equal(e.h.redoLabel,'Chỉnh Cường độ');assert.equal(e.h.undoLabel,'Đổi phong cách');
});

test('a slider drag (same merge key, quick) is one undo step',()=>{
 const e=editor();e.set('v',1,'x');
 for(let i=2;i<30;i++)e.set('v',i,'Chỉnh Cường độ',{merge:'p:strength'});
 assert.equal(e.h.list().past.length,2);e.h.undo();assert.equal(e.st.v,1);
 e.set('v',5,'Chỉnh Cường độ',{merge:'p:strength'});e.set('v',6,'Chỉnh Chi tiết',{merge:'p:detail'});
 assert.equal(e.h.list().past.length,3);
});

test('go(n) jumps several steps (history list)',()=>{
 const e=editor();for(let i=1;i<=10;i++)e.set('v',i);
 e.h.go(-7);assert.equal(e.st.v,3);e.h.go(4);assert.equal(e.st.v,7);e.h.go(-100);assert.equal(e.st.v,0);
});

test('bounded by step count and by memory, oldest steps go first',()=>{
 const e=editor({limit:20});for(let i=1;i<=100;i++)e.set('v',i);
 assert.equal(e.h.list().past.length,20);e.h.go(-100);assert.equal(e.st.v,80);
 const big=editor({maxBytes:200*1024});for(let i=0;i<200;i++)big.set('name','x'.repeat(4000)+i);
 assert(big.h.bytes<=200*1024,'bytes '+big.h.bytes);assert(big.h.list().past.length<30&&big.h.list().past.length>5);
});

test('apply during undo does not record new steps',()=>{
 let h;const st={v:0};
 h=Hist.create({capture:()=>JSON.stringify(st),apply:s=>{Object.assign(st,JSON.parse(s));h.commit('side effect')}});
 h.commit('a');st.v=1;h.commit('b');st.v=2;h.undo();h.undo();assert.equal(st.v,0);assert.equal(h.list().future.length,2);
});

// The Sketch Focus worker runs the same compositor as the main thread: render through a fake worker scope.
test('focus-worker renders the same picture as the main-thread compositor',()=>{
 const H=require('./helpers.cjs');const {F}=H.load();
 const Mask=require('../focus-mask.js'),FR=require('../focus-render.js'),FL=require('../focus-layers.js');FL.studio=F;
 const root=path.join(__dirname,'..'),out=[];
 const self={postMessage:(m)=>out.push(m)};self.self=self;
 const ctx=vm.createContext(Object.assign(self,{Math,Float32Array,Float64Array,Uint8ClampedArray,Uint8Array,Int32Array,Uint16Array,Uint32Array,Int16Array,Int8Array,Array,Object,JSON,Date,Map,Set,String,Number,Error,console}));
 ctx.importScripts=(...fs_)=>{for(const f of fs_)vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx,{filename:f})};
 vm.runInContext(fs.readFileSync(path.join(root,'focus-worker.js'),'utf8'),ctx,{filename:'focus-worker.js'});
 const img=H.portrait(90,70).img;
 const layers=[FL.createLayer({mask:{shapes:[Mask.rect(.1,.1,.6,.9)],inverted:false},filter:'focus:ink',transition:{type:'feather',amount:.2}}),
  FL.createLayer({mask:{shapes:[Mask.ellipse(.7,.5,.2,.3)],inverted:false},filter:'studio:halftone',transition:{type:'radial',amount:.3}})];
 const doc=JSON.parse(JSON.stringify({layers,background:{filter:'soft'}})),s=FR.settings({texture:.3,splatter:.2});
 ctx.onmessage({data:{type:'render',job:1,key:'k',doc,settings:s}});assert.equal(out.pop().type,'need');
 ctx.onmessage({data:{type:'source',key:'k',width:img.width,height:img.height,buffer:new Uint8ClampedArray(img.data).buffer}});
 ctx.onmessage({data:{type:'render',job:2,key:'k',doc,settings:s}});const m=out.pop();assert.equal(m.type,'done',m.error);
 const ref=FL.createCompositor().render(img,doc,s).image,got=new Uint8ClampedArray(m.buffer);
 let d=0;for(let i=0;i<got.length;i++)d=Math.max(d,Math.abs(got[i]-ref.data[i]));
 assert(d<=1,'max channel difference '+d);assert.equal(m.width,img.width);
});
