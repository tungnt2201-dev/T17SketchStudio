# T17 Semantic Vision

Hệ thống AI nhận diện đối tượng **chạy hoàn toàn trên máy**, dạng **module cắm-rút (plug-and-play model packs)**.
Nó giúp T17 Sketch Studio biết *khuôn mặt* và *chữ/số* nằm ở đâu trong ảnh để xử lý riêng các vùng đó,
thay vì áp bộ lọc như nhau cho mọi điểm ảnh.

- Không upload ảnh, không gửi khuôn mặt / landmark / văn bản OCR, không cloud, không telemetry.
- Không nhận dạng danh tính: chỉ biết “đây là một khuôn mặt”, không biết “đây là ai”.
- Không tải ngầm, không tự cập nhật. Chỉ tải khi bạn bấm **Install/Update**, từ nguồn phát hành được khai báo (HTTPS), và kiểm tra SHA-256.
- Ứng dụng chạy đầy đủ khi không có model nào (**Classic Only**).
- Chưa có bộ lọc theo họa sĩ (Art Atelier / Artist Style Engines) — chỉ chuẩn bị API để dùng sau.

Báo cáo đo thực tế (dung lượng, RAM, thời gian 1/4/12 MP, kết quả 16 kiểm thử bắt buộc): [VISION_REPORT.md](VISION_REPORT.md).

---

## 1. Dùng nhanh

1. Mở ảnh như bình thường (Studio, F1).
2. **Công cụ → Semantic Vision · Phân tích ảnh** (phím **A**), hoặc tab **Semantic** bên phải → **Analyze Image**.
3. Khung hồng = khuôn mặt (kèm lưới landmark màu xanh), khung vàng = vùng chữ/số, các màu khác = đồ vật / bàn tay / tư thế (module tùy chọn).
4. Tranh được dựng lại ngay với **Preserve Details**:
   - Khuôn mặt: dựng lại cùng phong cách nhưng nét dịu hơn (ít hatch/vảy mực/hạt), hòa vào bằng mask hình viền mặt có feather; mắt, mũi, miệng, lông mày được bảo vệ mạnh hơn.
   - Chữ: theo lựa chọn **Preserve Text** (bỏ qua filter, giữ nguyên chữ gốc), **Stylize Text** (vẫn vẽ nhưng tô đậm lại nét chữ cho dễ đọc) hoặc **Hide Text** (che bằng màu nền xung quanh — *không* phải phục hồi nền bằng inpainting).
5. Sửa kết quả: bấm một khung để chọn → kéo để di chuyển, kéo 4 góc để đổi cỡ; trong danh sách bên phải có 🛡 (bật/tắt bảo vệ), 👁 (ẩn/hiện overlay), 🔒 (khóa); đổi tên, nhãn, sửa nội dung OCR; **Xóa**, **Gộp vùng** (Ctrl+nhấp chọn nhiều), **Tách** (tách nhóm hoặc tách một dòng chữ thành từng từ); **＋ Vùng / ＋ Chữ / ＋ Mặt** để vẽ thêm bằng tay.
6. **Phân tích lại** không bao giờ ghi đè chỉnh sửa tay: đối tượng đã sửa/khóa được giữ, kết quả mới trùng với chúng bị bỏ qua.
7. Chuyển đổi & xuất: **Convert to Selection** (đưa vùng sang Sketch Focus để sửa tiếp bằng Lasso/Đa giác), **Convert to Mask** (PNG trắng/đen), **Layer vùng chữ** (PNG nền trong suốt), **Copy văn bản**, **Xuất OCR (.txt)**, **Export Semantic JSON**, **Nhập JSON**.

### Mask theo điểm ảnh: Person Segmentation, Magic Select, Animal Vision (v0.6)

Ba module tùy chọn (cài trong AI Module Manager) cho mask chính xác theo điểm ảnh thay vì chỉ khung bao:

