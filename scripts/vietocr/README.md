# VietOCR → ONNX (PoC, OCR upgrade phase B)

Reproduces the handwriting-model files measured in docs/OCR_UPGRADE_ASSESSMENT.md. Build-time only (Python);
the app never runs Python.

1. Weights (Apache-2.0, github.com/pbcquoc/vietocr): https://vocr.vn/data/vietocr/vgg_transformer.pth
   SHA-256 380512193a8b6cbf6fad80deacdc9b6939d10d473d199892fc6408d13775ea59 → .cache/bench/vietocr/
2. venv: torch 2.6, torchvision 0.21, vietocr 0.3.13 (--no-deps) + einops pyyaml requests gdown, onnx, onnxruntime
3. `python export_onnx.py` → enc.onnx / dec.onnx / vocab.json. The attention is re-written with dynamic shapes
   (torch's fused MultiheadAttention bakes the trace length into the graph) and checked against the original
   model (max abs diff ~1e-6).
4. `python const2init.py enc.onnx enc.ci.onnx` then onnxruntime `quantize_dynamic(per_channel=True, QInt8)` on
   the encoder only (decoder stays fp32): 29 + 39 MB, CER +1 point vs fp32 on the real set.
5. `node scripts/ocr-bench-dump-lines.cjs --samples DIR --out LINES --mask --scan handwriting`,
   `python ort_eval.py LINES out.json enc dec`, then `node scripts/ocr-bench.cjs --samples DIR --external voc=out.json`.
