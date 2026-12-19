# T17 Image Harvester (v0.4)

Image Harvester là chế độ thứ ba của T17 Sketch Studio (phím **F3**, hoặc nút **Harvester** trên thanh
công cụ). Nó quét website, tìm ảnh, lọc theo điều kiện và lưu ảnh vào thư mục bạn chọn. Ảnh đã quét có
thể mở thẳng trong **Sketch Studio** hoặc **Sketch Focus**.

Không dùng AI, không dùng dịch vụ đám mây hay máy chủ trung gian. Cần Internet khi quét / tải; ảnh đã
quét được giữ trong bộ nhớ đệm trên máy nên lịch sử phiên và thư viện vẫn xem được khi offline.

> Chỉ có trong bản desktop (.exe). Khi mở `index.html` bằng trình duyệt, chế độ Harvester chỉ hiện thông
> báo, vì trình duyệt không cho trang web tải ảnh từ website khác và ghi vào ổ đĩa.

## Cách dùng nhanh

1. **1 · Nguồn**: dán URL (mỗi dòng một URL) hoặc bấm *Nhập TXT / CSV…*. Chọn độ sâu và phạm vi.
2. **2 · Bộ lọc**: đặt kích thước, dung lượng, định dạng, từ khóa. Bộ lọc áp dụng ngay cho ảnh đã quét.
3. Bấm **Bắt đầu quét** ở thanh dưới (Quản lý tải). Ảnh hiện dần trong **3 · Thư viện**.
4. **4 · Lưu tệp**: chọn thư mục gốc, chế độ lưu và mẫu tên.
5. Bấm **Tải tất cả ảnh đạt** hoặc chọn từng ảnh rồi **Tải ảnh đã chọn**.
6. Chọn một ảnh rồi bấm **→ Studio** hoặc **→ Focus** để biến nó thành tranh vẽ.

Trong thư viện: bấm vào ô để chọn, Shift+bấm để chọn cả dải, Ctrl+A chọn tất cả ảnh đang hiện,
Esc bỏ chọn, nhấp đúp để xem chi tiết (URL, trang nguồn, alt, kích thước, SHA-256, đường dẫn đã lưu).

## Nguồn và cách quét

| Mục | Ý nghĩa |
|---|---|
| Độ sâu | 0 = chỉ trang đã nhập; 1 = thêm các trang được liên kết từ đó; tối đa 50 |
| Phạm vi | Chỉ đúng trang · Cùng thư mục URL (`/travel/…`) · Cùng tên miền (coi `www.` là cùng) · Tên miền và subdomain (`img.example.com`, `blog.example.com`) |
| Tối đa số trang | Chặn quét quá nhiều trang (mặc định 200) |
| Dựng trang bằng JavaScript | Mở trang trong một cửa sổ ẩn, cuộn trang để kích hoạt lazy-load, rồi đọc DOM sau khi script chạy. Chậm hơn, chỉ bật khi trang tạo ảnh bằng script |
| Ảnh nền trong CSS | Đọc tệp CSS liên kết (và `@import` một cấp) để lấy `background-image` |
| srcset | Chỉ bản lớn nhất, hoặc mọi kích thước |
| Máy chủ ảnh | Mọi nơi (ảnh trên CDN vẫn được lấy) hoặc chỉ trong phạm vi |

Ảnh được tìm trong: `<img src>`, `srcset`, thuộc tính lazy-load (`data-src`, `data-srcset`, `data-lazy`,
`data-original`, `data-bg`…), `<picture><source>`, `<noscript>`, `og:image` / `twitter:image`, icon, poster
video, `<image>` trong SVG, `style="background-image:url()"`, khối `<style>`, tệp CSS, liên kết trỏ thẳng
tới tệp ảnh (thường là ảnh gốc cỡ lớn), URL ảnh trong script nội tuyến, và ảnh nhúng `data:image/…`.

