# T17 Smart Scan (app v0.8.0 · lõi scan 1.0.0)

Smart Scan biến ảnh chụp tài liệu, giấy viết tay, sổ tay, vở ô ly và bản vẽ phác thảo thành bản scan rõ nét.
Mở bằng nút **Smart Scan** trên thanh công cụ, menu *Xem → Chế độ Smart Scan* hoặc phím **F4**.

Mọi xử lý chạy trên máy: thuật toán xử lý ảnh viết bằng JavaScript chạy trong luồng nền (Web Worker), OCR dùng
module **Text & Number Vision** (Tesseract) của Semantic Vision đã cài sẵn. Không có tài liệu, ảnh hay chữ nào
được gửi lên Internet (cửa sổ app bị chặn toàn bộ request mạng, xem `electron/vision-main.cjs`).

## Chức năng

| Yêu cầu | Cách làm trong Smart Scan |
|---|---|
| Tự nhận diện mép giấy, crop, chỉnh nghiêng, phối cảnh | Tách giấy khỏi nền bàn (độ sáng − độ bão hòa, và màu khác với mép ảnh), bao lồi + tứ giác diện tích lớn nhất, rồi bám mép giấy ở độ phân giải cao (sai số ≤ 0,25% kích thước ảnh trên bộ test). Nắn phẳng bằng homography; tỉ lệ thật của tờ giấy được tính theo mô hình camera, tự khớp A4 / Letter. Chỉnh nghiêng theo dòng chữ / dòng kẻ (projection profile, ±8°). |
| Khử bóng, ánh sáng không đều, nếp gấp, nhiễu, vết bẩn | Ước lượng "nền giấy" bằng phép đóng hình thái + làm mờ, rồi chia ảnh cho nền (bóng tay, quầng tối, ánh đèn lệch). Lượt thứ hai ở bán kính nhỏ để xóa nếp gấp. Vùng tối lớn (ảnh, hình tô kín) được nhận là nội dung, không bị tẩy trắng. Khử nhiễu giữ biên, làm trắng nền, xóa đốm bẩn nhỏ (nhưng giữ dấu tiếng Việt, chấm chữ i, dấu câu). |
| Làm rõ chữ viết tay, nét bút, đường kẻ; giữ nội dung gốc | Kéo nét mực nhạt lên (gamma), làm sắc, giữ màu mực (xanh, tím, đỏ). Không có bước nào "vẽ thêm" nội dung. |
| Nhận diện và tùy chọn xóa nền chấm, ô ly, kẻ ngang | Tìm dòng kẻ chạy suốt trang, đều nhau và nhạt (theo hàng và cột), phân loại: kẻ ngang (có lề), ô ly (4 dòng trong mỗi ô), lưới ô vuông, giấy chấm. Khi xóa: chỉ những điểm thuộc dòng kẻ (giữ được qua phép mở dài theo hướng dòng kẻ, và không đậm hơn dòng kẻ) bị xóa; nét bút đè lên dòng kẻ hoặc cắt ngang dòng kẻ được giữ và nối liền lại. |
| 6 chế độ | **Document**, **Handwriting**, **Technical Sketch**, **Blueprint**, **Black & White**, **Preserve Original Ink** (bảng dưới). |
| OCR, sửa kết quả, PDF tìm kiếm được | OCR offline tiếng Việt + tiếng Anh trên bản scan; danh sách dòng chữ sửa trực tiếp; PDF có lớp chữ ẩn đặt đúng vị trí từng từ (tìm, chọn, sao chép được). |
| Chỉnh tay | Sửa 4 góc giấy (kính lúp khi kéo), cắt khung, xoay 90° và xoay tinh chỉnh, cọ **Khôi phục** nét gốc, **Tẩy**, **Lasso** (bảo vệ / tẩy / khôi phục), **Vùng bảo vệ** hình chữ nhật, và nút tự bảo vệ ảnh chân dung bằng Semantic Vision (Human Face Vision). |
| Hàng loạt, trước/sau, xuất PNG / JPG / PDF | "Xuất tất cả ảnh" xử lý mọi ảnh đang mở (mỗi ảnh tự tìm mép giấy); PDF hàng loạt là một tệp nhiều trang. Xem trước/sau bằng thanh kéo. |
| Không phá hủy, lưu preset và cấu hình | Ảnh gốc không bao giờ bị sửa. Mỗi ảnh có một "job" (khung giấy, xoay, cắt, chế độ, thông số, các thao tác chỉnh tay dạng vector) được lưu trên máy theo mã SHA-256 của ảnh và dựng lại từ ảnh gốc ở độ phân giải xuất. Preset riêng, preset mặc định cho ảnh mới, xuất/nhập cấu hình `.json`. |

### Các chế độ

| Chế độ | Dùng cho | Đầu ra |
|---|---|---|
| Document | Văn bản in, hóa đơn, giấy tờ | Nền trắng, chữ đen sắc, giữ màu con dấu và chữ ký |
| Handwriting | Vở, sổ tay, ghi chú | Làm đậm nét bút, giữ màu mực, tự xóa dòng kẻ / ô ly |
| Technical Sketch | Bản vẽ kỹ thuật, phác thảo bút chì | Ảnh xám, giữ nét chì mảnh, đường tâm, đường kích thước, xóa lưới |
| Blueprint | Bản vẽ xanh | Nét trắng trên nền xanh; ảnh chụp blueprint thật (nền tối) được đảo và làm sạch |
| Black & White | In, fax, lưu trữ | Nhị phân hóa thích nghi (Sauvola), PDF 1-bit rất nhẹ |
| Preserve Original Ink | Tài liệu cần giữ "chất" gốc | Chỉ nắn giấy và cân sáng; giữ màu mực, độ đậm nhạt, nền giấy |

