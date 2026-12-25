// T17 Semantic Vision — trusted module catalog, shipped inside the app.
// Every file is pinned by SHA-256. A pack whose files match these hashes is "verified";
// code-bearing files (.js/.wasm) are accepted ONLY when pinned here (packs can never bring new code).
// Sources are the publishers' own HTTPS distribution points; nothing is fetched unless the user
// presses Install/Update.
'use strict';
const MP = 'https://storage.googleapis.com/mediapipe-models/';
const GH_FAST = 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/';
const NPM = 'https://registry.npmjs.org/';
const TV_TGZ = NPM + '@mediapipe/tasks-vision/-/tasks-vision-1.5.0.tgz';
const TJ_TGZ = NPM + 'tesseract.js/-/tesseract.js-7.0.0.tgz';
const TC_TGZ = NPM + 'tesseract.js-core/-/tesseract.js-core-7.0.0.tgz';
const ORT_TGZ = NPM + 'onnxruntime-web/-/onnxruntime-web-1.22.0.tgz';
// Model packs built by T17 (not available elsewhere in a runnable form) live on the repo's model-packs branch,
// pinned to a commit so the bytes can never change under the SHA-256 pins below.
const GH_T17_PACKS = 'https://raw.githubusercontent.com/tungnt2201-dev/T17SketchStudio/f68e077972c80edfd697a0d0dd9aba58b062354e/';
const GH_T17_VL = 'https://raw.githubusercontent.com/tungnt2201-dev/T17SketchStudio/ac824c6abb534254d7216abc1f209e5b666161f7/handwriting-vl/1.0.0/';
const ORTN_TGZ = NPM + 'onnxruntime-node/-/onnxruntime-node-1.31.1.tgz';
const ORTC_TGZ = NPM + 'onnxruntime-common/-/onnxruntime-common-1.31.1.tgz';
const GH_LANGDATA = 'https://raw.githubusercontent.com/tesseract-ocr/langdata_lstm/main/';
const APACHE = { license: 'Apache-2.0', licenseFile: 'Apache-2.0.txt' };
const MIT_ORT = { license: 'MIT', licenseFile: 'MIT-onnxruntime.txt' };

