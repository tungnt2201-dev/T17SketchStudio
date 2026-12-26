# T17 Semantic Vision — báo cáo đo thực tế

_Tạo tự động bởi `scripts/vision-smoke.cjs` ngày 2026-12-26 trên Linux x64, 4 luồng CPU (Intel(R) Xeon(R) Processor @ 2.10GHz), Electron 45.8.2, chế độ CPU (WASM). Đây là số đo của lần chạy này, không phải số ước tính; máy Windows của bạn sẽ cho số khác._

## Kết quả kiểm thử

| Kiểm thử | Kết quả | Chi tiết |
| --- | --- | --- |
| 1. Ứng dụng chạy không có AI model (Classic Only) | ✅ | Offline · Classic Only · astronaut.png · Loose Ink & Watercolor |
|    Sketch Focus vẫn chạy khi không có AI | ✅ |  |
|    Core AI không nạp vào RAM khi khởi động | ✅ | 543.5 MB sau khởi động |
| 2. Core Face hoạt động offline (ảnh thật) | ✅ | 1 mặt, 478 landmark, tin cậy 0.9261 · Human Face Vision: 1 kết quả · nạp 571 ms + 314 ms |
| F1. Chi tiết mặt: 13 bộ phận, hướng đầu, blendshape, nét mặt (ảnh thật) | ✅ | 13 bộ phận · yaw -1.1° pitch -8° roll 2.9° · 51 blendshape · cười 90% · ánh mắt x=-0.0366 y=0.0156 |
| F2. Hướng đầu đo đúng chiều: xoay ảnh 20° → roll tăng ≈20°, mặt quay sang phải → yaw > 0 | ✅ | roll 2.9° → 23.4° · yaw -1.1° → 10.3° (ảnh bị nén nửa phải) |
| F3. Che mắt trái của người trong ảnh → chỉ mắt trái được đo là khép | ✅ | độ mở mắt T/P 0.35/0.36 → 0.15/0.31 · blendshape nhắm T/P 0.30/0.07 |
| F4. Sửa tay điểm bộ phận trên overlay, giữ nguyên sau Reanalyze | ✅ | 13 bộ phận trong panel, 16 điểm mắt trái kéo được · điểm dời 3.4 px · sau phân tích lại lệch 0 (giữ nguyên) |
| F5. Tách bộ phận thành vùng riêng / đưa sang Sketch Focus | ✅ | Mắt trái · Khuôn mặt, Mắt phải · Khuôn mặt, Môi · Khuôn mặt · Sketch Focus nhận 3 vùng |
| F6. Mức bảo vệ theo từng bộ phận chỉ đổi vùng bộ phận đó | ✅ | chênh lệch TB trong mắt 34.7 / ở môi và nền 0.00 (159 px mắt) |
| L. Thanh menu/công cụ không bị đẩy mất khi thao tác trong panel Semantic | ✅ | 118 điều khiển được focus lần lượt · trang dịch 0 px · menubar top 0 |
| S1. Person Segmentation: người, tóc, da mặt, quần áo theo điểm ảnh (ảnh thật) | ✅ | person 41.1%, hair 3.4%, body-skin 0.5%, face-skin 2.8%, clothes 32.7% · Person Segmentation: 5 kết quả · nạp 527 ms + 596 ms |
| S2. Ảnh mèo: không nhận nhầm thành người; Animal Vision tìm ra mèo kèm mask | ✅ | segment người: 0 · Mèo 70% · mask 77% ảnh · Animal Vision: 1 kết quả · nạp 460 ms + 289 ms Person Segmentation: 0 kết quả · 21 ms |
| S3. Ảnh không có người / động vật → không có kết quả, không lỗi | ✅ | Animal Vision: 0 kết quả · 129 ms Person Segmentation: 0 kết quả · 23 ms |
| S4. Magic Select: tô một nét bằng chuột → mask cả người; nét trừ (Alt) thu nhỏ cùng vùng đó | ✅ | mask 41.2% ảnh, trùng mask Person Segmentation IoU 0.99 · sau nét trừ 30.7% · 8.9 s/lần (CPU) |
| S5. Bảo vệ theo mask điểm ảnh (Tóc: giữ ảnh gốc) chỉ đổi vùng tóc; tóc → vùng chọn Sketch Focus | ✅ | chênh lệch TB trong tóc 239.2 / ngoài 0.00 · Sketch Focus nhận polygon:60, polygon:4 |
| S6. Sketch Focus cũng áp dụng vùng bảo vệ (mặt: giữ ảnh gốc) | ✅ | chênh lệch TB trong mặt 102.1 / ngoài 0.00 |
| S7. Gỡ được các module tùy chọn; Face Vision không gỡ được khi Segmentation còn dùng | ✅ | Không thể gỡ: t17.segmentation đang phụ thuộc vào module này |
| 4. Nhận diện nhiều khuôn mặt | ✅ | 3 mặt trong ảnh ghép 3 người (cỡ mặt khác nhau, có mặt nghiêng/ảnh xám) |
| 5. Ảnh không có khuôn mặt không gây lỗi | ✅ | Human Face Vision: 0 kết quả · 60 ms |
| 3. OCR tiếng Việt, tiếng Anh, chữ số offline | ✅ | Phở bò Hà Nội ngon tuyệt / Đường Nguyễn Huệ, Quận 1 / SALE 50% - Giá 129.000đ / Mã SP: AB-2045X - Tel 0912 345 678 |
|    OCR Numbers Only | ✅ | 19/12/2026 / 23 |
| 6. OCR ảnh không có chữ trả về kết quả rỗng hợp lệ | ✅ | Text & Number Vision (OCR): 0 kết quả · 46 ms |
| 13. Chỉnh sửa thủ công không mất sau Reanalyze | ✅ | Phi hành gia (sửa tay), chữ vẽ tay |
|    Preserve Face Details thay đổi vùng mặt, không đụng nền | ✅ | chênh lệch TB trong mặt 17.5 / ngoài 0.00 |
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
| 15. Bản portable chạy được sau khi chuyển thư mục | ✅ | portable · /tmp/t17-smoke-3ARDMJ/USB/T17SketchStudio/Data |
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

