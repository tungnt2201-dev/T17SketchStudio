# OCR upgrade — kiểm thử end-to-end trong app Electron

Chạy bằng `scripts/ocr-smoke.cjs` (Electron 33.4.11, xvfb, CPU 4 nhân: Intel(R) Xeon(R) Processor @ 2.30GHz). Kết quả: **24/24**.

| # | Kiểm tra | Kết quả | Chi tiết |
|---|---|---|---|
| 1 | Chế độ Viết tay + Tự động chọn VietOCR (gói tùy chọn, chạy offline trong worker) | PASS | Chữ viết tay tiếng Việt · VietOCR 1.0.0 · 10 dòng · 14.0 s |
| 2 | Độ chính xác trên trang chữ viết tay (render, nét run + méo) | PASS | CER 6.2% |
| 3 | Báo tiến độ theo dòng trong khi chạy | PASS | 10 cập nhật, cuối: OCR · Chữ viết tay tiếng Việt · VietOCR · dòng 10/10 |
| 4 | Bộ nhớ khi chạy chữ viết tay | PASS | toàn app 770 MB lúc chờ → 909 MB ngay sau OCR (gồm worker ONNX) |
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
| 16 | Chạy lại sau khi dừng (worker khởi động lại) | PASS | 10 dòng · CER 0.2% · 18.3 s |
| 17 | Chế độ Tài liệu + Tự động chọn Tesseract (chữ in), có sửa dấu tiếng Việt + từ điển | PASS | CER 2.1% · 1.6 s |
| 18 | Tắt module chữ viết tay: Tự động dùng Tesseract; chọn VietOCR thì báo cách cài | PASS | tesseract · OCR: Chưa cài hoặc chưa bật module "Handwriting OCR tiếng Việt (VietOCR)". Mở Cài đặt → AI Module Manager → Install (app |
| 19 | Cài SenOCR-Vi (runtime native + model ~0,9 GB) từ tệp .t17model, khớp danh mục | PASS | t17.runtime.onnx-native@1.31.1, t17.handwriting-vl@1.0.0 · 5.2 s |
| 20 | Tự động chọn SenOCR-Vi khi đã cài (chế độ Viết tay), chạy trong tiến trình riêng, có tiến độ | PASS | Chữ viết tay tiếng Việt · SenOCR-Vi · 10 dòng · CER 8.5% · 26.0 s · 10 cập nhật tiến độ · network.mojom.NetworkService 66 MB, node.mojom.NodeService 1648 MB · app 4200 MB |
| 21 | So sánh 3 bộ máy: VietOCR + Tesseract thành gợi ý từng dòng, không tự gộp | PASS | {"by":{"senocr":2,"vietocr":9,"tesseract":9},"engine":"senocr","compared":["vietocr","tesseract"]} |
| 22 | Dừng SenOCR giữa chừng (tắt tiến trình), chạy lại được | PASS | Đã dừng OCR · 10 dòng · CER 0.0% · 54.0 s (gồm nạp lại model) |
| 23 | Không có lỗi JavaScript | PASS |  |
| 24 | Không có request mạng nào từ cửa sổ app (offline) | PASS | {"blocked":0,"other":0,"urls":[]} |

## Thời gian và độ chính xác trong app

| Trang | Bộ máy | Dòng | Thời gian OCR | CER |
|---|---|---|---|---|
| hand_patrickhand_messy_notes.png | vietocr | 10 | 12.0 s (1.20 s/dòng) | 6.2% |
| hand_mali_clean_work.png | vietocr | 10 | 16.5 s (1.65 s/dòng) | 0.2% |
| print_bevietnam_clean_letter.png | tesseract | 10 | 0.6 s (0.06 s/dòng) | 2.1% |
| hand_patrickhand_messy_notes.png | senocr | 10 | 20.5 s (2.05 s/dòng) | 8.5% |
| hand_mali_clean_work.png | senocr | 10 | 49.1 s (4.91 s/dòng) | 0.0% |