## Bộ lọc

- **Kích thước pixel**: rộng / cao tối thiểu–tối đa, tỷ lệ rộng/cao (nút nhanh: ≥ 800 px, Ngang, Dọc, Vuông).
- **Dung lượng**: KB tối thiểu / tối đa.
- **Định dạng**: JPG, PNG, GIF, WebP, AVIF, SVG, BMP, ICO, TIFF, HEIC. Định dạng được xác định bằng
  **nội dung tệp** (magic bytes), không tin đuôi URL.
- **Từ khóa**: *Phải có* (ít nhất một từ hoặc đủ mọi từ) và *Loại trừ*, tìm trong URL, tên tệp, alt text,
  tiêu đề ảnh / trang và nội dung chữ quanh ảnh. Không phân biệt hoa thường và dấu: `ho guom` khớp `Hồ Gươm`.
- **AND / OR**: mỗi nhóm điều kiện bạn đã đặt (kích thước, dung lượng, định dạng, từ khóa) là một điều
  kiện. AND = đạt tất cả, OR = đạt ít nhất một. **Từ khóa loại trừ** và **ảnh trùng** luôn bị loại.
- **Loại ảnh trùng**: so sánh SHA-256 của nội dung; ảnh trùng hiện nhãn *Trùng*.

Ảnh chắc chắn không đạt (do từ khóa hoặc đuôi URL) được bỏ qua trước khi tải về để tiết kiệm băng thông;
kích thước và dung lượng chỉ biết được sau khi tải nên được lọc sau.

## Lưu tệp

**Mode A — Theo cấu trúc website**: `D:\Images\example.com\travel\hanoi\image01.jpg`
(tên miền, cổng nếu có, rồi các thư mục trong URL).

**Mode B — Một thư mục chung**: `D:\Images\image01.jpg`

Mẫu tên (giờ địa phương của máy, lấy **lúc lưu tệp thành công**):

| Mẫu | Ví dụ |
|---|---|
| Original | `image01.jpg` |
| YYMMDD | `image01_261219.jpg` |
| YYMMDD_HHMM | `image01_261219_1830.jpg` |
| YYMMDD_HHMMSS | `image01_261219_183025.jpg` |

Thứ tự: `tiền tố + tên gốc + hậu tố + phân cách + thời gian + .đuôi`. Dấu phân cách chọn được
(`_`, `-`, `.`, khoảng trắng, không có); bật/tắt thời gian bằng ô *Thêm thời gian tải*.

An toàn khi ghi tệp:
- **Không bao giờ ghi đè**: tệp được tạo bằng cờ độc quyền; nếu tên đã có thì thêm `_2`, `_3`…
  (hoặc mã băm ngắn `_a1b2c3d4` nếu chọn). Nhiều ảnh cùng tên tải trong cùng phút/giây sẽ thành
  `image01_261219_1830.jpg`, `image01_261219_1830_2.jpg`…
- Nếu tệp có sẵn **giống hệt** (cùng SHA-256) thì không tạo bản sao, ảnh được đánh dấu *Đã lưu*.
- Ký tự không hợp lệ trên Windows (`< > : " / \ | ? *`, ký tự điều khiển), tên dành riêng (`CON`, `NUL`,
  `COM1`…), dấu chấm / khoảng trắng cuối tên được thay thế; `.` và `..` bị bỏ; đường dẫn cuối cùng luôn
  được kiểm tra nằm trong thư mục gốc.
- Đường dẫn dài được rút gọn (mỗi phần tối đa 80 ký tự, tổng dưới 240 ký tự) bằng mã băm.
- Giữ nguyên đuôi gốc (`.JPEG` vẫn là `.JPEG`). Nếu URL không có đuôi ảnh (`get.php?id=4`) hoặc đuôi sai
  loại (URL `.jpg` nhưng nội dung là WebP) thì dùng đuôi đúng với nội dung thật.