Model không nằm trong EXE: EXE chỉ chứa mã giao diện và worker (vài trăm KB). Gỡ module xóa thư mục của nó trong `Data/Models`.

## RAM (working set toàn ứng dụng, mọi tiến trình Electron)

| Trạng thái | RAM |
| --- | ---: |
| Khởi động, Classic Only (chưa mở ảnh) | 543.7 MB |
| Khởi động, Core AI đã cài nhưng chưa dùng | 543.5 MB |

| Ảnh mở | Trước khi phân tích | Đỉnh Face (tăng thêm) | Đỉnh OCR (tăng thêm) | Sau unload (còn lại so với trước) |
| --- | ---: | ---: | ---: | ---: |
| 1 MP | 852.4 MB | 1096.1 MB (+243.7 MB) | 1162.6 MB (+310.1 MB) | 912.3 MB (+59.9 MB) |
| 4 MP | 979.2 MB | 1145.5 MB (+166.3 MB) | 1294.5 MB (+315.3 MB) | 941.2 MB (-38.0 MB) |
| 12 MP | 1130.8 MB | 1393.8 MB (+263.0 MB) | 1565.9 MB (+435.1 MB) | 1080.4 MB (-50.4 MB) |

Số đo lấy mẫu mỗi ~120 ms bằng `app.getAppMetrics()` (working set), nên đỉnh thật có thể cao hơn một chút. Cột cuối cho thấy RAM được trả lại sau khi runtime bị dừng (idle 90 giây, Disable, Cancel hoặc gỡ module).

## Thời gian

| Ảnh | Kích thước | Face: nạp model | Face: nhận diện | Số mặt | OCR: nạp | OCR: nhận dạng | Dòng chữ |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 MP | 1225×817 | 378 ms | 437 ms | 2 | 164 ms | 408 ms | 2 |
| 4 MP | 2449×1633 | 347 ms | 407 ms | 2 | 154 ms | 988 ms | 2 |
| 12 MP | 4243×2829 | 358 ms | 529 ms | 2 | 165 ms | 1770 ms | 2 |

Mỗi cỡ ảnh đo từ trạng thái nguội (runtime vừa được dừng), nên “nạp” gồm khởi động WASM + đọc model. Face quét thêm 4 ô để tìm mặt nhỏ. Ảnh thử là ảnh ghép 2 người + 2 dòng chữ tiếng Việt/số ở dưới. Thời gian unload: 4 ms / 5 ms / 2 ms; Disable module → runtime dừng: 206 ms. Khởi động Classic Only: 731 ms (gồm khởi động Electron trong môi trường test).
