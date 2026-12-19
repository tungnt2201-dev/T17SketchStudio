# Weight-only int8 storage for the VietOCR ONNX graphs: every large float weight used by Conv / MatMul / Gemm
# becomes int8 + per-output-channel scale + DequantizeLinear. Compute stays float32, so it runs on every
# onnxruntime build (onnxruntime-web has no ConvInteger) and accuracy stays close to fp32.
#   python weight_int8.py in.onnx out.onnx
import sys, numpy as np, onnx
from onnx import numpy_helper, helper, TensorProto
src, dst = sys.argv[1:3]
m = onnx.load(src); g = m.graph
inits = {i.name: i for i in g.initializer}
users = {}
for n in g.node:
    for k, x in enumerate(n.input): users.setdefault(x, []).append((n, k))
new_nodes, done = [], 0
for name, t in list(inits.items()):
    if t.data_type != TensorProto.FLOAT: continue
    a = numpy_helper.to_array(t)
    if a.size < 4096 or a.ndim < 2: continue
    us = users.get(name, [])
    if not us or any(n.op_type not in ('Conv', 'MatMul', 'Gemm') or k != 1 for n, k in us): continue
    # output channel axis: Conv weight [O,I,kh,kw] -> 0; MatMul weight [K,N] -> 1 (columns); Gemm(transB=1) [N,K] -> 0
    n0 = us[0][0]
    if n0.op_type == 'Conv': axis = 0
    elif n0.op_type == 'Gemm': axis = 0 if any(at.name == 'transB' and at.i == 1 for at in n0.attribute) else 1
    else: axis = a.ndim - 1
    red = tuple(i for i in range(a.ndim) if i != axis)
    s = np.abs(a).max(axis=red) / 127.0; s[s == 0] = 1.0
    shp = [1] * a.ndim; shp[axis] = -1
    q = np.clip(np.round(a / s.reshape(shp)), -127, 127).astype(np.int8)
    g.initializer.remove(t)
    g.initializer.extend([numpy_helper.from_array(q, name + '_q'), numpy_helper.from_array(s.astype(np.float32), name + '_s'), numpy_helper.from_array(np.zeros(s.shape, np.int8), name + '_z')])
    new_nodes.append(helper.make_node('DequantizeLinear', [name + '_q', name + '_s', name + '_z'], [name], axis=axis, name=name + '_dq'))
    done += 1
nodes = new_nodes + list(g.node); del g.node[:]; g.node.extend(nodes)
if all(o.domain not in ('', 'ai.onnx') or o.version >= 13 for o in m.opset_import): pass
onnx.checker.check_model(m); onnx.save(m, dst); print('quantised', done, 'weights ->', dst)
