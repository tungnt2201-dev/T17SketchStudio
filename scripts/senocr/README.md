# SenOCR-Vi → app pack (`t17.handwriting-vl`)

Reproduces the three ONNX graphs and `senocr.json` of the optional third OCR engine. Build time only (Python);
the app never runs Python. Licences: SenOCR-Vi (VietAlphaLabs, Apache-2.0) is a Vietnamese LoRA fine-tune of
PaddleOCR-VL-1.6 (PaddlePaddle, Apache-2.0); the ONNX export of the base model is iaa2005/PaddleOCR-VL-1.6-ONNX.

Sources (SHA-256):

| File | From | SHA-256 |
|---|---|---|
| `onnx/vision_encoder_q8.onnx` | huggingface.co/iaa2005/PaddleOCR-VL-1.6-ONNX | d3c3721a…c8c (used as is) |
| `onnx/decoder_q8.onnx` | same | bce4e350…c022 |
| `onnx/embedding.onnx` | same | a3cd4e68…dd91 |
| `model.safetensors` (fp32, merged LoRA) | huggingface.co/VietAlphaLabs/SenOCR-Vi | 7eddf25b…2ff1 |

Steps (`pip install onnx==1.17 safetensors numpy tokenizers==0.21.1`):

1. `python build_decoder.py decoder_q8.onnx model.safetensors decoder_senocr_fp32.onnx`: the 127 dynamic-int8
   MatMuls of the base decoder take the SenOCR-Vi weights (order q,k,v,o,gate,up,down × 18 layers + lm_head;
   each checked against the weight it replaces, correlation ≥ 0.99).
2. `python ../vietocr/weight_int8.py decoder_senocr_fp32.onnx senocr_decoder.w8.onnx`: weight-only int8
   (per output channel). The base int8 decoder loses the Vietnamese tone marks (CER 84.8%), this one keeps them.
3. `python embed_int8.py embedding.onnx senocr_embed.w8.onnx`: int8 per token row (412 → 106 MB).
4. `python make_meta.py tokenizer.json preprocessor_config.json senocr.json`: prompt ids, image token, EOS,
   patch / merge / pixel limits and the id → piece table for decoding (`vision/senocr.js` decodes in JS).
5. Copy the vision encoder as `senocr_vision.q8.onnx` and the three files above into `.cache/senocr-onnx/`.
   `node scripts/build-packs.cjs --modules t17.runtime.onnx-native,t17.handwriting-vl --out .cache/packs-vl`
   checks every byte against `electron/vision/catalog.cjs`.

Hosting: each file is split in 90 MB parts (`split -b 90000000 -d -a 2 F F.part`) on the orphan branch
`model-packs`, folder `handwriting-vl/1.0.0/`, pinned by commit in `GH_T17_VL`; the installer checks the SHA-256
of every part and of the joined file. A new model version goes in a new folder and a new commit pin.

Runtime: onnxruntime-web (WASM) needs ~0.5 s per generated token with this decoder, onnxruntime-node 1.31.1
needs ~20 ms (it fuses DequantizeLinear + MatMul). So the engine runs natively in an Electron utility process
(`electron/vision/native-ocr-host.cjs`) with the runtime pack `t17.runtime.onnx-native` (pinned members of the
npm tarballs, Windows x64 and Linux x64). The EXE does not grow.

Not used: `dynq_to_wq.py` (dynamic → weight-only vision encoder: works, but 3.6 s vs 1.4 s natively) and
`nbits.py` (MatMulNBits: 8 bit fails in onnxruntime-web 1.22, 4 bit loses accuracy).
