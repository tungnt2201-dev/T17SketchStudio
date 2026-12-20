import torch, math, json, os, sys
# usage: python export_onnx.py [weights.pth | fine-tuned best.pt] [out_dir]   (defaults: pretrained, current folder)
W = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../.cache/bench/vietocr/vgg_transformer.pth')
OUT = sys.argv[2] if len(sys.argv) > 2 else '.'
os.makedirs(OUT, exist_ok=True)
import torch.nn.functional as F
from vietocr.tool.config import Cfg
from vietocr.tool.translate import build_model
arch='vgg_transformer'
cfg=Cfg.load_config_from_name(arch); cfg['weights']=W; cfg['device']='cpu'; cfg['cnn']['pretrained']=False
model,vocab=build_model(cfg); sd=torch.load(cfg['weights'],map_location='cpu',weights_only=False); model.load_state_dict(sd['model'] if isinstance(sd,dict) and 'model' in sd else sd); model.eval()
for p_ in model.parameters(): p_.requires_grad_(False)
LT=model.transformer; T=LT.transformer; E=LT.d_model; H=T.encoder.layers[0].self_attn.num_heads; hd=E//H
def mha(q,k,v,m,mask=None):
    W,b=m.in_proj_weight,m.in_proj_bias
    q=F.linear(q,W[:E],b[:E]); k=F.linear(k,W[E:2*E],b[E:2*E]); v=F.linear(v,W[2*E:],b[2*E:])
    q=q.reshape(-1,H,hd).transpose(0,1); k=k.reshape(-1,H,hd).transpose(0,1); v=v.reshape(-1,H,hd).transpose(0,1)
    a=torch.matmul(q,k.transpose(1,2))/math.sqrt(hd)
    if mask is not None: a=a+mask
    o=torch.matmul(torch.softmax(a,-1),v).transpose(0,1).reshape(-1,1,E)
    return m.out_proj(o)
def ff(x,l): return l.linear2(F.relu(l.linear1(x)))
def pos(x): return x+LT.pos_enc.pe[:x.shape[0]]
class Enc(torch.nn.Module):
    def forward(s,img):
        c=model.cnn.model; x=c.last_conv_1x1(c.features(img)); x=x.transpose(2,3).flatten(2).permute(2,0,1)
        x=pos(x*math.sqrt(E))
        for l in T.encoder.layers:
            x=l.norm1(x+mha(x,x,x,l.self_attn)); x=l.norm2(x+ff(x,l))
        if T.encoder.norm is not None: x=T.encoder.norm(x)
        return x
class Dec(torch.nn.Module):
    def forward(s,tgt,mem):
        n=tgt.shape[0]; i=torch.arange(n); mask=torch.where(i[None,:]>i[:,None],torch.tensor(float('-inf')),torch.tensor(0.0))
        x=pos(LT.embed_tgt(tgt)*math.sqrt(E))
        for l in T.decoder.layers:
            x=l.norm1(x+mha(x,x,x,l.self_attn,mask)); x=l.norm2(x+mha(x,mem,mem,l.multihead_attn)); x=l.norm3(x+ff(x,l))
        if T.decoder.norm is not None: x=T.decoder.norm(x)
        return torch.softmax(LT.fc(x[-1,0,:]),-1)[None]
with torch.no_grad():
    img=torch.rand(1,3,32,230); mem=Enc()(img)
    # check against the original
    ref=LT.forward_encoder(model.cnn(img)); print('enc diff',float((ref-mem).abs().max()))
    tgt=torch.LongTensor([[1],[50],[60]]); o,_=LT.forward_decoder(tgt,ref); print('dec diff',float((torch.softmax(o[:,-1],-1)-Dec()(tgt,mem)).abs().max()))
    torch.onnx.export(Enc(),img,os.path.join(OUT,'enc.onnx'),input_names=['img'],output_names=['memory'],dynamic_axes={'img':{3:'w'},'memory':{0:'s'}},opset_version=17,dynamo=False)
    torch.onnx.export(Dec(),(tgt,mem),os.path.join(OUT,'dec.onnx'),input_names=['tgt','memory'],output_names=['prob'],dynamic_axes={'tgt':{0:'t'},'memory':{0:'s'}},opset_version=17,dynamo=False)
json.dump({'chars':cfg['vocab'],'height':cfg['dataset']['image_height'],'min_w':cfg['dataset']['image_min_width'],'max_w':cfg['dataset']['image_max_width']},open(os.path.join(OUT,'vocab.json'),'w'),ensure_ascii=False)
print('ok')
