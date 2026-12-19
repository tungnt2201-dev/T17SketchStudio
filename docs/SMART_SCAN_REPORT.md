# T17 Smart Scan — báo cáo chất lượng

Mỗi trang test sạch (tests/fixtures/scan) được "chụp" giả lập bằng tests/scan-sim.cjs: đặt trên bàn, góc chụp xiên theo mô hình camera, ánh sáng không đều, bóng tay/điện thoại, nếp gấp, nhiễu cảm biến, hơi mờ. Bản scan (xem trước 1400 px) được so với trang gốc.

- **Sai số góc**: khoảng cách lớn nhất giữa góc giấy tìm được và góc thật, tính theo kích thước ảnh.
- **Giữ nét**: tỉ lệ điểm mực của trang gốc còn trong bản scan (±2 px).
- **Đúng nét**: tỉ lệ điểm tối trong bản scan nằm trên nét mực thật (không phải bóng, dòng kẻ, vết bẩn).
- **Nền kẻ còn sót**: tỉ lệ điểm của dòng kẻ / ô ly / chấm còn lại sau khi xóa.

| Trang | Chế độ | Sai số góc | Nền giấy nhận diện | Giữ nét | Đúng nét | Nền kẻ còn sót | Thời gian |
|---|---|---|---|---|---|---|---|
| Vở ô ly, chữ viết tay mực tím | Handwriting | 0.16% | Giấy ô ly (4 dòng kẻ trong mỗi ô) | 100.0% | 99.3% | 0.1% | 1982 ms |
| Giấy kẻ ngang có lề, bút bi xanh, chụp rất xiên | Handwriting | 0.21% | Giấy kẻ ngang có lề | 100.0% | 99.5% | 0.2% | 1910 ms |
| Bản vẽ kỹ thuật bút chì trên giấy lưới 5 mm | Technical Sketch | 0.15% | Giấy kẻ ô vuông (grid) | 100.0% | 99.8% | 0.2% | 1845 ms |
| Phác thảo kiến trúc trên giấy chấm | Technical Sketch | 0.21% | Giấy chấm (dot grid) | 99.7% | 96.1% | 2.5% | 1684 ms |
| Giấy xác nhận in, con dấu đỏ, chữ ký xanh | Document | 0.15% | Giấy trơn | 100.0% | 100.0% | 0.0% | 1619 ms |
| Ảnh chụp bản vẽ blueprint (nền xanh) | Blueprint | 0.24% | Giấy kẻ ô vuông (grid) | — | — | — | 2123 ms |
| Vở ô ly → Black & White | Black & White | 0.21% | Giấy ô ly (4 dòng kẻ trong mỗi ô) | 100.0% | 97.9% | 0.2% | 1800 ms |
| Vở ô ly → Preserve Original Ink (giữ nền) | Preserve Original Ink | 0.16% | (giữ nền) | 100.0% | 92.8% | — | 1845 ms |

Chạy lại: `node scripts/scan-report.cjs --out docs/SMART_SCAN_REPORT.md`. Thời gian đo trên một lõi CPU của máy build (Node), trong app chạy ở luồng nền.
