# Phím tắt và menu chuột phải (v0.6)

T17 Sketch Studio có **một hệ thống phím tắt chung cho cả ứng dụng** (tệp `shortcuts.js`). Mỗi chế độ (Studio, Sketch Focus, Semantic Vision, Image Harvester) đăng ký phím của mình vào cùng một bảng, nên:

- Một phím có thể có nghĩa khác nhau ở các chế độ khác nhau (ví dụ `Ctrl+Z` hoàn tác phong cách trong Studio, hoàn tác vùng chọn trong Sketch Focus), nhưng **không bao giờ làm hai việc cùng lúc**. Bài kiểm tra tự động báo lỗi nếu có hai lệnh trùng phím.
- Phím tắt đặt theo thói quen Photoshop / Bridge: `V M E P L W H` cho công cụ, `Ctrl+0 / Ctrl+1 / Ctrl+ + / Ctrl+ −` cho thu phóng, `Ctrl+D` bỏ chọn, `Ctrl+Shift+I` đảo vùng chọn, `Tab` ẩn bảng, `Ctrl+Alt+Shift+K` tùy chỉnh phím tắt.
- Phím tắt không chạy khi đang gõ chữ trong ô nhập (trừ `F1–F3`, `F11`, `Ctrl+Shift+L`, `Ctrl+O`, `Ctrl+S`, `Ctrl+W`, `Ctrl+Enter` trong Harvester). Khi đang kéo một thanh trượt, phím mũi tên vẫn chỉnh thanh trượt, còn các phím chữ (V, C, O…) vẫn hoạt động.
- Nhấn `?` (hoặc `Ctrl+/`) để mở **bảng phím tắt** có ô tìm kiếm; phím của chế độ đang dùng hiện lên đầu.
- **Tùy chỉnh phím tắt** (Trợ giúp → Tùy chỉnh phím tắt…, hoặc `Ctrl+Alt+Shift+K`): bấm “Đổi” rồi nhấn tổ hợp mới. Nếu phím đã dùng cho lệnh khác trong cùng chế độ, ứng dụng hỏi “Thay thế / Hủy”. Thay đổi lưu trên máy; “Khôi phục mặc định” đưa mọi phím về như ban đầu. Menu và chú thích nút tự cập nhật theo phím mới.
- Bản desktop đã tắt menu ẩn của Electron, nên `Ctrl+R` (tải lại trang), `Ctrl+W` (đóng cửa sổ), `Ctrl+ −` (thu phóng giao diện) không còn vô tình làm mất việc đang làm.

## Menu chuột phải

| Nơi nhấp chuột phải | Có gì trong menu |
|---|---|
| Ảnh trong Studio | Kết quả / Trước–sau / Gốc / Thư viện, thu phóng, Hand, biến thể nét, khôi phục preset, hoàn tác, Semantic Vision (phân tích, Magic Select), sao chép ảnh kết quả, xuất, mở trong Sketch Focus, đóng ảnh |
| Vùng trống khi chưa có ảnh | Mở ảnh, dán ảnh từ bộ nhớ tạm, bảng phím tắt |
| Ô phong cách (bảng bên, Thư viện) | Dùng phong cách, xuất với phong cách này, khôi phục preset, phong cách trước / sau |
| Thanh trượt thông số | Đặt lại thông số này về preset, khôi phục preset, hoàn tác |
| Ảnh nhỏ ở dải phim | Xem, mở trong Studio/Sketch Focus, xuất ảnh này, đóng, đóng các ảnh khác, đóng tất cả |
| Danh sách vùng (layer) Sketch Focus | Vùng mới, nhân bản, đưa lên/xuống, chọn vùng trên/dưới, xóa vùng |
| Ảnh trong Sketch Focus | Chọn công cụ, vùng (layer), xóa / bỏ chọn / đảo / xóa toàn bộ mask, hoàn tác, viền, xem ảnh gốc, splatter, xuất. Nhấp phải lên một hình sẽ chọn hình đó |
| Trang trong Ghép văn bản | Gắp thêm từ ảnh, công cụ, chế độ hòa trộn nhanh (Normal / Multiply / Overlay / Screen / Darken), nhân đôi, xóa, ẩn, khóa, đưa lên/xuống, tự dò màu giấy, đặt lại màu, hoàn tác, xuất. Nhấp phải lên một layer sẽ chọn layer đó. Ở ảnh nguồn: thêm vùng, dùng ảnh làm nền, gắp từ bản scan sạch |
| Danh sách layer Ghép văn bản | Nhân đôi, xóa, ẩn, khóa, lên trên cùng / lên / xuống / dưới cùng |
| Trang trong Smart Scan | Chọn công cụ, so sánh / ảnh gốc / khung OCR, xoay, bỏ thao tác chỉnh tay, hoàn tác, vừa khung, xuất ảnh / xuất hàng loạt |
| Bảng Semantic Vision | Phân tích, Magic Select, xóa vùng đã chọn, AI Module Manager |
| Thư viện Harvester / khung xem lớn | Như trước (xem, tải, mở trong Studio, sao chép địa chỉ, chọn…) — nay dùng chung kiểu menu |
| Ô nhập chữ | Hoàn tác, Cắt, Sao chép, Dán, Xóa, Chọn tất cả (tiếng Việt) |
| Chỗ khác | Bảng phím tắt, tùy chỉnh, khôi phục giao diện, toàn màn hình, chuyển chế độ |

