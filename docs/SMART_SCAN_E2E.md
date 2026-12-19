# T17 Smart Scan — kết quả kiểm thử E2E

Chạy trong Electron thật (worker, giao diện, chuột/bàn phím, OCR Tesseract thật, xuất PDF), ngày 2026-12-19.

| # | Kiểm tra | Kết quả | Chi tiết |
|---|---|---|---|
| 1 | 1. F4 mở Smart Scan, dựng kết quả trong worker | PASS | trang 938×1326, 2159 ms |
| 2 | 2. Tự nhận diện mép giấy (vở ô ly, ảnh nghiêng + bóng + nếp gấp) | PASS | sai số góc lớn nhất 0.15% · Đã tìm thấy mép giấy · tin cậy 99%Trang 938 × 1326 · khổ A4 · nghiêng 0.0° |
| 3 | 3. Nhận diện nền ô ly và xóa | PASS | Giấy ô ly (4 dòng kẻ trong mỗi ô) · 168 đườngkhoảng cách 8.5 px · độ đều 100% · đã xóa 399.729 điểm ảnh |
| 4 | 4. So sánh trước / sau (phím C) | PASS |  |
| 5 | 5. Khung giấy: sửa 4 góc (phím K) | PASS |  |
| 6 | 6. Kéo góc bằng chuột + hoàn tác (Ctrl+Z) | PASS |  |
| 7 | 7. Chỉnh tay: tẩy, vùng bảo vệ, lasso (lưu dạng vector) | PASS | erase, protect, protect |
| 8 | 8. Cắt khung (X + Enter) | PASS | 0.05,0.05,0.95,0.50 |
| 9 | 9. Xoay 90° (R / Shift+R) | PASS |  |
| 10 | 10a. Technical Sketch: bản vẽ trên giấy lưới, xóa lưới | PASS | Giấy kẻ ô vuông (grid) · 94 đườngkhoảng cách 26.1 px · độ đều 67% · đã |
| 11 | 10b. Blueprint: nhận ra ảnh blueprint nền tối và làm sạch | PASS | inverted=true |
| 12 | 10c. Document / B&W / Preserve / Handwriting đều dựng được | PASS |  |
| 13 | 11. OCR tiếng Việt trên bản scan (offline) | PASS | CER bản scan 3.2% · ảnh chụp gốc 85.8% |
| 14 | 12. Sửa kết quả OCR trong danh sách | PASS |  |
| 15 | 13. Xuất PNG trang hiện tại (độ phân giải gốc của trang trong ảnh) | PASS | doc-print-photo_scan.png 938×1326 |
| 16 | 14. Xuất JPG | PASS | doc-print-photo_scan.jpg 108 KB |
| 17 | 15. Xuất hàng loạt thành 1 PDF nhiều trang | PASS | T17-Scan-20261219-1454.pdf · 5 trang · 0.7 MB · 17.0 s |
| 18 | 16. PDF tìm kiếm được: có lớp chữ tiếng Việt (pdftotext) | PASS | Công ty TNHH T17 Studio xác nhận ông Nguyễn Văn An, |
| 19 | 17. Cấu hình mỗi ảnh được lưu (xử lý không phá hủy) | PASS | 5 ảnh có cấu hình đã lưu |
| 20 | 18. Không có request mạng nào từ cửa sổ app | PASS | blocked=0 other=0 |
| 21 | 19. Không có lỗi JavaScript | PASS |  |
