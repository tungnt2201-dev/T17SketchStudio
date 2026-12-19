import sys, json, os, time, math, numpy as np, onnxruntime as ort
from PIL import Image
lines_dir,out,enc,dec=sys.argv[1:5]
V=json.load(open('/home/user/poc/vocab.json')); chars=V['chars']
so=ort.SessionOptions(); so.intra_op_num_threads=4
E=ort.InferenceSession(enc,so); D=ort.InferenceSession(dec,so)
def prep(im):
    im=im.convert('RGB'); w,h=im.size; nw=int(32*w/h); nw=math.ceil(nw/10)*10; nw=max(nw,V['min_w']); nw=min(nw,V['max_w'])
    a=np.asarray(im.resize((nw,32),Image.LANCZOS)).transpose(2,0,1)/255.; return a[None].astype(np.float32)
def run(im):
    mem=E.run(None,{'img':prep(im)})[0]; seq=[1]; probs=[]
    for _ in range(128):
        p=D.run(None,{'tgt':np.array(seq,dtype=np.int64)[:,None],'memory':mem})[0][0]; k=int(p.argmax()); probs.append(float(p[k]))
        if k==2: break
        seq.append(k)
    return ''.join(chars[i-4] for i in seq[1:] if i>=4), (float(np.mean(probs)) if probs else 0)
idx=json.load(open(os.path.join(lines_dir,'index.json'))); res={}; conf={}; t0=time.time(); n=0
for page,files in idx.items():
    res[page]=[]; conf[page]=[]
    for f in files:
        t,c=run(Image.open(os.path.join(lines_dir,f))); res[page].append(t); conf[page].append(c); n+=1
json.dump({'lines':res,'conf':conf,'sec':time.time()-t0,'n':n},open(out,'w'),ensure_ascii=False,indent=1)
print(n,'lines',round(time.time()-t0,1),'s')
