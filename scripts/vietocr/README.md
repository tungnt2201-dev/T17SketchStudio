# VietOCR → ONNX (PoC, OCR upgrade phase B)

Reproduces the handwriting-model files measured in docs/OCR_UPGRADE_ASSESSMENT.md. Build-time only (Python);
the app never runs Python.

1. Weights (Apache-2.0, github.com/pbcquoc/vietocr): https://vocr.vn/data/vietocr/vgg_transformer.pth
   SHA-256 380512193a8b6cbf6fad80deacdc9b6939d10d473d199892fc6408d13775ea59 → .cache/bench/vietocr/
2. venv: torch 2.6, torchvision 0.21, vietocr 0.3.13 (--no-deps) + einops pyyaml requests gdown, onnx, onnxruntime
3. `python export_onnx.py` → enc.onnx / dec.onnx / vocab.json. The attention is re-written with dynamic shapes
   (torch's fused MultiheadAttention bakes the trace length into the graph) and checked against the original
   model (max abs diff ~1e-6).
4. `python const2init.py enc.onnx enc.ci.onnx` (same for dec), then `python weight_int8.py enc.ci.onnx vietocr_vgg_transformer_enc.w8.onnx`
   (and dec): weight-only int8 storage (int8 + per-channel scale + DequantizeLinear), compute stays float32.
   onnxruntime-web has no ConvInteger, so dynamic quantisation (`quantize_dynamic`) cannot be used in the app.
   Result: 29.4 + 11.1 MB, CER 49.1% vs 47.5% (fp32) on the real photos. Copy the two files and `vocab.json`
   to `.cache/vietocr-onnx/`; `npm run packs` then builds `t17.handwriting-vi-1.0.0.t17model` and checks the
   SHA-256 pinned in electron/vision/catalog.cjs (a different torch / onnx version gives different bytes:
   update the pins only after re-running the benchmark).
5. `node scripts/ocr-bench-dump-lines.cjs --samples DIR --out LINES --mask --scan handwriting`,
   `python ort_eval.py LINES out.json enc dec`, then `node scripts/ocr-bench.cjs --samples DIR --external voc=out.json`.
