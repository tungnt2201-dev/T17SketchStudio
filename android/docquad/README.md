# docquad: page corner model

DocQuadNet-256, the document corner model of [MakeACopy](https://github.com/egdels/makeacopy)
(Copyright 2026 Christian Kierdorf, Apache License 2.0, file
`app/src/main/assets/docquad/docquadnet256_trained_opset17.ncnn.*` at commit a7e59f7). The weights here
were converted to fp16 storage with `ncnnoptimize ... 1` (same corners on our test photos); that is the only change.
Licence texts: `src/main/assets/docquad/LICENSE-DocQuadNet.txt`, `NOTICE-MakeACopy.txt`, `LICENSE-ncnn.txt`.

Runs with [ncnn](https://github.com/Tencent/ncnn) 20261020 (BSD-3-Clause), built from the release source
(downloaded and checked by SHA-256 in `build.gradle.kts`), CPU only, with only the layers the model uses.

Input: the photo fitted into a black 256x256 square, RGB 0..1. Output: 4 corner heatmaps + a page mask,
64x64 logits (decoded in `core-imaging` DocQuad.kt, so JVM tests can check it). PageDetector uses the result
to choose the page; its own edge search then places the corners on the real edges.

## Weights are downloaded, not bundled (since app 1.7.2)

To keep the APK small enough for phones that refuse downloads over ~30 MB, `docquadnet256.bin` (6.7 MB,
fp16) is no longer in the APK. It lives in `docquad/model/` and the app fetches it once from
`raw.githubusercontent.com` at the pinned commit ec54b8c (where it sat in `src/main/assets/docquad/`),
checks its SHA-256 (`DocQuadNet.WEIGHTS_SHA256`) and keeps it in `filesDir/docquad/`. The graph
(`docquadnet256.param`, 11 KB) and the licence files stay in the APK. Without the weights (no network yet)
the classic detector works alone. An int8 version (3.4 MB) was tried and rejected: it lost accuracy on real
user photos (IoU .983 -> .918).