**Metadata**: mỗi ảnh lưu thêm một dòng JSON vào `t17-harvester-metadata.jsonl` trong thư mục gốc:
tệp (đường dẫn tương đối), URL nguồn, trang nguồn, tiêu đề trang, alt, rộng, cao, dung lượng, loại,
SHA-256, thời gian lưu (giờ máy kèm múi giờ), mã phiên.

## Thư viện ảnh, chuột phải và phím tắt (kiểu Photoshop / Bridge)

Thư viện hiển thị ảnh thành lưới ô lớn (mặc định 210 px, kéo thanh trượt 110–420 px hoặc **Ctrl +/−**).
**Vừa ô** hiện trọn ảnh, **Lấp đầy** cắt cho kín ô (phím **F**). Cỡ ô và kiểu hiển thị được ghi nhớ.

- Nhấp: chọn một ảnh · **Ctrl+nhấp** hoặc ô tích: thêm/bớt · **Shift+nhấp**: chọn dải.
- Nhấp đúp, **Space** hoặc nút kính lúp: mở **khung xem lớn** (cuộn chuột / **+ −** để phóng, kéo để di,
  **Ctrl+0** vừa khung, **Ctrl+1** 100 %, **← →** ảnh trước/sau, **Enter** chọn/bỏ chọn, **Esc** đóng).
- **Chuột phải** lên ảnh: xem lớn, tải ảnh, mở trong Studio / Sketch Focus, hiện trong thư mục, sao chép địa chỉ,
  chi tiết, chọn tất cả / bỏ chọn / đảo vùng chọn, ẩn khỏi thư viện. Chuột phải vào nền lưới: chọn, xem, đổi cỡ.
- **Delete** ẩn ảnh khỏi thư viện (không xóa tệp; ảnh ẩn không bị tải "tất cả ảnh đạt"). Xem lại ở mục
  *Đã ẩn*; **Ctrl+Z / Ctrl+Shift+Z** hoàn tác / làm lại.

| Việc | Phím |
|---|---|
| Chọn tất cả ảnh đang hiện | Ctrl+A |
| Bỏ chọn | Ctrl+D |
| Đảo vùng chọn | Ctrl+Shift+I |
| Chọn từng ảnh / chọn dải | Ctrl+nhấp / Shift+nhấp |
| Di chuyển / mở rộng vùng chọn | Mũi tên / Shift+mũi tên |
| Xem lớn ảnh đang trỏ | Space hoặc Enter, nhấp đúp |
| Trong khung xem lớn: phóng to / thu nhỏ | + / − hoặc cuộn chuột |
| Vừa khung · 100% | Ctrl+0 · Ctrl+1 |
| Kéo ảnh | kéo chuột |
| Ảnh trước / sau | ← / → |
| Phóng to / thu nhỏ ảnh thu nhỏ | Ctrl + / Ctrl − |
| Cỡ ảnh thu nhỏ mặc định | Ctrl+0 |
| Vừa ô / Lấp đầy | F |
| Tải ảnh đã chọn | Ctrl+S |
| Tải tất cả ảnh đạt | Ctrl+Shift+S |
| Mở trong Studio · Sketch Focus | Ctrl+E · Ctrl+Shift+E |
| Chi tiết ảnh | Ctrl+I |
| Sao chép địa chỉ ảnh | Ctrl+C |
| Ẩn ảnh khỏi thư viện | Delete |
| Hoàn tác / làm lại | Ctrl+Z / Ctrl+Shift+Z |
| Nhập danh sách URL (TXT/CSV) | Ctrl+O |
| Phiên quét mới (về ô URL) | Ctrl+N |
| Bắt đầu quét | Ctrl+Enter |
| Tạm dừng / tiếp tục | Ctrl+P |
| Dừng | Ctrl+. |
| Thiết lập lưu tệp | Ctrl+K |
| Bộ lọc | Ctrl+F |
| Ẩn / hiện bảng điều khiển | Tab |
| Ẩn / hiện nhật ký | Ctrl+L |
| Menu chuột phải | nhấp chuột phải |
| Bảng phím tắt này | ? |
| Studio · Sketch Focus · Harvester | F1 · F2 · F3 |

