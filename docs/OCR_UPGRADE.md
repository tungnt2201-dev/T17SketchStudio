# OCR tiếng Việt v0.14.0 — chữ viết tay, xem lại & sửa chữ

Giai đoạn C của [OCR_UPGRADE_ASSESSMENT.md](OCR_UPGRADE_ASSESSMENT.md) (phương án P0 đã được duyệt).
Tất cả chạy trên máy, không gửi ảnh hay chữ lên mạng.

## Có gì mới

| Phần | Mô tả |
|---|---|
| Bộ máy chữ viết tay | Gói tùy chọn **Handwriting OCR tiếng Việt (VietOCR)**: mạng VGG + Transformer của dự án VietOCR (pbcquoc, Apache-2.0), chuyển sang ONNX và nén trọng số int8 (40 MB, gói 33 MB). Chạy bằng gói **ONNX Runtime Web** (MIT, 10,7 MB) trong Web Worker. |
| Tìm dòng chữ | `vision/ocr-prep.js`: chuẩn hóa nền, tách dòng theo dải ngang, bỏ nét vẽ / đường kẻ dài, cắt riêng từng dòng (chỉ lấy mực của dòng đó). Dòng dài hơn cửa sổ 512 px của model được cắt ở khoảng trắng rồi nối lại. |
| Sửa dấu tiếng Việt | `vision/vi-text.js`: chỉ sửa âm tiết **không thể có** trong tiếng Việt (ví dụ `nguời` → `người`, `đuờng` → `đường`, `O1` → `01`); từ viết tắt (ODF, HNI, TCT), từ nước ngoài và số có đơn vị (85m, 30cm) giữ nguyên. Bản máy đọc gốc luôn được giữ để hoàn tác. Gói tùy chọn **Từ điển tiếng Việt cho OCR** (7.300 từ, Apache-2.0) giúp chọn đúng khi có nhiều khả năng. |
| Chọn bộ máy | Smart Scan → OCR → *Bộ máy OCR*: Tự động (chế độ Viết tay / Bản vẽ kỹ thuật → VietOCR nếu đã cài; còn lại → Tesseract), Chữ in · Tesseract, Chữ viết tay · VietOCR. |
| Xem lại & sửa | Ô phóng to dòng đang sửa (từ tin cậy thấp có khung cam), cờ tin cậy thấp, nút *Dòng cần xem kế tiếp* (phím N), Enter = xác nhận và sang dòng sau, ✓ xác nhận, ↺ bỏ phần tự sửa dấu, lọc *chỉ dòng cần xem lại*, *Xác nhận tất cả*. |
| So sánh 2 bộ máy | Chạy thêm bộ máy còn lại: bản đọc khác hiện ngay dưới dòng, bấm để dùng. **Không bao giờ tự gộp.** |
| Giữ chỗ đã sửa | Nhận dạng lại (đổi chế độ, đổi bộ máy) vẫn giữ các dòng đã sửa / xác nhận (ghép theo vị trí). Dòng đã sửa mà lần mới không còn thấy được giữ lại với nhãn *giữ lại*. |
| Dữ liệu chuẩn | `t17.ocr/1` (`scan/ocr-doc.js`): mỗi dòng có vị trí, chữ, bản gốc, độ tin cậy dòng và từng từ, trạng thái `auto` / `edited` / `confirmed`; cả trang có bộ máy, module, phiên bản model, từ điển. |
| Xuất | `.txt` (UTF-8, NFC), `.json` (toàn bộ dữ liệu chuẩn), PDF tìm kiếm được dùng chữ đã duyệt. Tùy chọn *chỉ dòng đã xác nhận / sửa*. |
| Hủy, tiến độ | Thanh trạng thái báo *dòng i/n*; nút *Dừng OCR* dừng worker ngay (giải phóng RAM). |

## Cài gói chữ viết tay

1. Cài đặt → AI Module Manager → **Install** ở thẻ *Handwriting OCR tiếng Việt*. Khi có mạng, app tải 3 tệp model
   (~40 MB) từ nhánh `model-packs` của repo T17SketchStudio trên GitHub, ghim theo commit và kiểm SHA-256 với danh mục,
   rồi cài luôn ONNX Runtime (npm) làm phụ thuộc. Sau khi cài, mọi thứ chạy offline.
2. Không có mạng: bản phát hành có thư mục `model-packs/` cạnh app (`t17.runtime.onnx-1.22.0.t17model`,
   `t17.handwriting-vi-1.0.0.t17model`, `t17.ocr-lexicon.vie-1.0.0.t17model`); bấm Install thì app lấy gói ở đó trước,
   hoặc *Install from Local File…* và chọn tệp `.t17model`.
3. Disable giải phóng RAM, Uninstall xóa hẳn tệp model. Không cài gói này thì OCR vẫn chạy như cũ bằng Tesseract.