## Phím tắt (trong Smart Scan)

V di chuyển · K sửa 4 góc · X cắt (Enter áp dụng) · B cọ khôi phục · E tẩy · L lasso · P vùng bảo vệ · [ ] cỡ cọ ·
R / Shift+R xoay 90° · C trước/sau · O ảnh gốc · T hiện/ẩn khung chữ OCR · Delete bỏ thao tác chỉnh tay cuối ·
Ctrl+Z / Ctrl+Y hoàn tác / làm lại · 0 vừa khung · 1 100% · ← → ảnh trước / sau · Ctrl+S xuất.

## Kiến trúc

| Tệp | Vai trò |
|---|---|
| `scan/scan-core.js` | Lõi xử lý ảnh (thuần JS, không phụ thuộc, chạy trong worker và trong Node để test) |
| `scan/scan-worker.js` | Web Worker giữ ảnh nguồn và cache theo tầng (hình học + ánh sáng được dùng lại khi chỉ kéo thanh trượt nét/màu) |
| `scan/scan-pdf.js` | Bộ ghi PDF: ảnh JPEG / Flate 8-bit / 1-bit, lớp chữ OCR bằng font Type 3 + ToUnicode (tiếng Việt, mọi ký tự Unicode) |
| `scan/scan-ui.js`, `scan/scan-ui.css` | Giao diện chế độ Smart Scan (vùng xem, công cụ, bảng điều khiển) |
| `vision/vision-engine.js` (dùng lại) | OCR (`t17.text-vision`) và nhận diện khuôn mặt (`t17.face-vision`) chạy cục bộ |

Vì sao không dùng OpenCV.js: bản build OpenCV.js nặng khoảng 8–10 MB, phải nạp vào cả luồng giao diện lẫn worker,
và chỉ một phần nhỏ (phép mở/đóng hình thái, homography, ngưỡng thích nghi) được dùng tới. Các phép đó được viết
lại gọn trong `scan-core.js` (bộ lọc max/min van Herk O(1), ảnh tích phân cho Sauvola, giải hệ 8×8 cho homography),
nên Smart Scan không thêm dung lượng đáng kể vào EXE và chạy được cả khi chưa cài model nào (OCR thì cần module
Text & Number Vision).

## Kiểm thử

- `npm test` gồm `tests/scan.test.cjs`: 19 test trên ảnh **viết tay** (vở ô ly mực tím, giấy kẻ ngang bút bi) và
  **bản vẽ kỹ thuật** (lưới 5 mm, giấy chấm, blueprint) cùng một giấy tờ in tiếng Việt. Mỗi trang sạch được "chụp"
  giả lập (bàn gỗ, góc xiên theo mô hình camera, bóng, nếp gấp, nhiễu) rồi so với trang gốc: góc giấy, giữ nét, đúng
  nét, nền kẻ còn sót, màu mực, màu con dấu, chế độ đen trắng, chỉnh tay, xoay/cắt, nghiêng, tỉ lệ A4, PDF.
- `node scripts/make-scan-fixtures.cjs` tạo lại các trang test (font viết tay Caveat / Patrick Hand, giấy phép OFL,
  tải một lần vào `.cache/fonts`, không đưa vào repo).
- `node scripts/scan-report.cjs --out docs/SMART_SCAN_REPORT.md`: bảng chất lượng ([SMART_SCAN_REPORT.md](SMART_SCAN_REPORT.md)).
- `xvfb-run -a node scripts/scan-smoke.cjs --report docs/SMART_SCAN_E2E.md`: chạy app Electron thật (chuột, bàn phím,
  worker, OCR Tesseract thật nếu đã `npm run packs`, xuất PNG/JPG/PDF hàng loạt, kiểm tra PDF bằng `pdftotext`) —
  [SMART_SCAN_E2E.md](SMART_SCAN_E2E.md).

## Giới hạn đã biết

- Giấy cong mạnh (gáy sổ dày, trang cuộn) chỉ được nắn phẳng theo 4 góc; chưa có "dewarp" theo đường cong dòng chữ.
- Nếu giấy và mặt bàn cùng màu, cùng độ sáng thì mép giấy có thể không chắc chắn: app báo độ tin cậy thấp, dùng cả
  ảnh, và hiện khung đề xuất màu vàng để kéo 4 góc bằng tay.
- Bút cùng màu và cùng độ nhạt với dòng kẻ, viết nằm đúng trên dòng kẻ một đoạn dài, có thể bị xóa theo dòng kẻ:
  dùng cọ Khôi phục hoặc lasso Khôi phục cho chỗ đó, hoặc chọn "Giữ nguyên nền giấy".
- Bộ test dùng ảnh chụp mô phỏng; nên thử thêm với ảnh chụp thật của bạn (hướng dẫn thử trong tài liệu kèm theo).