Phím tắt không chạy khi đang gõ trong ô nhập liệu (trừ **Ctrl+Enter**). Bấm **?** trong Harvester để xem bảng này.

## Quản lý tải, phiên và cấu hình

- **Bắt đầu quét / Tạm dừng / Tiếp tục / Dừng / Thử lại lỗi**. Thanh tiến độ cho trang, ảnh quét và ảnh đã
  lưu; tốc độ tải; nhật ký lỗi (bấm *Nhật ký* để ẩn/hiện).
- Mỗi phiên được tự lưu (JSON) trong thư mục dữ liệu của ứng dụng. Thẻ **Lịch sử** liệt kê các phiên;
  phiên bị gián đoạn (đóng app khi đang chạy) hiện *Bị gián đoạn* và có nút **Tiếp tục quét**.
- **Lưu làm mặc định / Xuất JSON / Nhập JSON** cho toàn bộ cấu hình. Tệp JSON nhập vào luôn được kiểm tra
  lại và giới hạn giá trị.
- **Xóa bộ nhớ đệm** giải phóng ổ đĩa; ảnh chưa lưu sẽ được tải lại khi cần.

## Bảo mật và tôn trọng website

- Chỉ `http` / `https`. Chặn `file:`, `ftp:`, `javascript:`… và URL chứa tên đăng nhập / mật khẩu.
- **Chống SSRF**: chặn địa chỉ nội bộ / riêng tư (127.0.0.0/8, 10/8, 172.16/12, 192.168/16, 169.254/16
  gồm địa chỉ metadata đám mây, 100.64/10, IPv6 `::1`, `fc00::/7`, `fe80::/10`, IPv4-mapped…), tên máy
  nội bộ (`localhost`, `*.local`, `*.internal`…), và cổng hệ thống dưới 1024 (trừ 80/443). Mọi câu trả lời
  DNS được kiểm tra **lúc kết nối** (chặn DNS rebinding); mọi lần chuyển hướng được kiểm tra lại.
- Giới hạn: số kết nối đồng thời (mặc định 4), nghỉ giữa hai yêu cầu tới cùng máy chủ (mặc định 0,8 giây),
  timeout, dung lượng tối đa mỗi trang / mỗi ảnh / tổng, số trang, số ảnh, tối đa 5 lần chuyển hướng.
- Chỉ lưu tệp **là ảnh thật** (kiểm tra magic bytes). Trang lỗi HTML, tệp thực thi… bị từ chối.
- **robots.txt** luôn được tuân theo (RFC 9309, cả `Crawl-delay`), cho trang, CSS và ảnh. Nếu robots.txt
  trả lỗi máy chủ (5xx) hoặc không truy cập được thì website đó không được quét.
- Gặp **429 / 503** thì giảm tốc theo `Retry-After`. Gặp **401 / 403** thì dừng với mục đó. Ứng dụng không
  đăng nhập, không vượt CAPTCHA, tường phí hay cơ chế chặn truy cập.
- Cửa sổ dựng JavaScript chạy sandbox, phiên bộ nhớ riêng, không tải ảnh / font / media, từ chối popup,
  tải tệp và mọi quyền (camera, vị trí…), mọi yêu cầu cũng đi qua bộ lọc SSRF.
- Ảnh xem trước được phục vụ qua giao thức nội bộ `t17h://img/<sha256>` chỉ đọc bộ nhớ đệm.
- Bạn vẫn chịu trách nhiệm về bản quyền và điều khoản sử dụng của website khi dùng ảnh đã tải.

## Cấu trúc mã