- **Person Segmentation** (16 MB): sau **Phân tích ảnh** có các vùng *Người, Tóc, Da mặt, Da người, Quần áo, Phụ kiện* (tô màu mờ trên ảnh). Chỉ chạy khi ảnh có khuôn mặt (dùng Face Vision để kiểm tra), vì model này dễ coi họa tiết/động vật là người. Phù hợp nhất với chân dung, người cỡ vừa; nhiều người trong ảnh sẽ chung một mask.
- **Magic Select** (29 MB, phím **W** hoặc nút **✦ Magic**): tô một nét lên vật bất kỳ → mask của vật đó; tô thêm để mở rộng, giữ **Alt** khi tô để trừ bớt; **Enter/Esc** để xong. Trên CPU mỗi lần tính mất khoảng 5–9 giây (máy test 4 luồng Xeon 2,1 GHz).
- **Animal Vision** (2,7 MB, cần Object Vision): tìm chó, mèo, chim, ngựa, bò, cừu (có mask theo điểm ảnh), voi, gấu, ngựa vằn, hươu cao cổ (chỉ khung — dùng Magic Select để lấy mask).

Với mọi vùng (không chỉ mặt/chữ) bạn chọn cách xử lý khi dựng: **Vẽ nét dịu hơn**, **Giữ nguyên ảnh gốc**, **Giữ nét đậm, dễ đọc**, **Che vùng (làm mờ)**, kèm thanh **Mức bảo vệ**. **Sketch Focus** cũng áp dụng các vùng bảo vệ này khi xem và khi xuất ảnh. **Convert to Selection** đổi mask thành đa giác (chỉ viền ngoài, không giữ lỗ thủng) để sửa tiếp bằng công cụ của Sketch Focus.

### Kiểm tra lại từng khuôn mặt (v0.17)

Model tìm mặt hay báo nhầm trên nền tối hoặc nhòe (đèn bokeh, nắp laptop, đồng hồ) với điểm 50–70%, ngang với mặt thật nhỏ hoặc nghiêng, nên chỉ nâng ngưỡng điểm là không đủ. Từ v0.17 mỗi vùng nghi là mặt được cắt phóng to ở hai mức và dò lại; chỉ giữ vùng được tìm thấy lần nữa ở đúng chỗ, hoặc có điểm lần đầu từ 72% (`vision/face-verify.js`).

| Bộ ảnh | Báo nhầm trước → sau | Mặt thật tìm được trước → sau |
|---|---|---|
| Chọn ngưỡng: 700 ảnh COCO không có người, 300 ảnh WIDER FACE | 92 → 10 | 65,3% → 62,4% |
| Kiểm tra riêng: 434 ảnh COCO, 300 ảnh WIDER FACE khác | 63 → 5 | 65,5% → 60,9% |

Đổi lại, một số mặt thật rất nghiêng, bị che hoặc nhòe bị bỏ. Báo cáo ghi “đã bỏ N vùng chưa chắc”; bật **Hiện cả khuôn mặt chưa chắc** để xem lại chúng, hoặc vẽ tay bằng **＋ Mặt**. Ảnh đo chỉ dùng để đo, không nằm trong repo.

### Chi tiết khuôn mặt (Face Details, v0.6)

Chọn một khuôn mặt (bấm vào khung hồng) → mục **Chi tiết khuôn mặt** trong tab Semantic:

- **13 bộ phận**, mỗi bộ phận là một đa giác lấy từ 478 điểm mốc: mắt trái/phải, mống mắt trái/phải, lông mày trái/phải, mũi, môi, khoang miệng, trán, má trái/phải, cằm. “Trái/phải” là **bên của người trong ảnh** (ảnh chụp thẳng thì mắt trái của họ nằm bên phải ảnh). Màu trên ảnh: xanh = mắt, cam = lông mày, xanh lá = mũi, hồng = môi/miệng, tím nét đứt = vùng da.
- **Hướng đầu**: Yaw (quay trái/phải), Pitch (ngẩng/cúi), Roll (nghiêng) tính từ ma trận biến đổi 3D của Face Landmarker; nếu dữ liệu không có ma trận (nhập JSON cũ, mặt vẽ tay) thì ước lượng 2D từ điểm mốc và ghi rõ “ước lượng 2D”.
- **Ánh mắt**: vị trí mống mắt so với khóe mắt (nhìn thẳng / liếc trái, phải, lên, xuống).
- **Nét mặt**: cười, miệng mở, nhắm mắt trái/phải, nhướng mày, nhíu mày… lấy từ 52 điểm số *blendshape* của chính model Face Landmarker (có trong `face_landmarker.task`, không cần tải thêm); danh sách đầy đủ trong “blendshape (điểm số model)”.
- **Số đo**: độ mở mắt, độ mở miệng, khoảng cách hai mắt và bán kính mống mắt (pixel).
- **Mức bảo vệ riêng từng bộ phận**: thanh trượt cạnh mỗi bộ phận. Trong bộ phận đó, mức riêng **thay** cho “Mức bảo vệ” của cả mặt (cao hơn = nét dịu, rõ hơn; 0 = để phong cách vẽ bình thường). Mặc định: mắt/mống mắt/môi 100, khoang miệng 90, lông mày 85, mũi 80; trán, má, cằm “mặt” = theo cả khuôn mặt. **Mức bảo vệ mặc định** đưa về như cũ.
- **Sửa điểm bộ phận**: kéo từng điểm trên ảnh để sửa đường viền; giữ **Shift** rồi kéo để dời cả bộ phận; chỉ bộ phận đang tích mới hiện điểm; **Esc** để xong. Bộ phận đã sửa có dấu ✎ và **không bị ghi đè khi Phân tích lại**.
- **Bộ phận → Sketch Focus**, **Tách thành vùng riêng** (mỗi bộ phận thành một vùng có mask riêng, mặc định giữ chi tiết 60%, chỉnh/khóa/xuất như mọi vùng khác), **Mask bộ phận (PNG)**.

