# OCR tiếng Việt v0.10 — chữ viết tay, xem lại & sửa chữ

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

1. Bản phát hành có thư mục `model-packs/` cạnh thư mục app, trong đó có `t17.runtime.onnx-1.22.0.t17model`,
   `t17.handwriting-vi-1.0.0.t17model`, `t17.ocr-lexicon.vie-1.0.0.t17model`.
2. Cài đặt → AI Module Manager → **Install** ở thẻ *Handwriting OCR tiếng Việt*: app tự lấy gói trong
   `model-packs/` (kiểm tra SHA-256 với danh mục) và cài luôn ONNX Runtime. Nếu không thấy thư mục đó: *Install from
   Local File…* và chọn tệp `.t17model`. ONNX Runtime và Từ điển cũng tải được từ nguồn gốc (npm, GitHub) khi có mạng.
3. Disable giải phóng RAM, Uninstall xóa hẳn tệp model. Không cài gói này thì OCR vẫn chạy như cũ bằng Tesseract.

Model VietOCR không có bản ONNX chính thức nên T17 tự chuyển đổi (`scripts/vietocr/`, cách làm và SHA-256 của trọng
số gốc ghi trong README ở đó) và phát hành dạng tệp; vì vậy trong danh mục, gói này chỉ cài từ tệp.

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
- Chữ trên hình vẽ (tên đường, mã tủ) chỉ đọc được khi thành dòng ngang; chữ dọc, chữ xoay chưa đọc.
- VietOCR chậm hơn Tesseract: đo trên máy 4 nhân 2,1 GHz là 0,5–2 giây mỗi dòng (WebAssembly 3 luồng), trang ghi
  chú 12 dòng khoảng 14 giây; Tesseract chữ in dưới 1 giây. RAM của app tăng khoảng 170 MB khi worker chữ viết tay
  đang nạp model, trả lại khi Disable hoặc sau 90 giây không dùng.
- Để chạy nhiều luồng, app bật SharedArrayBuffer cho cửa sổ của chính nó (cửa sổ chỉ nạp tệp của app và gói model đã
  kiểm SHA-256, mạng bị chặn).
- VietOCR không trả vị trí từng từ: khung từ được ước lượng theo vị trí ký tự trên dòng (đủ cho lớp chữ PDF và
  tô sáng, không chính xác tới từng pixel).
- Không gộp tự động hai bộ máy, không tự huấn luyện model mới.