| Tệp | Vai trò |
|---|---|
| `harvester/net-policy.cjs` | Kiểm tra URL, chặn địa chỉ nội bộ (SSRF) |
| `harvester/fetcher.cjs` | Tải HTTP(S) có giới hạn: DNS được kiểm tra, chuyển hướng, timeout, dung lượng, giải nén |
| `harvester/extract.cjs` | Tìm ảnh / liên kết trong HTML và CSS, đọc danh sách URL TXT/CSV |
| `harvester/robots.cjs` | Đọc và so khớp robots.txt |
| `harvester/probe.cjs` | Nhận diện định dạng và kích thước ảnh từ nội dung |
| `harvester/filters.cjs` | Bộ lọc AND/OR, từ khóa không dấu |
| `harvester/naming.cjs` | Đặt tên, đường dẫn Mode A/B, làm sạch, ghi không ghi đè |
| `harvester/config.cjs` | Cấu hình mặc định và kiểm tra JSON nhập vào |
| `harvester/job.cjs` | Một phiên: hàng đợi, quét, bộ nhớ đệm, chống trùng, lưu, tạm dừng / tiếp tục |
| `harvester/store.cjs` | Lịch sử phiên trên ổ đĩa |
| `electron/harvester-main.cjs` | IPC, hộp thoại chọn thư mục / tệp, giao thức xem trước |
| `electron/harvester-render.cjs` | Cửa sổ ẩn dựng trang JavaScript |
| `electron/preload.cjs` | API `window.T17Harvester` cho giao diện |
| `harvester-ui.js`, `harvester-ui.css` | Giao diện chế độ Harvester |

Kiểm thử: `tests/harvester.test.cjs` dựng một website giả lập trên máy (`tests/harvester-site.cjs`) và
kiểm tra quét, độ sâu, robots.txt, CSS, lazy-load, srcset, chống trùng, tệp giả, SSRF, chuyển hướng tới
mạng nội bộ, giới hạn dung lượng, path traversal, tên file, chống ghi đè, Mode A/B, metadata,
tạm dừng / tiếp tục / dừng, lưu và mở lại phiên. `scripts/harvester-smoke.cjs` chạy app Electron thật
(cần `xvfb-run` trên Linux) qua toàn bộ luồng giao diện, kể cả trang dựng bằng JavaScript.

## Giới hạn hiện tại

- Không hỗ trợ trang cần đăng nhập, cookie phiên, hay vượt CAPTCHA (cố ý).
- Kết nối đi thẳng tới website, **chưa dùng proxy hệ thống** (mạng công ty bắt buộc qua proxy sẽ không quét được).
- Phạm vi "subdomain" tính từ tên miền bạn nhập (bỏ `www.`), không dùng danh sách hậu tố công cộng:
  nhập `example.co.uk` thì gồm `*.example.co.uk`.
- Chế độ dựng JavaScript kiểm tra DNS trước khi Chromium kết nối, nên về lý thuyết vẫn có khe hở rất nhỏ
  với DNS rebinding trong cửa sổ dựng (chế độ thường không có khe hở này). Cửa sổ này cũng không tải ảnh
  nên lazy-load chờ ảnh tải xong mới chạy có thể bị bỏ sót.
- Ảnh chỉ có trong `srcset` của thẻ `<link rel=preload>` hoặc sinh ra bởi canvas / WebGL không được lấy.
- Xem trước trong thư viện phụ thuộc Chromium: HEIC / TIFF tải và lưu được nhưng không có hình xem trước;
  gửi sang Studio chỉ dùng được định dạng Chromium đọc được (GIF / SVG / AVIF / BMP được đổi sang PNG).
- Gửi sang Studio tối đa 20 ảnh mỗi lần, sang Sketch Focus một ảnh.
- Phiên rất lớn (hàng chục nghìn ảnh) làm tệp phiên JSON lớn; nên chia nhỏ theo phạm vi.