Đây chỉ là **mô tả hình học** của khuôn mặt trong một bức ảnh. Ứng dụng **không** nhận diện danh tính, không đoán tuổi, giới tính, dân tộc hay cảm xúc thật; “đang cười” nghĩa là khóe miệng nhếch lên, không phải “đang vui”. Toàn bộ chạy trong worker cục bộ, không gửi gì ra ngoài.

### Chế độ OCR

| Chế độ | Dùng khi |
|---|---|
| All Text | đọc toàn bộ văn bản (tiếng Việt có dấu + tiếng Anh + chữ số) |
| Numbers Only | chỉ giữ chuỗi có chữ số: ngày tháng, giá, số đo, số áo, biển số |
| Alphanumeric | mã sản phẩm, mã khuyến mãi, chuỗi chữ + số |
| Detect Regions | chỉ lấy vị trí vùng chữ (để làm mask), không lưu nội dung |
| Preserve / Stylize / Hide Text | cách xử lý vùng chữ khi dựng tranh (ô “Khi dựng tranh, vùng chữ sẽ”) |

OCR không bao giờ sửa hay xóa nội dung ảnh gốc; mọi xử lý chỉ nằm trên bản dựng.

## 2. AI Module Manager — Cài đặt → AI Module Manager…

Mỗi module hiển thị: tên, mô tả, loại nhận diện, phiên bản (và phiên bản mới nhất trong danh mục), nhà phát triển,
giấy phép, dung lượng tải, dung lượng thực trên ổ đĩa, RAM tăng thêm khi nạp (đo ở lần chạy gần nhất),
runtime, module phụ thuộc, module đang dùng nó, trạng thái, nguồn tải và checksum (**View Details** liệt kê từng tệp + SHA-256).

| Nút | Tác dụng |
|---|---|
| Install | tải từ nguồn phát hành chính thức (tự cài kèm phụ thuộc còn thiếu), kiểm tra SHA-256 từng tệp với danh mục tin cậy rồi mới ghi |
| Install from Local File… | cài gói `.t17model` offline (USB, mạng nội bộ). Gói ngoài danh mục T17 phải được xác nhận và chỉ được chứa dữ liệu, không chứa mã |
| Enable / Disable | Disable: ngừng dùng và **giải phóng runtime/model khỏi RAM** (dừng Web Worker). Không tắt được module mà module khác đang bật dùng chung |
| Update | chỉ xuất hiện khi danh mục có bản mới; không tự kiểm tra online |
| Reinstall | cài lại từ nguồn hợp lệ (sửa tệp hỏng) |
| Uninstall | **xóa thật** thư mục model trên ổ đĩa (+ cache của nó). Không gỡ được runtime/dữ liệu mà module khác đang dùng. Dữ liệu semantic đã lưu của ảnh vẫn giữ |
| Verify Integrity | băm lại mọi tệp; sai lệch → module bị đánh dấu lỗi và không được nạp |
| Clear Cache | xóa cache tạm (tệp tải dở, cache kết quả trong RAM) |
| Classic Only | gỡ tất cả module (đúng thứ tự phụ thuộc) |