Model VietOCR không có bản ONNX chính thức nên T17 tự chuyển đổi (`scripts/vietocr/`, cách làm và SHA-256 của trọng
số gốc ghi trong README ở đó). Bản đã chuyển đổi được đặt ở nhánh `model-packs` (không nằm trong lịch sử nhánh
`main`, nên clone mã nguồn không nặng thêm).

## v0.14.0: bộ máy thứ ba SenOCR-Vi (gói tùy chọn ~0,9 GB)

**SenOCR-Vi** (VietAlphaLabs, Apache-2.0) là bản tinh chỉnh tiếng Việt của PaddleOCR-VL-1.6 (model thị giác–ngôn
ngữ 0,9 tỉ tham số). T17 chuyển nó sang ONNX int8 (`scripts/senocr/`, giữ đủ dấu tiếng Việt) và cho đọc **từng
vùng dòng** do bộ tìm dòng của app tách ra (đọc cả trang có hình vẽ thì model bịa chữ, đọc từng dòng thì tốt).

| Đo (CER, càng thấp càng tốt) | VietOCR (v0.11.1) | **SenOCR-Vi** | ScanRead.ai (dịch vụ mạng) |
|---|---|---|---|
| 8 khối ghi chú thật (cắt sẵn) | 42,8% | **25,0%** | — |
| 8 ảnh thật nguyên trang (94 dòng) | 43,8% | **28,1%** | — |
| 13 dòng ảnh "HNI 0004" | 45,4% | **33,3%** | 34,5% |
| Ảnh "Đây là bản viết tay" | "Đây là ban việt tay" | "Đây là bạn viết tay" | — |
| Trang mẫu tổng hợp (font viết tay) | **6,2%** | 8,5% | — |

- Cài: AI Module Manager → **SenOCR-Vi** → Install. App tải 3 tệp model (~918 MB, chia phần 90 MB trên nhánh
  `model-packs`, kiểm SHA-256 từng phần và cả tệp) và runtime **ONNX Runtime native** (gói npm onnxruntime-node
  1.31.1, MIT, tải 115 MB, giữ lại 65 MB cho Windows x64). Bản EXE không nặng thêm.
- Chạy: trong **tiến trình riêng** (utility process của Electron, không có cửa sổ, không dùng mạng), vì bản
  WebAssembly chậm ~25 lần với model này. Nạp model ~3 giây, mỗi dòng 1–3 giây trên CPU 4 nhân, trang 10 dòng
  ~25 giây. RAM tiến trình này ~1,6 GB khi đang nạp model; tự tắt sau 3 phút không dùng, khi bấm Dừng OCR hoặc khi
  Disable/Uninstall.
- Tự động: chế độ Viết tay / Bản vẽ kỹ thuật dùng SenOCR-Vi nếu đã cài, nếu không thì VietOCR, nếu không nữa thì
  Tesseract. Chọn tay được cả 3 trong *Bộ máy OCR*.
- **So sánh** chạy mọi bộ máy còn lại đã cài: bản đọc khác của VietOCR và Tesseract hiện dưới từng dòng, bấm để
  dùng. Vẫn **không tự gộp**.
- Hệ điều hành: Windows x64 và Linux x64 (gói runtime có thư viện native theo từng nền tảng, đều ghim SHA-256;
  app không cài thư viện native nào không có trong danh mục).
- Giới hạn: SenOCR-Vi đọc ra nhiều chữ thừa hơn VietOCR ở nét vẽ (773 so với 409 ký tự trên 8 trang): vẫn phải
  xem lại. Ký hiệu kỹ thuật và bảng kẻ ô chưa tốt. Gói lớn nên không nằm trong `model-packs/` của bản phát hành;
  gói offline dựng bằng `node scripts/build-packs.cjs --modules t17.runtime.onnx-native,t17.handwriting-vl --platform win-x64`.

## v0.11.1: đọc cả trang ảnh chụp (P1)

- Tìm dòng theo **cột** (cắt XY theo khoảng trắng dọc), đọc hết cột trái rồi mới sang cột phải.
- **Nhãn cạnh nét vẽ** (tên đường, mã tủ) được tách khỏi nét vẽ và khỏi dòng bên cạnh, thành dòng riêng.
- **Chữ viết dọc** (xoay 90°): tìm lại trong toạ độ xoay, thử cả hai chiều xoay và giữ chiều đọc tin cậy hơn; dưới
  60% tin cậy thì bỏ (tránh đọc nhầm nét vẽ thành chữ).
- **Dòng viết nghiêng** (±3°): đo góc nghiêng của từng cột, gom dòng theo góc đó và nắn thẳng ảnh dòng trước khi đọc.
- **Chữ viết to** (nét móc dài của Đ, l, y, g): nhận ra trang chữ to, đoán lại cỡ chữ theo lượng mực để các nét móc
  không bị coi là nét vẽ, và cắt bớt nét móc khi đưa dòng vào model. Ví dụ "Đây là bản viết tay": trước đọc
  "rhbm rief" (khung chỉ bao giữa dòng), nay "Đây là ban việt tay".
