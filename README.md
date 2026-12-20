# T17SketchStudio model packs

Model files that the app's AI Module Manager downloads when you press **Install**. Nothing here is needed to build the app, and the app works offline once a pack is installed.

| Module | Files | Licence |
|---|---|---|
| `t17.handwriting-vi` 1.0.0 (Handwriting OCR tiếng Việt) | `handwriting-vi/1.0.0/` encoder + decoder ONNX (int8 weights), vocab.json | Apache-2.0 |
| `t17.handwriting-vl` 1.0.0 (SenOCR-Vi, đọc chữ tiếng Việt bằng model thị giác–ngôn ngữ) | `handwriting-vl/1.0.0/` vision (int8), embedding + decoder (weight-only int8), senocr.json; each model split into `.partNN` files of at most 90 MB (GitHub's per-file limit), joined by the app and checked against the whole-file SHA-256 | Apache-2.0 |

`t17.handwriting-vi` is the VietOCR `vgg_transformer` model (https://github.com/pbcquoc/vietocr, Apache-2.0, weights from https://vocr.vn/data/vietocr/vgg_transformer.pth), exported to ONNX and weight-only int8 compressed by T17 with `scripts/vietocr/` in the main branch. The SHA-256 of every file is pinned in `electron/vision/catalog.cjs`; the app refuses a file whose hash differs.

`t17.handwriting-vl` is VietAlphaLabs/SenOCR-Vi (https://huggingface.co/VietAlphaLabs/SenOCR-Vi, Apache-2.0), a Vietnamese fine-tune of PaddlePaddle/PaddleOCR-VL-1.6 (Apache-2.0). The vision tower is the int8 ONNX export of iaa2005/PaddleOCR-VL-1.6-ONNX (Apache-2.0, unchanged by the fine-tune); the decoder and token table carry SenOCR-Vi's weights, stored weight-only int8 per channel by T17 (`scripts/senocr/` in the main branch).
