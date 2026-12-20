# MatMul weights -> com.microsoft MatMulNBits (int8 or int4 blocks, fused dequant + matmul). Much faster than
# DequantizeLinear + MatMul in onnxruntime-web, where the dequantised weights are rebuilt on every decode step.
#   python nbits.py in.onnx out.onnx [bits=8] [block=32]
import sys, onnx
from onnxruntime.quantization import matmul_nbits_quantizer as q
src, dst = sys.argv[1:3]; bits = int(sys.argv[3]) if len(sys.argv) > 3 else 8; block = int(sys.argv[4]) if len(sys.argv) > 4 else 32
m = onnx.load(src)
Q = q.MatMulNBitsQuantizer(m, bits=bits, block_size=block, is_symmetric=True, accuracy_level=4 if bits == 4 else None)
Q.process(); Q.model.save_model_to_file(dst, use_external_data_format=False); print('saved', dst)
