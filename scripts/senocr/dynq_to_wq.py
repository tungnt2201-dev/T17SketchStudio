# Turns a dynamically quantised ONNX graph (onnxruntime quantize_dynamic: DynamicQuantizeLinear + MatMulInteger /
# ConvInteger + Cast + Mul) into weight-only int8: DequantizeLinear on the stored int8 weight, then a float MatMul /
# Conv. Same file size, float activations (more accurate), and it runs on onnxruntime-web (no ConvInteger there).
#   python dynq_to_wq.py in.onnx out.onnx
import sys, onnx
from onnx import helper, numpy_helper
src, dst = sys.argv[1:3]
m = onnx.load(src); g = m.graph
prod = {o: n for n in g.node for o in n.output}; cons = {}
for n in g.node:
    for i in n.input: cons.setdefault(i, []).append(n)
I = {i.name for i in g.initializer}
drop, repl, extra = set(), {}, []
for n in g.node:
    if n.op_type not in ('MatMulInteger', 'ConvInteger'): continue
    a_q, w_q = n.input[0], n.input[1]; assert w_q in I, w_q
    dql = prod[a_q]; assert dql.op_type == 'DynamicQuantizeLinear'
    act = dql.input[0]; wb = w_q[:-len('_quantized')] if w_q.endswith('_quantized') else w_q
    ws, wz = n.input[3].replace('zero_point', 'scale') if len(n.input) > 3 else None, n.input[3] if len(n.input) > 3 else None
    ws = wb + '_scale'; wz = n.input[3] if len(n.input) > 3 and n.input[3] else None
    cast = cons[n.output[0]]; assert len(cast) == 1 and cast[0].op_type == 'Cast'; cast = cast[0]
    mul = cons[cast.output[0]]; assert len(mul) == 1 and mul[0].op_type == 'Mul'; mul = mul[0]
    wf = wb + '_wf'
    extra.append(helper.make_node('DequantizeLinear', [w_q, ws] + ([wz] if wz else []), [wf], name=wb + '_dq'))
    if n.op_type == 'MatMulInteger':
        new = helper.make_node('MatMul', [act, wf], [mul.output[0]], name=wb + '_mm')
    else:
        new = helper.make_node('Conv', [act, wf], [mul.output[0]], name=wb + '_conv'); new.attribute.extend(n.attribute)
    drop |= {id(n), id(cast)}; repl[id(mul)] = new
nodes = extra + [repl.get(id(n), n) for n in g.node if id(n) not in drop]
del g.node[:]; g.node.extend(nodes)
for _ in range(4):  # unused DynamicQuantizeLinear / scale Muls
    used = {i for n in g.node for i in n.input} | {o.name for o in g.output}
    kept = [n for n in g.node if any(o in used for o in n.output)]; del g.node[:]; g.node.extend(kept)
used = {i for n in g.node for i in n.input}; keep = [i for i in g.initializer if i.name in used]; del g.initializer[:]; g.initializer.extend(keep)
onnx.save(m, dst); print('weight-only:', len(repl), 'ops ->', dst)