Ba nhóm trạng thái được ghi rõ: **Planned** (đã đăng ký kiến trúc, chưa cài được), **Available** (cài được), **Installed** (đang bật / đã tắt / lỗi toàn vẹn).

### Nơi lưu model

```
T17SketchStudio/
  T17SketchStudio.exe          ← chỉ có ứng dụng, không chứa model
  Data/                        ← Portable Workspace (nếu thư mục này tồn tại và ghi được)
    Models/core-face/          t17.runtime.mediapipe, t17.face-vision
    Models/core-ocr/           t17.runtime.tesseract, t17.ocr-lang.vie, t17.ocr-lang.eng, t17.text-vision
    Models/optional/           module tùy chọn
    Config/modules.json        danh sách module, trạng thái bật/tắt (đường dẫn tương đối → chuyển thư mục vẫn chạy)
    Cache/                     xóa được
    Projects/semantic/         dữ liệu Semantic đã lưu theo SHA-256 của ảnh
```

- Không có thư mục `Data` cạnh exe → dùng hồ sơ người dùng Windows (`%APPDATA%\T17 Sketch Studio\Data`).
- `Data` cạnh exe nhưng **không ghi được** (ví dụ trong Program Files) → model cài sẵn được chép một lần sang hồ sơ người dùng; ứng dụng không bao giờ giả định thư mục exe ghi được.
- **Đổi vị trí lưu…**: chép toàn bộ sang thư mục mới, kiểm tra bản chép đầy đủ rồi mới xóa bản cũ.
- Xóa hẳn thư mục `Data` = Classic Only.

## 3. Kiến trúc

```
Tiến trình chính (Node, Electron)                Renderer (sandbox, contextIsolation)
┌───────────────────────────────────┐            ┌────────────────────────────────────────────┐
│ electron/vision/manager.cjs       │  IPC       │ vision/vision-ui.js     bảng Semantic,       │
│  registry, cài/gỡ, verify, move   │◄──────────►│                         overlay, Manager     │
│ electron/vision/pack.cjs, zip.cjs │ (preload:  │ vision/vision-engine.js 1 worker / runtime,  │
│  kiểm tra gói không tin cậy       │ T17Vision- │                         lazy, idle-unload,    │
│ electron/vision/catalog.cjs       │ Host)      │                         cancel, cache kết quả │
│  danh mục tin cậy, SHA-256 ghim   │            │ vision/semantic-scene.js mô hình dữ liệu      │
│ electron/vision-main.cjs          │  t17m://   │ vision/vision-apply.js   mask + dựng theo vùng│
│  protocol t17m:// (chỉ phục vụ    │──────────► │ ┌ vision/mp-worker.js   MediaPipe (WASM)   ┐ │
│  tệp của module đã cài + đang bật)│            │ └ vision/ocr-worker.js  Tesseract (WASM)   ┘ │
│  chặn mọi http/https/ws từ cửa sổ │            └────────────────────────────────────────────┘
└───────────────────────────────────┘
```

- **Inference engine thống nhất** (`T17VisionEngine.run(moduleId, image, {options})`): chọn runtime theo manifest (MediaPipe, Tesseract; ONNX đã đăng ký là runtime “chưa có”), mỗi runtime đúng **một** Web Worker; nạp lười khi phân tích lần đầu; tự dừng sau 90 giây không dùng, khi Cancel, Disable, Uninstall hoặc cập nhật module → RAM được trả lại. CPU (WASM + XNNPACK/SIMD) mặc định, GPU delegate là tùy chọn và tự quay về CPU. Thời gian nạp và suy luận được báo trong bảng.
- **Cô lập**: worker không có Node.js, không có hệ thống tệp; chỉ đọc được URL `t17m://m/<module>/<tệp>` mà tiến trình chính phục vụ cho module **đã cài, đang bật, nguyên vẹn** và tệp **có trong manifest**. Mã runtime (.js/.wasm) được băm lại lần đầu mỗi phiên trước khi phục vụ. Cửa sổ ứng dụng bị chặn mọi request http/https/ws; trình kiểm tra chính tả của Chromium (thứ duy nhất tự tải từ Google) bị tắt.
- **Semantic Scene** (`vision/semantic-scene.js`): mỗi đối tượng có `id, kind, label, name, confidence, bbox, landmarks, landmarkSet, mask, maskSource, features, text, textClass, words, modelId, modelVersion, coords: "normalized", userEdited, locked, hidden, protect {enabled, mode, amount}, source, origin, members`. Tọa độ chuẩn hóa 0..1 theo ảnh gốc nên dùng chung cho xem trước, xuất và Sketch Focus. Lưu theo SHA-256 của tệp ảnh trong `Data/Projects/semantic/`, mở lại ảnh là có lại kết quả mà không cần nhận diện lại — kể cả khi module đã bị gỡ (bảng sẽ báo module nào đang thiếu).
- `maskSource` cho biết độ chính xác: `landmarks` (viền mặt từ landmark), `bbox` (chỉ là khung bao — **không** coi là segmentation), `manual`. Muốn chính xác hơn: Convert to Selection rồi chỉnh bằng Lasso/Đa giác trong Sketch Focus.