- **Ảnh chỉ có một dòng** (rộng ≥ 6 lần cao, cao ≤ 400 px): đọc nguyên dòng, không qua bước tách dòng.
- **Bớt chữ bịa**: VietOCR hay bịa chữ ("CONTRACTION", tên người, dãy số) trên mảnh trắng hoặc nét vẽ. Bỏ lề trắng
  hai đầu dòng và mảnh gần như không có mực; bỏ dòng có độ tin cậy dưới 40%.
- **Tự động chọn bộ máy**: ở chế độ "Tự động", nếu Tesseract đọc không chắc (tin cậy trung bình < 70% hoặc ≥ 40% số
  dòng thấp) thì app tự đọc lại bằng VietOCR (bản Tesseract giữ làm bản đọc khác); chưa cài gói thì nhắc cài.
- Duyệt OCR: phím ↑ / ↓ chuyển dòng trước / sau (khi ô sửa chỉ có một dòng).

So với ScanRead.ai (dịch vụ trên mạng, không công bố model) trên cùng 13 dòng của ảnh "HNI 0004": ScanRead CER 34,5%
(11/13 dòng), VietOCR trong app v0.10.0 45,4% (7/13). Khoảng cách còn lại nằm ở model đọc cả trang; xem đề xuất
PaddleOCR-VL offline trong OCR_UPGRADE_ASSESSMENT.md §9.

| Đo trên 8 ảnh thật nguyên trang (94 dòng, gồm cả nhãn trên hình vẽ; không tính chỗ còn "(?)") | Trước (v0.10.0) | v0.10.2 |
|---|---|---|
| CER cả trang (không phụ thuộc thứ tự dòng) | 54,8% | **43,8%** |
| Số dòng đọc ra khớp được | 39 / 94 | **58 / 94** |
| Chữ thừa (đọc bậy ở nét vẽ, mảnh trắng) | 588 ký tự | 409 |
| Khối ghi chú (8 khối cắt sẵn) | 48,9% | **42,8%** |
| Mẫu tổng hợp (36 trang) | 2,1% | **1,5%**; khung dòng tìm đủ 100%, đúng 99,7% (IoU trung bình 0,84) |

## Đo được (benchmark, không phải PDF)

| Bộ dữ liệu | v0.9 (Tesseract, như cũ) | v0.10 Tesseract + sửa dấu + từ điển | v0.10 VietOCR (+ sửa dấu + từ điển) |
|---|---|---|---|
| 8 ảnh thật của anh (khối ghi chú, sau Smart Scan Viết tay) | CER 66,5% | 67,9% (theo dòng) | **48,9%** |
| 180 trang tổng hợp (9 font in / viết tay / viết liền, 4 kiểu) | CER 6,9% | 6,6% | **≈2%** (PoC fp32 2,0%) |

Chi tiết và cách đo: [OCR_UPGRADE_ASSESSMENT.md](OCR_UPGRADE_ASSESSMENT.md); kiểm thử trong app: [OCR_E2E.md](OCR_E2E.md).
Ảnh thật của người dùng chỉ dùng trên máy đo, không đưa vào repo.

## Giới hạn (nói thật)

- Trên ảnh chụp thật độ phân giải thấp, VietOCR vẫn sai khoảng một nửa số ký tự: bắt buộc xem lại. Ảnh gốc
  độ phân giải đầy đủ (không phải ảnh chụp màn hình) sẽ tốt hơn rõ.
- Chữ trên hình vẽ đọc được khi thành dòng ngang, dọc (90°) hoặc nghiêng nhẹ (≤3°); chữ xoay góc khác chưa đọc.
- Ký hiệu kỹ thuật Ø, ×, ±, ° không có trong bảng chữ của VietOCR: sẽ bị đọc thành chữ gần giống, cần sửa tay.
- Bảng có kẻ ô chưa tách theo ô: mỗi hàng được đọc như một dòng.
- VietOCR chậm hơn Tesseract: đo trên máy 4 nhân 2,1 GHz là 0,5–2 giây mỗi dòng (WebAssembly 3 luồng), trang ghi
  chú 12 dòng khoảng 14 giây; Tesseract chữ in dưới 1 giây. RAM của app tăng khoảng 170 MB khi worker chữ viết tay
  đang nạp model, trả lại khi Disable hoặc sau 90 giây không dùng.
- Để chạy nhiều luồng, app bật SharedArrayBuffer cho cửa sổ của chính nó (cửa sổ chỉ nạp tệp của app và gói model đã
  kiểm SHA-256, mạng bị chặn).
- VietOCR không trả vị trí từng từ: khung từ được ước lượng theo vị trí ký tự trên dòng (đủ cho lớp chữ PDF và
  tô sáng, không chính xác tới từng pixel).
- Không gộp tự động hai bộ máy, không tự huấn luyện model mới.
