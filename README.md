# T17SketchStudio model packs

Model files that the app's AI Module Manager downloads when you press **Install**. Nothing here is needed to build the app, and the app works offline once a pack is installed.

| Module | Files | Licence |
|---|---|---|
| `t17.handwriting-vi` 1.0.0 (Handwriting OCR tiếng Việt) | `handwriting-vi/1.0.0/` encoder + decoder ONNX (int8 weights), vocab.json | Apache-2.0 |

`t17.handwriting-vi` is the VietOCR `vgg_transformer` model (https://github.com/pbcquoc/vietocr, Apache-2.0, weights from https://vocr.vn/data/vietocr/vgg_transformer.pth), exported to ONNX and weight-only int8 compressed by T17 with `scripts/vietocr/` in the main branch. The SHA-256 of every file is pinned in `electron/vision/catalog.cjs`; the app refuses a file whose hash differs.