### API cho Art Atelier sau này

```js
const sc = T17App.entry().scene;                 // Semantic Scene của ảnh đang mở
T17Semantic.shapesOf(obj)                        // hình T17FocusMask (polygon/ellipse/rect) của một đối tượng
T17SemanticApply.maskOf(objs, w, h, featherPx)   // Float32Array alpha (đã nhân protect.amount)
T17Semantic.faceParts(faceObj, ['leftEye','lips'])  // {leftEye:[[x,y]…], lips:[…]} đa giác bộ phận, tọa độ chuẩn hóa
T17Semantic.splitParts(scene, faceId, keys)      // tạo vùng riêng cho từng bộ phận (parent = faceId)
T17SemanticApply.partsMaskImage(faces, keys, w, h, featherPx)  // RGBA mask của các bộ phận đã chọn
T17FaceDetail.build(det, w, h)                   // {pose, measures, expression, tags, blendshapes} từ 478 điểm (+ blendshape/ma trận)
T17FaceDetail.weightOf(faceObj, 'nose')          // mức bảo vệ riêng của bộ phận (null = theo cả mặt)
T17SemanticApply.calmConfig(cfg, amount)         // biến thể “nét dịu” của một style cho vùng mặt
T17SemanticApply.composite({styled, calm, original, w, h, scene, settings})
T17VisionEngine.run('t17.face-vision', img, {options:{smallFaces:true}})
```

Mỗi tác vụ MediaPipe chạy trong worker riêng. Mỗi model giữ một ngữ cảnh WebGL, Chromium chỉ cho 4 ngữ cảnh trong một worker và lặng lẽ bỏ cái cũ nhất; trước v0.17 vì vậy Animal Vision, Hand Vision (và cả Face Vision) trả về 0 kết quả sau khi nhiều module đã chạy.

## 4. Định dạng gói model `.t17model`

Một tệp ZIP (chỉ store/deflate) gồm:

```
manifest.json        bắt buộc
files/<tệp>          payload (weights, dữ liệu ngôn ngữ, runtime đã ghim)
LICENSE.txt          giấy phép
ATTRIBUTION.txt      ghi công / nguồn
CHECKSUMS.sha256     để người dùng tự kiểm tra
```

```json
{
  "schemaVersion": 1,
  "id": "t17.face-vision",
  "name": "Human Face Vision",
  "version": "1.0.0",
  "type": "face-landmarks",
  "kind": "model",
  "runtime": "mediapipe",
  "platform": ["any"],
  "offline": true,
  "models": [{ "path": "face_landmarker.task", "sha256": "64184e…", "size": 3758596, "role": "landmarker" }],
  "assets": [],
  "dependencies": ["t17.runtime.mediapipe"],
  "permissions": ["local-image-processing"],
  "requires": { "app": ">=0.5.0", "runtimeApi": 1 },
  "license": "Apache-2.0",
  "attribution": "…",
  "sha256": "<SHA-256 của danh sách path:sha256:size đã sắp xếp>"
}
```

**Gói luôn bị coi là dữ liệu không tin cậy.** Trước khi ghi bất kỳ byte nào, ứng dụng kiểm tra:

