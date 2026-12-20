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

const RUNTIMES = { mediapipe: { api: 1, module: 't17.runtime.mediapipe' }, tesseract: { api: 1, module: 't17.runtime.tesseract' }, onnx: { api: 1, module: 't17.runtime.onnx' }, none: { api: 1, module: null } }; // none = data used by app code (word lists)
const ALLOWED_HOSTS = ['storage.googleapis.com', 'raw.githubusercontent.com', 'registry.npmjs.org'];

const byId = new Map(MODULES.map(m => [m.id, m]));
const pinned = new Map(); // sha256 -> {module, path}
for (const m of MODULES) for (const f of m.files) pinned.set(f.sha256, { module: m.id, path: f.path });

module.exports = { MODULES, RUNTIMES, ALLOWED_HOSTS, get: id => byId.get(id), pinned, SCHEMA_VERSION: 1 };