const MODULES = [
  /* ---------- runtimes (shared, code pinned by hash) ---------- */
  {
    id: 't17.runtime.mediapipe', name: 'MediaPipe Tasks Vision runtime', kind: 'runtime', tier: 'core', status: 'available',
    version: '1.5.0', type: 'runtime', runtime: 'mediapipe', developer: 'Google (MediaPipe)', ...APACHE,
    description: 'Thư viện suy luận WebAssembly (CPU, XNNPACK) dùng chung cho Face, Hand, Pose và Object Vision.',
    dependencies: [],
    files: [
      { path: 'vision_bundle.cjs', sha256: 'cbd6f47e45f2df99f3994f61d41c13b7a0267a3c29beacbbf8a6c6dd0fb82419', size: 168329, source: { url: TV_TGZ, member: 'package/vision_bundle.cjs' } },
      { path: 'vision_wasm_internal.js', sha256: '67b4ad679449712b3711f2979a580f893980e05e6ccec74c89149094387ed8b4', size: 345233, source: { url: TV_TGZ, member: 'package/wasm/vision_wasm_internal.js' } },
      { path: 'vision_wasm_internal.wasm', sha256: '19a52123f13011bc106556d5c40f5deda922e01220ebb9acca9b2c7292bd0122', size: 13793926, source: { url: TV_TGZ, member: 'package/wasm/vision_wasm_internal.wasm' } },
      { path: 'LICENSE', sha256: '8707eef0533987efc5b155d64761eeb6e20793f50b9bd1a68dad1cf4719d0ed8', size: 12331, source: { url: TV_TGZ, member: 'package/LICENSE' } },
      { path: 'NOTICE', sha256: '44210917e6f97ec62d50fdf5910325779fa61b3007cbeaf688476ebeffd043db', size: 1385978, source: { url: TV_TGZ, member: 'package/NOTICE' } }
    ],
    downloadBytes: 19119284
  },
  {
    id: 't17.runtime.tesseract', name: 'Tesseract OCR runtime', kind: 'runtime', tier: 'core', status: 'available',
    version: '7.0.0', type: 'runtime', runtime: 'tesseract', developer: 'Tesseract OCR / tesseract.js contributors', ...APACHE,
    description: 'Bộ máy OCR Tesseract 5 (LSTM) biên dịch sang WebAssembly SIMD, chạy trong Web Worker.',
    dependencies: [],
    files: [
      { path: 'tesseract.min.js', sha256: '000c27d9cd0def655f77b36c72a389c0ab13793aa31cb4d7aab56d09c0afbc7e', size: 62961, source: { url: TJ_TGZ, member: 'package/dist/tesseract.min.js' } },
      { path: 'worker.min.js', sha256: '576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d', size: 111307, source: { url: TJ_TGZ, member: 'package/dist/worker.min.js' } },
      { path: 'tesseract-core-simd-lstm.wasm.js', sha256: 'c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38', size: 3899472, source: { url: TC_TGZ, member: 'package/tesseract-core-simd-lstm.wasm.js' } },
      { path: 'LICENSE', sha256: 'b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1', size: 11357, source: { url: TJ_TGZ, member: 'package/LICENSE.md' } },
      { path: 'LICENSE-core', sha256: 'c6596eb7be8581c18be736c846fb9173b69eccf6ef94c5135893ec56bd92ba08', size: 11358, source: { url: TC_TGZ, member: 'package/LICENSE' } }
    ],
    downloadBytes: 616435 + 16935308
  },
  /* ---------- language data (shared by OCR modes) ---------- */
  {
    id: 't17.ocr-lang.vie', name: 'Dữ liệu OCR tiếng Việt', kind: 'data', tier: 'core', status: 'available',
    version: '4.1.0', type: 'ocr-language', runtime: 'tesseract', developer: 'Tesseract OCR (tessdata_fast)', ...APACHE,
    description: 'Mô hình LSTM tiếng Việt có dấu (tessdata_fast).', dependencies: [], config: { language: 'vie' },
    files: [{ path: 'vie.traineddata', sha256: '79df64caf7bcfb2a27df5042ecb6121e196eada34da774956995747636d5bfa1', size: 531275, source: { url: GH_FAST + 'vie.traineddata' } }],
    downloadBytes: 531275
  },
  {
    id: 't17.ocr-lang.eng', name: 'Dữ liệu OCR tiếng Anh / chữ số', kind: 'data', tier: 'core', status: 'available',
    version: '4.1.0', type: 'ocr-language', runtime: 'tesseract', developer: 'Tesseract OCR (tessdata_fast)', ...APACHE,
    description: 'Mô hình LSTM tiếng Anh, chữ Latin và chữ số (tessdata_fast).', dependencies: [], config: { language: 'eng' },
    files: [{ path: 'eng.traineddata', sha256: '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2', size: 4113088, source: { url: GH_FAST + 'eng.traineddata' } }],
    downloadBytes: 4113088
  },
  /* ---------- Core AI ---------- */
  {
    id: 't17.face-vision', name: 'Human Face Vision', kind: 'model', tier: 'core', status: 'available',
    version: '1.0.0', type: 'face-landmarks', runtime: 'mediapipe', developer: 'Google (MediaPipe) · tích hợp T17', ...APACHE,
    description: 'Phát hiện nhiều khuôn mặt (BlazeFace full-range) và 478 landmark mắt, mũi, miệng, viền mặt (Face Landmarker). Không nhận dạng danh tính.',
    dependencies: ['t17.runtime.mediapipe'], task: 'face',
    files: [
      { path: 'blaze_face_full_range.tflite', sha256: '3698b18f063835bc609069ef052228fbe86d9c9a6dc8dcb7c7c2d69aed2b181b', size: 1083786, source: { url: MP + 'face_detector/blaze_face_full_range/float16/1/blaze_face_full_range.tflite' }, role: 'detector' },
      { path: 'face_landmarker.task', sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff', size: 3758596, source: { url: MP + 'face_landmarker/face_landmarker/float16/1/face_landmarker.task' }, role: 'landmarker' }
    ],
    downloadBytes: 1083786 + 3758596
  },
  {
    id: 't17.text-vision', name: 'Text & Number Vision (OCR)', kind: 'model', tier: 'core', status: 'available',
    version: '1.0.0', type: 'ocr', runtime: 'tesseract', developer: 'Tesseract OCR · tích hợp T17', ...APACHE,
    description: 'Đọc chữ tiếng Việt, tiếng Anh và chữ số; tách vùng text / number / alphanumeric; tạo mask vùng chữ.',
    dependencies: ['t17.runtime.tesseract', 't17.ocr-lang.vie', 't17.ocr-lang.eng'], task: 'ocr',
    files: [], config: { languages: ['vie', 'eng'] }, downloadBytes: 0
  },
  /* ---------- Optional AI (installed only on request) ---------- */
  {
    id: 't17.object-vision', name: 'Object Vision', kind: 'model', tier: 'optional', status: 'available',
    version: '1.0.0', type: 'object-detection', runtime: 'mediapipe', developer: 'Google (MediaPipe EfficientDet-Lite0)', ...APACHE,
    description: '80 lớp COCO: người, ô tô, xe máy, máy bay, bóng, ly, chai… và chó, mèo, chim, ngựa (chỉ khung bao, không phải mask).',
    dependencies: ['t17.runtime.mediapipe'], task: 'object',
    files: [{ path: 'efficientdet_lite0.tflite', sha256: '4b59100025bea1235a84c1038879a6cccc9f6c49f5e41144e91e74d99e780993', size: 7254339, source: { url: MP + 'object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite' } }],
    downloadBytes: 7254339
  },
  {
    id: 't17.hand-vision', name: 'Hand Vision', kind: 'model', tier: 'optional', status: 'available',
    version: '1.0.0', type: 'hand-landmarks', runtime: 'mediapipe', developer: 'Google (MediaPipe Hand Landmarker)', ...APACHE,
    description: '21 khớp mỗi bàn tay (cổ tay, đốt và đầu ngón), tối đa 4 bàn tay.',
    dependencies: ['t17.runtime.mediapipe'], task: 'hand',
    files: [{ path: 'hand_landmarker.task', sha256: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1', size: 7819105, source: { url: MP + 'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task' } }],
    downloadBytes: 7819105
  },
  {
    id: 't17.pose-vision', name: 'Human Pose', kind: 'model', tier: 'optional', status: 'available',
    version: '1.0.0', type: 'pose-landmarks', runtime: 'mediapipe', developer: 'Google (MediaPipe Pose Landmarker Lite)', ...APACHE,
    description: '33 khớp cơ thể (vai, khuỷu, hông, gối, cổ chân…), tối đa 4 người.',
    dependencies: ['t17.runtime.mediapipe'], task: 'pose',
    files: [{ path: 'pose_landmarker_lite.task', sha256: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a', size: 5777746, source: { url: MP + 'pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task' } }],
    downloadBytes: 5777746
  },
  /* ---------- OCR upgrade (v0.10): handwriting engine + Vietnamese word list ---------- */
  {
    id: 't17.runtime.onnx', name: 'ONNX Runtime Web', kind: 'runtime', tier: 'optional', status: 'available',
    version: '1.22.0', type: 'runtime', runtime: 'onnx', developer: 'Microsoft (onnxruntime-web)', ...MIT_ORT,
    description: 'Bộ chạy model ONNX bằng WebAssembly SIMD (CPU), dùng cho OCR chữ viết tay tiếng Việt.',
    dependencies: [],
    files: [
      { path: 'ort.wasm.min.js', sha256: '65e09376df69107e881b5c34d2d37aed333a366b6d941073ec518168e269b87d', size: 48327, source: { url: ORT_TGZ, member: 'package/dist/ort.wasm.min.js' } },
      { path: 'ort-wasm-simd-threaded.mjs', sha256: '30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8', size: 20856, source: { url: ORT_TGZ, member: 'package/dist/ort-wasm-simd-threaded.mjs' } },
      { path: 'ort-wasm-simd-threaded.wasm', sha256: '71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4', size: 11210254, source: { url: ORT_TGZ, member: 'package/dist/ort-wasm-simd-threaded.wasm' } }
    ],
    downloadBytes: 20387966
  },
  {
    id: 't17.handwriting-vi', name: 'Handwriting OCR tiếng Việt (VietOCR)', kind: 'model', tier: 'optional', status: 'available',
    version: '1.0.0', type: 'handwriting-ocr', runtime: 'onnx', developer: 'pbcquoc/vietocr (vgg_transformer) · chuyển ONNX & nén int8 bởi T17', ...APACHE,
    description: 'Đọc chữ viết tay và chữ in tiếng Việt có dấu theo từng dòng (mạng VGG + Transformer, ~40 MB). Chậm hơn Tesseract (khoảng 1–2 giây/dòng trên CPU) nhưng ít lỗi hơn nhiều với chữ viết tay. Ảnh không rời khỏi máy.',
    dependencies: ['t17.runtime.onnx'], task: 'handwriting',
    files: [
      { path: 'vietocr_vgg_transformer_enc.w8.onnx', role: 'encoder', sha256: '9a6e6361dec608d75f6141714368ee014246720ebbf2a70a824762acd408ae59', size: 29366394, source: { url: GH_T17_PACKS + 'handwriting-vi/1.0.0/vietocr_vgg_transformer_enc.w8.onnx', origin: 'https://vocr.vn/data/vietocr/vgg_transformer.pth', local: '.cache/vietocr-onnx/vietocr_vgg_transformer_enc.w8.onnx' } },
      { path: 'vietocr_vgg_transformer_dec.w8.onnx', role: 'decoder', sha256: 'e20006f9ff3446e595e35669c9d3c3bfee2831660a216bcda87bca9914570a61', size: 11115180, source: { url: GH_T17_PACKS + 'handwriting-vi/1.0.0/vietocr_vgg_transformer_dec.w8.onnx', origin: 'https://vocr.vn/data/vietocr/vgg_transformer.pth', local: '.cache/vietocr-onnx/vietocr_vgg_transformer_dec.w8.onnx' } },
      { path: 'vocab.json', role: 'vocab', sha256: 'e1f16fc4561b11487b6d131a8f780cbdb571d6b63e9be3be87697e77488a3d5b', size: 762, source: { url: GH_T17_PACKS + 'handwriting-vi/1.0.0/vocab.json', origin: 'https://github.com/pbcquoc/vietocr', local: '.cache/vietocr-onnx/vocab.json' } }
    ],
    downloadBytes: 29366394 + 11115180 + 762
  },
  {
    id: 't17.ocr-lexicon.vie', name: 'Từ điển tiếng Việt cho OCR', kind: 'data', tier: 'optional', status: 'available',
    version: '1.0.0', type: 'ocr-lexicon', runtime: 'none', developer: 'Tesseract OCR (langdata_lstm vie.wordlist)', ...APACHE,
    description: '7.300 từ tiếng Việt thông dụng, giúp bước sửa dấu chọn đúng từ khi có nhiều khả năng. Dùng cho cả Tesseract và chữ viết tay.',
    dependencies: [], config: { language: 'vie' },
    files: [{ path: 'vie.wordlist.txt', role: 'wordlist', sha256: 'c4a84beef1ab5fea05e5dbb297da983cf671ecce75d07963a8e40123d951c9e0', size: 43046, source: { url: GH_LANGDATA + 'vie/vie.wordlist' } }],
    downloadBytes: 43046
  },
  {
    id: 't17.runtime.onnx-native', name: 'ONNX Runtime (native, CPU)', kind: 'runtime', tier: 'optional', status: 'available', releasePack: false,
    version: '1.31.1', type: 'runtime', runtime: 'onnx-native', developer: 'Microsoft (onnxruntime-node)', ...MIT_ORT, platforms: ['win-x64', 'linux-x64'],
    description: 'Bộ chạy model ONNX bản gốc (nhanh hơn WebAssembly khoảng 20 lần), chạy trong một tiến trình riêng của app. Dùng cho SenOCR-Vi. Chỉ tải phần cho máy của bạn (Windows x64 khoảng 69 MB).',
    dependencies: [],
    files: [
      { path: "node_modules/onnxruntime-node/package.json", sha256: "41aedb3e877786245ab4dc0f533cda63f7d971b5c5fec171eafca9fb9572a8d5", size: 1593, source: { url: ORTN_TGZ, member: "package/package.json" } },
      { path: "node_modules/onnxruntime-node/dist/index.js", sha256: "019eb02133b94b1f7fdf2d89eb93b590ce1288d271f7b280647fb3978e6391fa", size: 1602, source: { url: ORTN_TGZ, member: "package/dist/index.js" } },
      { path: "node_modules/onnxruntime-node/dist/backend.js", sha256: "67e1c8bf72817a4dd0d598aa660ba431a9b3e90c6504e002a902e13bee523cf2", size: 6316, source: { url: ORTN_TGZ, member: "package/dist/backend.js" } },
      { path: "node_modules/onnxruntime-node/dist/binding.js", sha256: "2a85ac5de943c7222aae5ca2897f52d73891f528d4295b701fab077470c668c0", size: 1590, source: { url: ORTN_TGZ, member: "package/dist/binding.js" } },
      { path: "node_modules/onnxruntime-node/dist/version.js", sha256: "d83ca5483dba1d108ec2cac1b6d0f3e11d865546e897683a6ec825c93193723c", size: 361, source: { url: ORTN_TGZ, member: "package/dist/version.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/backend-impl.js", sha256: "7ec5d5b37145f23fb776d11cb8dab749caa162fade9eddab100d8edfe56c3de4", size: 7357, source: { url: ORTC_TGZ, member: "package/dist/cjs/backend-impl.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/backend.js", sha256: "325aaee7a2649ea27629666f3ca01c0d80b9751e704ce502e43a8352390749b4", size: 433, source: { url: ORTC_TGZ, member: "package/dist/cjs/backend.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/env-impl.js", sha256: "35cd8cac33973538eab471b68622c86c35a6896f4307d1a74c9ca0eda7abbac6", size: 969, source: { url: ORTC_TGZ, member: "package/dist/cjs/env-impl.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/env.js", sha256: "22c7647f8ca1c1b83b437a92b95fee1457fcb72866fa029616b8f146dc609be8", size: 366, source: { url: ORTC_TGZ, member: "package/dist/cjs/env.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/index.js", sha256: "4c532c6b100d176594e0175757fe373d09e12abd5277695c376a40affddfaace", size: 2008, source: { url: ORTC_TGZ, member: "package/dist/cjs/index.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/inference-session-impl.js", sha256: "80455e8b5278e66721c1f680765fb430502771edb2854683652cec696474d971", size: 9960, source: { url: ORTC_TGZ, member: "package/dist/cjs/inference-session-impl.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/inference-session.js", sha256: "458be26f316c5068d32a56ddbc30ca0aa687c636e079b3d161a69f0f14a683f1", size: 467, source: { url: ORTC_TGZ, member: "package/dist/cjs/inference-session.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/lora-adapter-impl.js", sha256: "490c28348ae9681d8b73f5c15e31c093a3a27cb90af3d77e9a284b28899d4cad", size: 1104, source: { url: ORTC_TGZ, member: "package/dist/cjs/lora-adapter-impl.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/lora-adapter.js", sha256: "18c3f4b891c2a9f758fd223061f006b40b36cff39aed46c42cda50e9546d8668", size: 432, source: { url: ORTC_TGZ, member: "package/dist/cjs/lora-adapter.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/onnx-model.js", sha256: "667f5fdac4b6df25e17f8a864d4dc619507f541f9fa0aafb6d3572fcca1e25e5", size: 211, source: { url: ORTC_TGZ, member: "package/dist/cjs/onnx-model.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/onnx-value.js", sha256: "8446854766f4955ce438a7338216f49223767ecc508bb502b73a3dc1a1f1998e", size: 211, source: { url: ORTC_TGZ, member: "package/dist/cjs/onnx-value.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/package.json", sha256: "091a04fa67c7907b98e106fcff8b964e13129754fce72d24f3025b97c4887fa3", size: 20, source: { url: ORTC_TGZ, member: "package/dist/cjs/package.json" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/tensor-conversion-impl.js", sha256: "9815e72c0bb91896035de93b3113a2256a1a998bc53c7b5e6bf5fb4e93714766", size: 8067, source: { url: ORTC_TGZ, member: "package/dist/cjs/tensor-conversion-impl.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/tensor-conversion.js", sha256: "28cc462d4a9ea556ecc86c0e6d16a51d61b58d5bc5b4b7b48976b14bc8035bdc", size: 218, source: { url: ORTC_TGZ, member: "package/dist/cjs/tensor-conversion.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/tensor-factory-impl.js", sha256: "a3204838a2c14416e4e61c968dc17c663ab3c9b8b2c4a8b7f2a1c5b06e3e5173", size: 11656, source: { url: ORTC_TGZ, member: "package/dist/cjs/tensor-factory-impl.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/tensor-factory.js", sha256: "13b8d735350b828a49bda8aeec50b1dac888cf42268006efc4312f50a88b6906", size: 215, source: { url: ORTC_TGZ, member: "package/dist/cjs/tensor-factory.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/tensor-impl-type-mapping.js", sha256: "333110edbbffdb7575ea340cb341bcaf691862d6594a649db28097f7d8cb19b7", size: 2995, source: { url: ORTC_TGZ, member: "package/dist/cjs/tensor-impl-type-mapping.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/tensor-impl.js", sha256: "11645352ba5d08971344717d3339f86aac560f84f29229b2ebe07f1ec8aa8905", size: 16458, source: { url: ORTC_TGZ, member: "package/dist/cjs/tensor-impl.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/tensor-utils-impl.js", sha256: "e7b1db989d33d54bdd1807b080a0989ff0b10d5f7dd8c93b92bbf293103aa4d5", size: 2213, source: { url: ORTC_TGZ, member: "package/dist/cjs/tensor-utils-impl.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/tensor-utils.js", sha256: "d3f577e90dc2257c72ac728e5e6355c34af0342d971158d9f22b69d22aa97b8d", size: 213, source: { url: ORTC_TGZ, member: "package/dist/cjs/tensor-utils.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/tensor.js", sha256: "9097114de356750f36f28776fa6ccd08d13694f0f9aac9e7669c30b6c43153f7", size: 393, source: { url: ORTC_TGZ, member: "package/dist/cjs/tensor.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/trace.js", sha256: "faecd0df94998d786e2085d56aa6003449f1ac3b35c350e0d2762498604e5d72", size: 2496, source: { url: ORTC_TGZ, member: "package/dist/cjs/trace.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/type-helper.js", sha256: "7f786da8d2a611ad751c70a74edf4d9acfccd26be8e5c6b1cb730f982892bf32", size: 212, source: { url: ORTC_TGZ, member: "package/dist/cjs/type-helper.js" } },
      { path: "node_modules/onnxruntime-common/dist/cjs/version.js", sha256: "d83ca5483dba1d108ec2cac1b6d0f3e11d865546e897683a6ec825c93193723c", size: 361, source: { url: ORTC_TGZ, member: "package/dist/cjs/version.js" } },
      { path: "node_modules/onnxruntime-common/package.json", sha256: "c8e59240260cd3d230f1417765e0dbe098323ef65a5785991059de1bd5d7cde0", size: 977, source: { url: ORTC_TGZ, member: "package/package.json" } },
      { path: "node_modules/onnxruntime-node/bin/napi-v6/win32/x64/DirectML.dll", sha256: "d16be72fa002dd610cca93e376f0ef44865dfce43de4b7bf9738af22534f7a9d", size: 18527544, platform: "win-x64", source: { url: ORTN_TGZ, member: "package/bin/napi-v6/win32/x64/DirectML.dll" } },
      { path: "node_modules/onnxruntime-node/bin/napi-v6/win32/x64/dxcompiler.dll", sha256: "430eed027979399769a325b60319aca4e4afa4daebe475d3c763dcf2a0190a72", size: 17986400, platform: "win-x64", source: { url: ORTN_TGZ, member: "package/bin/napi-v6/win32/x64/dxcompiler.dll" } },
      { path: "node_modules/onnxruntime-node/bin/napi-v6/win32/x64/onnxruntime.dll", sha256: "beb6e1edba0e74c132453fe4df113da2ea2b99ef8ea7dfc25696a872efd11c45", size: 31736672, platform: "win-x64", source: { url: ORTN_TGZ, member: "package/bin/napi-v6/win32/x64/onnxruntime.dll" } },
      { path: "node_modules/onnxruntime-node/bin/napi-v6/win32/x64/onnxruntime_binding.node", sha256: "8d9f996ff7dcc60c4899aa87aa7abe07d806f9c314882f44a001d0fd8a23d16f", size: 358200, platform: "win-x64", source: { url: ORTN_TGZ, member: "package/bin/napi-v6/win32/x64/onnxruntime_binding.node" } },
      { path: "node_modules/onnxruntime-node/bin/napi-v6/linux/x64/libonnxruntime.so.1", sha256: "f19a4da48c4c65e0cdccff82354482f657fa91a3455b66174195b94ca55b0e6f", size: 47552704, platform: "linux-x64", source: { url: ORTN_TGZ, member: "package/bin/napi-v6/linux/x64/libonnxruntime.so.1" } },
      { path: "node_modules/onnxruntime-node/bin/napi-v6/linux/x64/onnxruntime_binding.node", sha256: "e3a108803b8bd33c8e9691b52921c37bede7a6886251aa41219f053d268ee231", size: 519712, platform: "linux-x64", source: { url: ORTN_TGZ, member: "package/bin/napi-v6/linux/x64/onnxruntime_binding.node" } }
    ],
    downloadBytes: 115391311 + 72322
  },
  {
    id: 't17.handwriting-vl', name: 'SenOCR-Vi: đọc chữ tiếng Việt (model thị giác–ngôn ngữ)', kind: 'model', tier: 'optional', status: 'available', releasePack: false,
    version: '1.0.0', type: 'handwriting-ocr', runtime: 'onnx-native', developer: 'VietAlphaLabs SenOCR-Vi (tinh chỉnh tiếng Việt của PaddleOCR-VL-1.6, Baidu) · ONNX int8 bởi iaa2005 và T17', ...APACHE,
    description: 'Model đọc chữ lớn (~0,9 GB) cho chữ viết tay và chữ in tiếng Việt, đọc từng vùng dòng do app tách ra. Ít lỗi hơn VietOCR rõ rệt trên ảnh chụp thật (đo: 25% so với 43% ký tự sai), khoảng 1–2 giây mỗi dòng trên CPU. Cần ONNX Runtime native. Ảnh không rời khỏi máy.',
    dependencies: ['t17.runtime.onnx-native'], task: 'handwriting-vl',
    files: [
      { path: "senocr_vision.q8.onnx", role: "vision", sha256: "d3c3721a65b2266d9102f0048b2c972f91746b07f46cb9e7b03f7f1e0aed7c8c", size: 446261993, source: { parts: [{ url: GH_T17_VL + "senocr_vision.q8.onnx.part00", sha256: "edb1bb3af3fdb2cdf83d78f27c6b78a58cf4e935f2da2e825bc06e51385d8bd5", size: 90000000 }, { url: GH_T17_VL + "senocr_vision.q8.onnx.part01", sha256: "64ebdaeb9931b8de2dd2b3e3e21b4834388ac3cd4965fcb8dd29c13d4b49b5be", size: 90000000 }, { url: GH_T17_VL + "senocr_vision.q8.onnx.part02", sha256: "b2eb1a4cbc920524c43c6c06e12cfebe12d233d2c30e5c79249e2f783b3f862e", size: 90000000 }, { url: GH_T17_VL + "senocr_vision.q8.onnx.part03", sha256: "7a966ec07f329fbbe0705bcda0271ef54ba23c2469d7b65e92286fac11e31972", size: 90000000 }, { url: GH_T17_VL + "senocr_vision.q8.onnx.part04", sha256: "e8289a98271f66abe204c32422e6d2b9c41f88d586a557056830aa623425f888", size: 86261993 }], origin: 'https://huggingface.co/VietAlphaLabs/SenOCR-Vi', local: ".cache/senocr-onnx/senocr_vision.q8.onnx" } },
      { path: "senocr_embed.w8.onnx", role: "embedding", sha256: "e5db7346949b1f29678824775a5a3d079562cf41691a53fe0b1eb540e08e1809", size: 106320198, source: { parts: [{ url: GH_T17_VL + "senocr_embed.w8.onnx.part00", sha256: "7d77102ef788f220ecbaa5577990b81e038a86a311d480d79b9d396d4976db97", size: 90000000 }, { url: GH_T17_VL + "senocr_embed.w8.onnx.part01", sha256: "993f97316966690f17fdfda705a873fc3335ef8b4c7b18979170ca60ca9976bd", size: 16320198 }], origin: 'https://huggingface.co/VietAlphaLabs/SenOCR-Vi', local: ".cache/senocr-onnx/senocr_embed.w8.onnx" } },
      { path: "senocr_decoder.w8.onnx", role: "decoder", sha256: "6f8d2fc73421f4cfec6c6c441352fe3cc62463b06fa3115e247176f0e124f00f", size: 364695199, source: { parts: [{ url: GH_T17_VL + "senocr_decoder.w8.onnx.part00", sha256: "87dc8be075af7d378177ec99bebcf802c0b73630a491409b5d513c9fe0f401ff", size: 90000000 }, { url: GH_T17_VL + "senocr_decoder.w8.onnx.part01", sha256: "52ee977d43b37955e985b32c2ca2985bd63eb30111665f7c32db372e3f64eda6", size: 90000000 }, { url: GH_T17_VL + "senocr_decoder.w8.onnx.part02", sha256: "079ac3b763d07321c4c4bc3a07333b7e5cd2e6ca37cce7cfbf432d50ad9a34af", size: 90000000 }, { url: GH_T17_VL + "senocr_decoder.w8.onnx.part03", sha256: "fa66f136ae478caa42a44de6e3c45c5adb96586d2bce07fa1006a5a93e2c7764", size: 90000000 }, { url: GH_T17_VL + "senocr_decoder.w8.onnx.part04", sha256: "1edf7395a1be8b6ac9afd4318c22496e09107ebefabf2027eaf35b47380ef07e", size: 4695199 }], origin: 'https://huggingface.co/VietAlphaLabs/SenOCR-Vi', local: ".cache/senocr-onnx/senocr_decoder.w8.onnx" } },
      { path: "senocr.json", role: "meta", sha256: "d9a9127438e6c5a3817c223e081396d2198e848733fc1659ba66baa1d9720425", size: 998430, source: { url: GH_T17_VL + "senocr.json", origin: 'https://huggingface.co/VietAlphaLabs/SenOCR-Vi', local: ".cache/senocr-onnx/senocr.json" } }
    ],
    downloadBytes: 918275820
  },
  /* ---------- Planned: registered so the UI and dependency checks know them, not installable yet ---------- */
  { id: 't17.feet-vision', name: 'Feet Vision', kind: 'model', tier: 'optional', status: 'planned', version: '0.0.0', type: 'feet', runtime: 'onnx', developer: 'T17', license: 'TBD', description: 'Bàn chân, giày dép, hướng đặt chân. Chưa có model phân phối phù hợp.', dependencies: [], files: [] },
  { id: 't17.animal-face', name: 'Animal Face', kind: 'model', tier: 'optional', status: 'planned', version: '0.0.0', type: 'animal-face', runtime: 'onnx', developer: 'T17', license: 'TBD', description: 'Mắt, tai, mõm, khuôn mặt động vật.', dependencies: ['t17.animal-vision'], files: [] },
  { id: 't17.scene-vision', name: 'Scene Vision', kind: 'model', tier: 'optional', status: 'planned', version: '0.0.0', type: 'scene-segmentation', runtime: 'onnx', developer: 'T17', license: 'TBD', description: 'Trời, cây, núi, nước, đường, cảnh vật.', dependencies: [], files: [] },
  {
    id: 't17.segmentation', name: 'Person Segmentation', kind: 'model', tier: 'optional', status: 'available',
    version: '1.0.0', type: 'segmentation', runtime: 'mediapipe', developer: 'Google (MediaPipe Selfie Multiclass 256×256)', ...APACHE,
    description: 'Mask theo điểm ảnh cho người: tóc, da mặt, da người, quần áo, phụ kiện và toàn bộ người (tách khỏi nền). Chỉ chạy khi ảnh có khuôn mặt (dùng Face Vision để tránh nhận nhầm). Phù hợp nhất với chân dung / người cỡ vừa.',
    dependencies: ['t17.runtime.mediapipe', 't17.face-vision'], task: 'segment',
    files: [{ path: 'selfie_multiclass_256x256.tflite', role: 'segmenter', sha256: 'c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0', size: 16371837, source: { url: MP + 'image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite' } }],
    downloadBytes: 16371837
  },
  {
    id: 't17.magic-select', name: 'Magic Select', kind: 'model', tier: 'optional', status: 'available',
    version: '1.0.0', type: 'interactive-segmentation', runtime: 'mediapipe', developer: 'Google (MediaPipe Interactive Segmenter · MagicTouch v2)', ...APACHE,
    description: 'Tô một nét lên vật bất kỳ để lấy mask theo điểm ảnh của vật đó; tô thêm để mở rộng, giữ Alt khi tô để trừ bớt. Trên CPU mỗi lần tính mất vài giây.',
    dependencies: ['t17.runtime.mediapipe'], task: 'interactive',
    files: [{ path: 'interactive_segmentation.task', role: 'interactive', sha256: '38431bc66b883404e8397f74c3579404315b9b52b04a46c6346fe906a7309b03', size: 30525312, source: { url: MP + 'interactive_segmenter_v2/magic_touch/int8/1/interactive_segmentation.task' } }],
    downloadBytes: 30525312
  },
  {
    id: 't17.animal-vision', name: 'Animal Vision', kind: 'model', tier: 'optional', status: 'available',
    version: '1.0.0', type: 'animal-detection', runtime: 'mediapipe', developer: 'Google (MediaPipe DeepLab-v3) + Object Vision · tích hợp T17', ...APACHE,
    description: 'Tìm chó, mèo, chim, ngựa, bò, cừu, voi, gấu, ngựa vằn, hươu cao cổ. Chó, mèo, chim, ngựa, bò, cừu có mask theo điểm ảnh; voi, gấu, ngựa vằn, hươu chỉ có khung (dùng Magic Select để lấy mask). Không phân biệt giống loài.',
    dependencies: ['t17.runtime.mediapipe', 't17.object-vision'], task: 'animal',
    files: [{ path: 'deeplab_v3.tflite', role: 'deeplab', sha256: 'ff36e24d40547fe9e645e2f4e8745d1876d6e38b332d39a82f0bf0f5d1d561b3', size: 2780176, source: { url: MP + 'image_segmenter/deeplab_v3/float32/1/deeplab_v3.tflite' } }],
    downloadBytes: 2780176
  },
];

const RUNTIMES = { mediapipe: { api: 1, module: 't17.runtime.mediapipe' }, tesseract: { api: 1, module: 't17.runtime.tesseract' }, onnx: { api: 1, module: 't17.runtime.onnx' }, 'onnx-native': { api: 1, module: 't17.runtime.onnx-native' }, none: { api: 1, module: null } }; // none = data used by app code (word lists)
const ALLOWED_HOSTS = ['storage.googleapis.com', 'raw.githubusercontent.com', 'registry.npmjs.org'];

const byId = new Map(MODULES.map(m => [m.id, m]));
const pinned = new Map(); // sha256 -> {module, path}
for (const m of MODULES) for (const f of m.files) pinned.set(f.sha256, { module: m.id, path: f.path });

module.exports = { MODULES, RUNTIMES, ALLOWED_HOSTS, get: id => byId.get(id), pinned, SCHEMA_VERSION: 1 };