- ZIP: chặn ZIP Slip (`..`, đường dẫn tuyệt đối, ký tự ổ đĩa, `\`), symlink / tệp đặc biệt, tên thiết bị Windows (`CON`, `NUL`…), tệp trùng tên, mã hóa, ZIP64; giới hạn số tệp, kích thước từng tệp và tổng; tỷ lệ nén bất thường (decompression bomb) bị từ chối trước khi giải nén; CRC.
- Manifest: `schemaVersion`, định dạng id/version, `type` và `runtime` được hỗ trợ, `platform`, `offline: true`, quyền chỉ `local-image-processing`, `requires.app` / `runtimeApi`, phụ thuộc hợp lệ, checksum tổng.
- Tệp: chỉ các đuôi dữ liệu (`.task .tflite .onnx .traineddata .bin .json .txt .md` + LICENSE/NOTICE). **Tệp mã (.js .cjs .mjs .wasm) chỉ được chấp nhận khi SHA-256 của nó nằm trong danh mục tin cậy đóng gói sẵn trong ứng dụng** — gói không bao giờ mang được mã mới vào. Tệp không khai báo trong manifest → từ chối. Kích thước + SHA-256 từng tệp phải khớp.
- Xác thực nguồn: gói có id + version trong danh mục phải khớp **từng** hash ghim (khác → “tampered”, từ chối). Gói ngoài danh mục là “chưa xác minh”, chỉ cài sau khi người dùng xác nhận.
- Ghi vào thư mục tạm → kiểm tra lại trên đĩa → đổi tên nguyên tử. Lỗi giữa chừng không để lại module dở dang.

## 5. Phát triển module bên thứ ba

Vì gói không được chứa mã, bên thứ ba có thể cung cấp **dữ liệu cho runtime và bộ phân tích có sẵn**:

- **Ngôn ngữ OCR mới** (`type: "ocr-language"`, `runtime: "tesseract"`, `config.language` = mã Tesseract 3 chữ): sau khi cài, ngôn ngữ xuất hiện trong bảng OCR. Ví dụ đầy đủ: [examples/ocr-lang-fra.manifest.json](examples/ocr-lang-fra.manifest.json)

  ```bash
  # files/ chứa fra.traineddata (tessdata_fast, Apache-2.0)
  node scripts/make-pack.cjs --manifest docs/examples/ocr-lang-fra.manifest.json --files ./fra-files \
       --license LICENSE.txt --out ocr-lang-fra.t17model
  ```
  `make-pack` chạy đúng các bước kiểm tra như khi cài, nên gói lỗi bị phát hiện ngay khi đóng gói.
- **Model mới cho loại đã có** (ví dụ một face/object model MediaPipe khác): dùng cùng `type` + `runtime`, khai báo `dependencies: ["t17.runtime.mediapipe"]`; `role` của tệp phải trùng vai trò mà bộ phân tích dùng (`detector`, `landmarker`…).
- **Loại nhận diện hoặc runtime mới** (Feet, Animal Face, Scene, Segmentation, ONNX…) cần một bản cập nhật ứng dụng: thêm bộ phân tích vào worker, runtime vào `catalog.RUNTIMES`, mục vào `catalog.MODULES` (đang ở trạng thái Planned). Đây là chủ ý: mã chạy được luôn đến từ bản phát hành ứng dụng.

## 6. Model, runtime và giấy phép

| Module | Thành phần | Nguồn phát hành (HTTPS) | Giấy phép | Tải | Trên đĩa |
|---|---|---|---|---:|---:|
| t17.runtime.mediapipe 1.5.0 | `@mediapipe/tasks-vision` (WASM) | registry.npmjs.org | Apache-2.0 (+NOTICE) | 18.2 MB | 15.0 MB |
| t17.face-vision 1.0.0 | BlazeFace full-range, Face Landmarker float16 | storage.googleapis.com/mediapipe-models | Apache-2.0 | 4.6 MB | 4.6 MB |
| t17.runtime.tesseract 7.0.0 | tesseract.js + core SIMD-LSTM | registry.npmjs.org | Apache-2.0 | 16.7 MB | 3.9 MB |
| t17.ocr-lang.vie / .eng 4.1.0 | tessdata_fast | raw.githubusercontent.com/tesseract-ocr | Apache-2.0 | 0.5 / 3.9 MB | 0.5 / 3.9 MB |
| t17.text-vision 1.0.0 | cấu hình OCR (không có weights) | — | Apache-2.0 | 0 | 12 KB |
| t17.object-vision (tùy chọn) | EfficientDet-Lite0 (COCO 80 lớp) | storage.googleapis.com | Apache-2.0 | 6.9 MB | 6.9 MB |
| t17.hand-vision (tùy chọn) | Hand Landmarker | storage.googleapis.com | Apache-2.0 | 7.5 MB | 7.5 MB |
| t17.pose-vision (tùy chọn) | Pose Landmarker Lite | storage.googleapis.com | Apache-2.0 | 5.5 MB | 5.5 MB |

Runtime được tải từ gói npm chính thức (một tarball) rồi chỉ lấy đúng các tệp cần thiết, nên dung lượng tải lớn hơn dung lượng trên đĩa. Bản phát hành portable đã cài sẵn Core AI (28 MB) nên không cần tải gì.

## 7. Hạn chế đã biết

- Khuôn mặt rất nhỏ, quay nghiêng mạnh, bị che nhiều có thể bị bỏ sót (BlazeFace full-range + quét thêm 4 ô giúp với mặt nhỏ). Landmark ở mặt nghiêng/mặt rất nhỏ kém chính xác hơn.
- OCR tessdata_fast tốt với chữ in rõ; chữ viết tay, chữ uốn cong, chữ nghệ thuật, chữ rất nhỏ hoặc mờ cho kết quả kém. Đôi khi mất dấu (ví dụ “Mã” → “Ma”); có thể sửa tay trong bảng.
- Object / Hand / Pose chỉ có khung bao + điểm khớp, không có mask chính xác.
- “Hide Text” chỉ che bằng màu xung quanh, không phục hồi nền.
- Bảo vệ khuôn mặt dựng thêm một lần cùng phong cách với cấu hình dịu hơn → thời gian dựng ảnh có mặt tăng gần gấp đôi.
- Sketch Focus nhận vùng nhận diện qua Convert to Selection; chế độ bảo vệ mặt/chữ tự động hiện áp dụng cho Studio (và khi xuất từ Studio).
- Chi tiết khuôn mặt: chỉ có khi model tìm được đủ 478 điểm (mặt rất nhỏ, dưới ~40 px, hoặc quay nghiêng gần 90° thì không có). Pitch (ngẩng/cúi) kém chính xác hơn Yaw/Roll; nét mặt là điểm số hình học của model, có thể sai với mặt bị che, đeo kính râm, khẩu trang hoặc ảnh vẽ. Vùng trán/má/cằm là đa giác suy ra từ điểm mốc (không có tóc, tai, cổ).
- Person Segmentation: model “selfie” nên kém với người rất nhỏ hoặc đám đông; Animal Vision chỉ có mask cho 6 loài của DeepLab-v3; Magic Select chậm trên CPU (vài giây mỗi nét), GPU chưa được kiểm chứng nên đang tắt cho module này.
- RAM: nạp Face + OCR làm ứng dụng tăng khoảng 200–370 MB trong lúc chạy (xem báo cáo); được trả lại khi runtime dừng.

## 8. Kiểm thử

- `npm test` — kiểm tra gói/ZIP độc hại, cài/tắt/bật/gỡ/cài lại, phụ thuộc dùng chung, Classic Only, portable, mô hình Semantic Scene, compositing, và **OCR thật** bằng model trong `.cache/packs` (CI chạy `npm run packs` trước).
- `tests/face-detail.test.cjs` — bộ phận, hướng đầu (xoay/lật điểm mốc), nhắm một mắt, mức bảo vệ theo bộ phận, sửa tay giữ qua Phân tích lại, trên 478 điểm mốc thật của ảnh mẫu (`tests/fixtures/face-astronaut.json`).
- `npm run vision:smoke` — chạy ứng dụng Electron thật với model thật: 16 kiểm thử bắt buộc + 6 kiểm thử Chi tiết khuôn mặt (F1–F6: xoay ảnh 20°, ảnh nén giả quay đầu, che một mắt, kéo điểm trên overlay, tách bộ phận, mức bảo vệ theo bộ phận) + đo dung lượng/RAM/thời gian, ghi [VISION_REPORT.md](VISION_REPORT.md). Ảnh mẫu lấy từ thư mục `skimage/data` trong gói wheel scikit-image (không commit vào repo).
