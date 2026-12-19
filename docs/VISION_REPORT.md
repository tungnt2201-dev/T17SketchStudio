# T17 Semantic Vision — báo cáo đo thực tế

_Tạo tự động bởi `scripts/vision-smoke.cjs` ngày 2026-12-19 trên Linux x64, 4 luồng CPU (Intel(R) Xeon(R) Processor @ 2.10GHz), Electron 33.4.11, chế độ CPU (WASM). Đây là số đo của lần chạy này, không phải số ước tính; máy Windows của bạn sẽ cho số khác._

## Kết quả kiểm thử

| Kiểm thử | Kết quả | Chi tiết |
| --- | --- | --- |
| 1. Ứng dụng chạy không có AI model (Classic Only) | ✅ | Offline · Classic Only · astronaut.png · Loose Ink & Watercolor |
|    Sketch Focus vẫn chạy khi không có AI | ✅ |  |
|    Core AI không nạp vào RAM khi khởi động | ✅ | 454.4 MB sau khởi động |
| 2. Core Face hoạt động offline (ảnh thật) | ✅ | 1 mặt, 478 landmark, tin cậy 0.9261 · Human Face Vision: 1 kết quả · nạp 600 ms + 294 ms |
| 4. Nhận diện nhiều khuôn mặt | ✅ | 3 mặt trong ảnh ghép 3 người (cỡ mặt khác nhau, có mặt nghiêng/ảnh xám) |
| 5. Ảnh không có khuôn mặt không gây lỗi | ✅ | Human Face Vision: 0 kết quả · 55 ms |
| 3. OCR tiếng Việt, tiếng Anh, chữ số offline | ✅ | Phở bò Hà Nội ngon tuyệt / Đường Nguyễn Huệ, Quận 1 / SALE 50% - Giá 129.000đ / Mã SP: AB-2045X - Tel 0912 345 678 |
|    OCR Numbers Only | ✅ | 19/12/2026 / 23 |
| 6. OCR ảnh không có chữ trả về kết quả rỗng hợp lệ | ✅ | Text & Number Vision (OCR): 0 kết quả · 80 ms |
| 13. Chỉnh sửa thủ công không mất sau Reanalyze | ✅ | Phi hành gia (sửa tay), chữ vẽ tay |
|    Preserve Face Details thay đổi vùng mặt, không đụng nền | ✅ | chênh lệch TB trong mặt 16.3 / ngoài 0.00 |
|    Convert to Selection → vùng chọn Sketch Focus (đa giác viền mặt, sửa được) | ✅ | polygon:36 |
| 9. Không tắt/gỡ được runtime dùng chung khi module khác đang dùng | ✅ | Đang được dùng bởi: t17.face-vision. Hãy tắt các module đó trước. |
| 7a. Disable: module ngừng chạy và runtime được giải phóng khỏi RAM | ✅ | runtime đang chạy: {} · Module chưa được cài hoặc đang tắt: t17.face-vision |
| 7b. Enable lại → nhận diện chạy lại | ✅ |  |
| 7c. Uninstall xóa thật tệp model, giải phóng dung lượng | ✅ | giải phóng 4.6 MB, runtime dùng chung vẫn còn: true |
| 8. Cài lại module sau khi gỡ (từ gói offline .t17model) | ✅ |  |
| 10. Model pack sai checksum bị từ chối | ✅ | SHA-256 sai cho vie.traineddata (gói hỏng hoặc bị sửa đổi) |
| 11. Model không tương thích bị từ chối | ✅ | Phiên bản schema 2 không được hỗ trợ (cần 1) · Module không hỗ trợ nền tảng linux-x64 (chỉ mac-arm64) |
| 12. Project vẫn đọc được khi thiếu module | ✅ | 4 đối tượng đã lưu, đọc lại 4 sau khi gỡ OCR |
| 14. Không có request Internet khi chạy inference | ✅ | bị chặn từ cửa sổ: 0, từ tiến trình chính: 0; Chromium net-log của mọi lần chạy: không có URL http/https/ws nào |
| 15. Bản portable chạy được sau khi chuyển thư mục | ✅ | portable · /tmp/t17-smoke-N92gkA/USB/T17SketchStudio/Data |
|    Classic Only: gỡ tất cả model, thư mục Models trống | ✅ | gỡ 6 module, giải phóng 28.0 MB |

## Dung lượng

| Module | Tải xuống | Trên ổ đĩa |
| --- | ---: | ---: |
| t17.face-vision | 4.6 MB | 4.6 MB |
| t17.text-vision | 0.0 MB | 0.0 MB |
| t17.ocr-lang.eng | 3.9 MB | 3.9 MB |
| t17.ocr-lang.vie | 0.5 MB | 0.5 MB |
| t17.runtime.mediapipe | 18.2 MB | 15.0 MB |
| t17.runtime.tesseract | 16.7 MB | 3.9 MB |
| **Tổng Core AI** |  | **28.0 MB** |

Model không nằm trong EXE: EXE chỉ chứa mã giao diện và worker (vài trăm KB). Gỡ module xóa thư mục của nó trong `Data/Models`. EXE Windows portable đã build: `T17SketchStudio-0.5.0-portable-x64.exe` = 71.1 MB (Electron + Chromium; không có model bên trong).

## RAM (working set toàn ứng dụng, mọi tiến trình Electron)

| Trạng thái | RAM |
| --- | ---: |
| Khởi động, Classic Only (chưa mở ảnh) | 449.9 MB |
| Khởi động, Core AI đã cài nhưng chưa dùng | 454.4 MB |

| Ảnh mở | Trước khi phân tích | Đỉnh Face (tăng thêm) | Đỉnh OCR (tăng thêm) | Sau unload (còn lại so với trước) |
| --- | ---: | ---: | ---: | ---: |
| 1 MP | 642.4 MB | 869.4 MB (+227.0 MB) | 935.6 MB (+293.1 MB) | 681.4 MB (+39.0 MB) |
| 4 MP | 722.2 MB | 947.4 MB (+225.2 MB) | 1061.9 MB (+339.7 MB) | 730.3 MB (+8.1 MB) |
| 12 MP | 849.8 MB | 1099.2 MB (+249.4 MB) | 1292.0 MB (+442.1 MB) | 840.3 MB (-9.5 MB) |

Số đo lấy mẫu mỗi ~120 ms bằng `app.getAppMetrics()` (working set), nên đỉnh thật có thể cao hơn một chút. Cột cuối cho thấy RAM được trả lại sau khi runtime bị dừng (idle 90 giây, Disable, Cancel hoặc gỡ module).

## Thời gian

| Ảnh | Kích thước | Face: nạp model | Face: nhận diện | Số mặt | OCR: nạp | OCR: nhận dạng | Dòng chữ |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 MP | 1225×817 | 610 ms | 407 ms | 2 | 238 ms | 481 ms | 2 |
| 4 MP | 2449×1633 | 539 ms | 528 ms | 2 | 178 ms | 1015 ms | 2 |
| 12 MP | 4243×2829 | 510 ms | 457 ms | 2 | 211 ms | 2123 ms | 2 |

Mỗi cỡ ảnh đo từ trạng thái nguội (runtime vừa được dừng), nên “nạp” gồm khởi động WASM + đọc model. Face quét thêm 4 ô để tìm mặt nhỏ. Ảnh thử là ảnh ghép 2 người + 2 dòng chữ tiếng Việt/số ở dưới. Thời gian unload: 4 ms / 6 ms / 3 ms; Disable module → runtime dừng: 207 ms. Khởi động Classic Only: 531 ms (gồm khởi động Electron trong môi trường test).
