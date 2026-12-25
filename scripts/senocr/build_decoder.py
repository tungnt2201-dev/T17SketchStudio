# Builds a decoder graph with SenOCR-Vi weights from the int8 PaddleOCR-VL-1.6 ONNX decoder (iaa2005 export):
# every DynamicQuantizeLinear+MatMulInteger+Cast+Mul becomes a plain MatMul on the SenOCR-Vi weights (fp32).
# The 127 MatMulInteger nodes come in graph order q,k,v,o,gate,up,down for each of the 18 layers, then lm_head;
# each weight is checked against the int8 one it replaces (correlation ~0.99).
#   python build_decoder.py decoder_q8.onnx SenOCR-Vi/model.safetensors decoder_senocr_fp32.onnx
#   python ../vietocr/weight_int8.py decoder_senocr_fp32.onnx senocr_decoder.w8.onnx   (weight-only int8)
import onnx, numpy as np, sys, os
from onnx import numpy_helper, helper
from safetensors.numpy import load_file
SRC, ST, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
m = onnx.load(SRC); g = m.graph
I = {i.name: i for i in g.initializer}
prod = {o: n for n in g.node for o in n.output}; cons = {}
for n in g.node:
    for i in n.input: cons.setdefault(i, []).append(n)
W = load_file(ST)
order = []
for L in range(18):
    order += [f'model.layers.{L}.self_attn.{p}_proj.weight' for p in 'qkv'] + [f'model.layers.{L}.self_attn.o_proj.weight'] + [f'model.layers.{L}.mlp.{p}_proj.weight' for p in ('gate', 'up', 'down')]
order.append('lm_head.weight')
mmi = [n for n in g.node if n.op_type == 'MatMulInteger']; assert len(mmi) == len(order), (len(mmi), len(order))
drop = set(); newn = {}; inits = []; cors = []
for n, key in zip(mmi, order):
    wq = n.input[1]; base = wq[:-len('_quantized')]
    q = numpy_helper.to_array(I[wq]).astype(np.float32); s = float(numpy_helper.to_array(I[base + '_scale'])); z = float(numpy_helper.to_array(I[base + '_zero_point']))
    deq = (q - z) * s
    w = W[key].astype(np.float32).T  # torch Linear [out,in] -> [in,out]
    assert w.shape == deq.shape, (key, w.shape, deq.shape)
    c = float(np.corrcoef(w.ravel()[::97], deq.ravel()[::97])[0, 1]); cors.append(c)
    act = prod[n.input[0]].input[0]
    cast = cons[n.output[0]][0]; mul = cons[cast.output[0]][0]
    drop |= {id(n), id(cast), id(mul)}
    newn[id(mul)] = helper.make_node('MatMul', [act, base + '_w'], [mul.output[0]], name=base + '_mm')
    inits.append(numpy_helper.from_array(w, base + '_w'))
print('weight correlation min %.4f mean %.4f' % (min(cors), np.mean(cors)))
nodes = []
for n in g.node:
    if id(n) in newn: nodes.append(newn[id(n)])
    elif id(n) not in drop: nodes.append(n)
del g.node[:]; g.node.extend(nodes)
used = {i for n in g.node for i in n.input}
keep = [i for i in g.initializer if i.name in used]
# drop now-unused DynamicQuantizeLinear and scale Muls
for _ in range(3):
    used = {i for n in g.node for i in n.input} | {o.name for o in g.output}
    kept = [n for n in g.node if any(o in used for o in n.output)]; del g.node[:]; g.node.extend(kept)
used = {i for n in g.node for i in n.input}
del g.initializer[:]; g.initializer.extend([i for i in keep if i.name in used] + inits)
onnx.save(m, OUT, save_as_external_data=True, all_tensors_to_one_file=True, location=os.path.basename(OUT) + '.data')
print('saved', OUT)