Trong menu: `↑ ↓` để di chuyển, `Enter` để chọn, `Esc` để đóng.

## Bảng phím tắt mặc định

### Toàn ứng dụng (mọi chế độ)

| Lệnh | Phím |
|---|---|
| Chế độ Studio | `F1` |
| Chế độ Sketch Focus | `F2` |
| Image Harvester | `F3` |
| Chế độ Smart Scan (scan tài liệu) | `F4` |
| Chế độ Ghép văn bản (gắp vùng từ nhiều ảnh) | `F5` |
| Chế độ Màu ảnh (màu film, máy cơ, chỉnh sáng) | `F6` |
| Khôi phục giao diện / thanh công cụ | `Ctrl+Shift+L` |
| Toàn màn hình | `F11` |
| Bảng phím tắt | `?` · `Ctrl+/` |
| Tùy chỉnh phím tắt… | `Ctrl+Alt+Shift+K` |
| Mở ảnh… | `Ctrl+O` |
| Dán ảnh từ bộ nhớ tạm | `Ctrl+V` |
| AI Module Manager… | — |

### Studio, Sketch Focus và Smart Scan (ảnh đang mở)

| Lệnh | Phím |
|---|---|
| Đóng ảnh đang xem | `Ctrl+W` |
| Đóng tất cả ảnh | `Ctrl+Alt+W` |
| Lưu kết quả (dự án .t17proj) | `Ctrl+S` |
| Lưu dự án thành… | `Ctrl+Shift+S` |
| Mở dự án… | `Ctrl+Shift+O` |
| Lịch sử thao tác | `Ctrl+Alt+Z` |
| Xuất ảnh | `Ctrl+E` |
| Ảnh trước | `←` · `Ctrl+Shift+Tab` |
| Ảnh sau | `→` · `Ctrl+Tab` |

### Studio (F1)

| Lệnh | Phím |
|---|---|
| Xuất tất cả ảnh | `Ctrl+Shift+E` |
| Hoàn tác | `Ctrl+Z` |
| Làm lại | `Ctrl+Y` · `Ctrl+Shift+Z` |
| Sao chép ảnh kết quả | `Ctrl+C` |
| Biến thể nét mới | `R` |
| Khôi phục preset của phong cách | `Ctrl+Alt+R` |
| Phong cách trước | `[` |
| Phong cách sau | `]` |
| Kết quả | `V` |
| So sánh trước / sau | `C` |
| Ảnh gốc | `O` |
| Thư viện phong cách | `G` |
| Vừa khung | `0` · `Ctrl+0` |
| Kích thước thật (100%) | `1` · `Ctrl+1` |
| Phóng to | `+` · `=` · `Ctrl+=` · `Ctrl++` |
| Thu nhỏ | `−` · `_` · `Ctrl+−` |
| Công cụ kéo ảnh (Hand) | `H` |
| Giữ để kéo ảnh tạm thời | `Space` |
| Ẩn / hiện bảng bên | `Tab` |
| Semantic Vision · Phân tích ảnh | `A` |
| Magic Select (bật / tắt) | `W` |
| Mở bảng Semantic Vision | — |
| Xóa vùng Semantic đang chọn | `Delete` · `Backspace` |

### Studio · đang dùng Magic Select

| Lệnh | Phím |
|---|---|
| Kết thúc Magic Select | `Enter` · `Esc` |

### Studio · đang vẽ vùng / sửa điểm Semantic

| Lệnh | Phím |
|---|---|
| Thoát chế độ vẽ vùng / sửa điểm | `Esc` |

