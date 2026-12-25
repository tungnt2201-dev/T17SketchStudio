# Token embedding table of PaddleOCR-VL-1.6 (iaa2005 ONNX export, embedding.onnx, fp32 412 MB) -> int8 per row
# (one scale per token, symmetric): Gather(table int8) * Gather(scale). SenOCR-Vi's LoRA does not touch it.
#   python scripts/senocr/embed_int8.py .cache/pocvl/onnx/embedding.onnx .cache/senocr-onnx/senocr_embed.w8.onnx
import sys, numpy as np, onnx
from onnx import helper, numpy_helper, TensorProto
src, out = sys.argv[1], sys.argv[2]
m = onnx.load(src); W = numpy_helper.to_array(m.graph.initializer[0]).astype(np.float32)
s = np.abs(W).max(axis=1) / 127.0; s[s == 0] = 1.0
q = np.clip(np.round(W / s[:, None]), -127, 127).astype(np.int8)
nodes = [helper.make_node('Gather', ['table', 'input_ids'], ['rq'], axis=0), helper.make_node('Cast', ['rq'], ['rf'], to=TensorProto.FLOAT),
         helper.make_node('Gather', ['scale', 'input_ids'], ['rs'], axis=0), helper.make_node('Unsqueeze', ['rs', 'ax'], ['rs2']),
         helper.make_node('Mul', ['rf', 'rs2'], ['embeddings'])]
g = helper.make_graph(nodes, 'emb', [helper.make_tensor_value_info('input_ids', TensorProto.INT64, [1, 'seq'])],
                      [helper.make_tensor_value_info('embeddings', TensorProto.FLOAT, [1, 'seq', W.shape[1]])],
                      [numpy_helper.from_array(q, 'table'), numpy_helper.from_array(s.astype(np.float32), 'scale'), numpy_helper.from_array(np.array([-1], np.int64), 'ax')])
mm = helper.make_model(g, opset_imports=[helper.make_opsetid('', 17)]); mm.ir_version = 8
onnx.save(mm, out); print('saved', out, 'max abs err', float(np.abs(q.astype(np.float32) * s[:, None] - W).max()))
