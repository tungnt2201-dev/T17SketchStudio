# OCR upgrade — kiểm thử end-to-end trong app Electron

Chạy bằng `scripts/ocr-smoke.cjs` (Electron 33.4.11, xvfb, CPU 4 nhân: Intel(R) Xeon(R) Processor @ 2.10GHz). Kết quả: **20/20**.

| # | Kiểm tra | Kết quả | Chi tiết |
|---|---|---|---|
| 1 | Chế độ Viết tay + Tự động chọn VietOCR (gói tùy chọn, chạy offline trong worker) | PASS | Chữ viết tay tiếng Việt · VietOCR 1.0.0 · 10 dòng · 15.1 s |
| 2 | Độ chính xác trên trang chữ viết tay (render, nét run + méo) | PASS | CER 6.2% |
| 3 | Báo tiến độ theo dòng trong khi chạy | PASS | 10 cập nhật, cuối: OCR · Chữ viết tay tiếng Việt · VietOCR · dòng 10/10 |
| 4 | Bộ nhớ khi chạy chữ viết tay | PASS | toàn app 772 MB lúc chờ → 942 MB ngay sau OCR (gồm worker ONNX) |
| 5 | Enter xác nhận dòng và nhảy sang dòng sau | PASS | {"s0":"confirmed","focus":"1"} |
| 6 | Sửa chữ / dấu trực tiếp, trạng thái "đã sửa" | PASS | edited |
| 7 | Ô phóng to dòng đang sửa (crop từ bản scan) | PASS | Dòng 2/10 · tin cậy 92% |
| 8 | Nhận dạng lại vẫn giữ dòng đã sửa / đã xác nhận | PASS | {"kept":2,"orphans":0} |
| 9 | So sánh với Tesseract: hiện bản đọc thứ 2 từng dòng, không tự gộp | PASS | 10 dòng có bản đọc khác · 11 gợi ý trên màn hình · chữ giữ nguyên: true |
| 10 | Bấm gợi ý của bộ máy kia để dùng bản đó | PASS | Biên bản kháo sắt tuyến cáp ngày 18/12 |
| 11 | Lưu .txt (UTF-8, NFC) có chữ đã sửa | PASS | hand_patrickhand_messy_notes_scan.txt |
| 12 | Lưu .json chuẩn: vị trí, chữ, độ tin cậy, bộ máy + phiên bản, trạng thái | PASS | 10 dòng · t17.handwriting-vi@1.0.0 |
| 13 | Tùy chọn chỉ xuất dòng đã xác nhận / sửa | PASS | 2 dòng |
| 14 | PDF tìm kiếm được chứa chữ đã duyệt (pdftotext / Poppler) | PASS | 61 KB |
| 15 | Dừng OCR giữa chừng | PASS | {"ocr":false,"busy":false} |
| 16 | Chạy lại sau khi dừng (worker khởi động lại) | PASS | 10 dòng · CER 0.2% · 22.0 s |
| 17 | Chế độ Tài liệu + Tự động chọn Tesseract (chữ in), có sửa dấu tiếng Việt + từ điển | PASS | CER 2.1% · 1.8 s |
| 18 | Tắt module chữ viết tay: Tự động dùng Tesseract; chọn VietOCR thì báo cách cài | PASS | tesseract · OCR: Chưa cài hoặc chưa bật module "Handwriting OCR tiếng Việt (VietOCR)". Mở Cài đặt → AI Module Manager → Install (gói |
| 19 | Không có lỗi JavaScript | PASS |  |
| 20 | Không có request mạng nào từ cửa sổ app (offline) | PASS | {"blocked":0,"other":0,"urls":[]} |

## Thời gian và độ chính xác trong app

| Trang | Bộ máy | Dòng | Thời gian OCR | CER |
|---|---|---|---|---|
| hand_patrickhand_messy_notes.png | vietocr | 10 | 13.3 s (1.33 s/dòng) | 6.2% |
| hand_mali_clean_work.png | vietocr | 10 | 19.9 s (1.99 s/dòng) | 0.2% |
| print_bevietnam_clean_letter.png | tesseract | 10 | 0.7 s (0.07 s/dòng) | 2.1% |
| ảnh thật 1 | vietocr | 12 | 14.0 s (1.16 s/dòng) | 51.5% |
| ảnh thật 2 | vietocr | 11 | 13.2 s (1.20 s/dòng) | 52.4% |
| ảnh thật 3 | vietocr | 4 | 3.6 s (0.91 s/dòng) | 37.6% |
| ảnh thật 4 | vietocr | 5 | 4.9 s (0.98 s/dòng) | 41.2% |
| ảnh thật 5 | vietocr | 4 | 3.4 s (0.85 s/dòng) | 60.3% |
| ảnh thật 6 | vietocr | 6 | 3.1 s (0.52 s/dòng) | 74.6% |
| ảnh thật 7 | vietocr | 4 | 1.2 s (0.30 s/dòng) | 78.9% |
| ảnh thật 8 | vietocr | 6 | 3.2 s (0.53 s/dòng) | 41.2% |

"Ảnh thật" = khối ghi chú cắt từ ảnh chụp sổ tay của người dùng (ảnh chụp màn hình độ phân giải thấp), chữ đúng do người dùng xác nhận; ảnh không nằm trong repo.