### Sketch Focus (F2)

| Lệnh | Phím |
|---|---|
| Công cụ: Chọn / sửa vùng | `V` |
| Công cụ: Khung chữ nhật | `M` |
| Công cụ: Elip | `E` |
| Công cụ: Đa giác | `P` |
| Công cụ: Lasso tự do | `L` |
| Hoàn tác vùng chọn | `Ctrl+Z` |
| Làm lại vùng chọn | `Ctrl+Shift+Z` · `Ctrl+Y` |
| Đảo vùng chọn | `Ctrl+Shift+I` |
| Bỏ chọn hình | `Ctrl+D` |
| Xóa toàn bộ mask | `Shift+Delete` |
| Mask mới | `N` |
| Khép đa giác | `Enter` |
| Hủy nét đang vẽ / bỏ chọn | `Esc` |
| Xóa hình đang chọn (khi vẽ đa giác: bỏ điểm cuối) | `Delete` · `Backspace` |
| Giữ để xem ảnh gốc | `\` |
| Ẩn / hiện viền vùng chọn | `O` · `Ctrl+H` |
| Bật / tắt xem ảnh gốc | `Shift+O` |
| Đổi vị trí splatter | `R` |
| Vùng (layer) mới | `Ctrl+Shift+N` |
| Nhân bản vùng đang chọn | `Ctrl+J` |
| Xóa vùng (layer) đang chọn | — (menu chuột phải) |
| Đưa vùng lên trên / xuống dưới | `Ctrl+]` / `Ctrl+[` |
| Chọn vùng phía trên / phía dưới | `Alt+]` / `Alt+[` |

### Image Harvester · mọi lúc

| Lệnh | Phím |
|---|---|
| Bắt đầu quét | `Ctrl+Enter` |

### Image Harvester (F3)

| Lệnh | Phím |
|---|---|
| Chọn tất cả ảnh đang hiện | `Ctrl+A` |
| Bỏ chọn | `Ctrl+D` |
| Đảo vùng chọn | `Ctrl+Shift+I` |
| Hoàn tác (ẩn / hiện ảnh) | `Ctrl+Z` |
| Làm lại | `Ctrl+Shift+Z` · `Ctrl+Y` |
| Tải ảnh đã chọn | `Ctrl+S` |
| Tải tất cả ảnh đạt | `Ctrl+Shift+S` |
| Mở trong Studio | `Ctrl+E` |
| Mở trong Sketch Focus | `Ctrl+Shift+E` |
| Nhập danh sách URL (TXT/CSV) | `Ctrl+O` |
| Phiên quét mới (về ô URL) | `Ctrl+N` |
| Thiết lập lưu tệp | `Ctrl+K` |
| Bộ lọc | `Ctrl+F` |
| Ẩn / hiện nhật ký | `Ctrl+L` |
| Chi tiết ảnh | `Ctrl+I` |
| Sao chép địa chỉ ảnh | `Ctrl+C` |
| Tạm dừng / tiếp tục quét | `Ctrl+P` |
| Dừng quét | `Ctrl+.` |
| Phóng to ảnh thu nhỏ | `Ctrl+=` · `Ctrl++` |
| Thu nhỏ ảnh thu nhỏ | `Ctrl+−` |
| Cỡ ảnh thu nhỏ mặc định | `Ctrl+0` |
| Ảnh thu nhỏ cỡ lớn nhất | `Ctrl+1` |
| Ẩn ảnh khỏi thư viện (trong mục Đã ẩn: hiện lại) | `Delete` · `Backspace` |
| Xem lớn ảnh đang trỏ | `Space` · `Enter` |
| Ẩn / hiện bảng điều khiển | `Tab` |
| Vừa ô / Lấp đầy ảnh thu nhỏ | `F` |
| Di chuyển con trỏ (Shift: mở rộng vùng chọn) ← | `←` · `Shift+←` |
| Di chuyển con trỏ → | `→` · `Shift+→` |
| Di chuyển con trỏ ↑ | `↑` · `Shift+↑` |
| Di chuyển con trỏ ↓ | `↓` · `Shift+↓` |
| Về ảnh đầu | `Home` · `Shift+Home` |
| Đến ảnh cuối | `End` · `Shift+End` |

### Image Harvester · khung xem lớn

| Lệnh | Phím |
|---|---|
| Đóng khung xem | `Esc` |
| Ảnh trước | `←` |
| Ảnh sau | `→` · `Space` |
| Phóng to | `+` · `=` |
| Thu nhỏ | `−` · `_` |
| Vừa khung | `Ctrl+0` |
| 100% | `Ctrl+1` |
| Chọn / bỏ chọn ảnh đang xem | `Enter` |
| Mở ảnh đang xem trong Studio | `Ctrl+E` |
| Mở ảnh đang xem trong Sketch Focus | `Ctrl+Shift+E` |

### Smart Scan (F4)

| Lệnh | Phím |
|---|---|
| Công cụ: Di chuyển / xem · Sửa 4 góc giấy · Cắt khung | `V` · `K` · `X` |
| Công cụ: Cọ khôi phục nét · Tẩy · Lasso · Vùng bảo vệ | `B` · `E` · `L` · `P` |
| Áp dụng khung cắt / nắn góc | `Enter` |
| Hủy thao tác / về công cụ Di chuyển | `Esc` |
| Xoay phải / trái 90° | `R` · `Shift+R` |
| So sánh trước / sau · Ảnh gốc · Khung chữ OCR | `C` · `O` · `T` |
| Cọ nhỏ hơn / lớn hơn | `[` · `]` |
| Vừa khung · 100% · Phóng to · Thu nhỏ | `0` · `1` · `+` · `−` |
| Bỏ thao tác chỉnh tay cuối | `Delete` · `Backspace` |
| Hoàn tác / Làm lại | `Ctrl+Z` · `Ctrl+Y` |
| Giữ để kéo ảnh | `Space` |
| Smart Scan · xuất tất cả ảnh (hàng loạt) | `Ctrl+Shift+S` |

### Hộp thoại

| Lệnh | Phím |
|---|---|
| Đóng hộp thoại | `Esc` |

### AI Module Manager

| Lệnh | Phím |
|---|---|
| Đóng AI Module Manager | `Esc` |

Ghi chú: phím `Space` (giữ để kéo ảnh) và `\` (giữ để xem ảnh gốc) là phím giữ, không đổi được trong trình tùy chỉnh. `Ctrl+V` dán ảnh do hệ thống xử lý.

### Ghép văn bản (F5)

| Lệnh | Phím |
|---|---|
| Chuyển giữa trang ghép và ảnh nguồn | `G` |
| Công cụ: di chuyển / đổi cỡ / xoay layer | `V` |
| Công cụ: gắp vùng chữ nhật / lasso | `M` · `L` |
| Công cụ: ống hút màu cần xóa | `I` |
| Công cụ: kéo để xem (hoặc giữ Space) | `H` |
| Thêm vùng đang chọn vào trang | `Enter` (hoặc nhấp đúp) |
| Bỏ vùng chọn / về trang ghép / bỏ chọn layer | `Esc` |
| Dịch layer (Shift = 10 lần); ở ảnh nguồn: ảnh trước / sau | `← → ↑ ↓` |
| Nhân đôi / xóa layer | `Ctrl+J` · `Delete` |
| Đưa layer lên / xuống | `Ctrl+]` · `Ctrl+[` |
| Lên trên cùng / xuống dưới cùng | `Ctrl+Alt+]` · `Ctrl+Alt+[` |
| Chọn layer phía trên / dưới | `Alt+]` · `Alt+[` |
| Ẩn / hiện, khóa / mở khóa layer | `Ctrl+,` · `Ctrl+L` |
| Hoàn tác / làm lại | `Ctrl+Z` · `Ctrl+Y` |
| Vừa khung, 100%, phóng to / thu nhỏ | `0` · `1` · `+` · `−` |

### Màu ảnh (F6)

| Lệnh | Phím |
|---|---|
| Màu film trước / sau | `[` · `]` |
| Xem ảnh đã chỉnh / trước sau / ảnh gốc | `V` · `C` · `O` |
| Giữ để xem nhanh ảnh gốc | `\` |
| Tự động cân sáng và màu | `Ctrl+Shift+U` |
| Hút điểm trắng / xám để cân màu | `W` |
| Chép / dán bộ chỉnh màu | `Ctrl+Shift+C` · `Ctrl+Shift+V` |
| Về ảnh gốc (bỏ mọi chỉnh màu) | `Ctrl+Alt+R` |
| Hoàn tác / làm lại | `Ctrl+Z` · `Ctrl+Y` |
| Vừa khung, 100%, phóng to / thu nhỏ | `0` · `1` · `+` · `−` |
| Xuất ảnh / xuất tất cả | `Ctrl+E` · `Ctrl+Shift+E` |
