# T17 Art Atelier 2.0 — vẽ tranh theo họa sĩ, xử lý riêng từng vùng

Art Atelier chuyển ảnh thành tranh theo phong cách họa sĩ bằng **thuật toán đặt từng nét cọ**, có nhận biết vùng: mặt, mắt, môi, tóc, bàn tay, cơ thể, quần áo, động vật, vật thể, chữ/số và nền. Mỗi vùng được vẽ theo quy tắc riêng thay vì một bộ lọc chung cho cả ảnh. Mọi thứ chạy offline trên máy, không sửa ảnh gốc.

> Trạng thái: **P1–P4 xong** (v0.12.0): Semantic Policy Engine, mặt / chữ / tay / pose / thú, 4 họa sĩ, Region Directed bằng Lasso / Cọ / Tẩy, Artist Fusion, độ sâu ước lượng, bản nháp xem trước nhanh, lưu trong `.t17proj`. Xem [báo cáo chất lượng](ATELIER_REPORT.md).

## 1. Dùng trong ứng dụng

1. Mở ảnh trong **Studio** (F1). Chọn **Van Gogh**, **Monet**, **Hokusai** hoặc **Tề Bạch Thạch** trong nhóm *Art Atelier · Họa sĩ* ở tab **Phong cách**.
2. Tab **Semantic** → **Phân tích ảnh (A)** để Semantic Vision tìm mặt, chữ, tay, người, thú… (cần cài module trong AI Module Manager). Không phân tích thì tranh vẫn vẽ được, chỉ là giống chế độ Classic.
3. Tab **Atelier**:
   - **Chế độ dựng**
     - *Classic*: một bộ quy tắc cho cả ảnh (giống bộ lọc thường). Dùng để so sánh.
     - *Semantic Assisted* (mặc định): mỗi vùng nhận biết được vẽ theo quy tắc riêng của họa sĩ.
     - *Region Directed*: như Semantic Assisted, cộng thêm vùng do bạn tự khoanh / tô; mỗi vùng có loại, quy tắc và họa sĩ riêng (xem mục 1b).
   - **Mức áp dụng quy tắc vùng**: 0 = như Classic, 100 = áp dụng đủ.
   - **Vùng đã nhận biết**: danh sách vùng kèm độ tin cậy. Vùng yếu được ghi “yếu · giảm tác dụng” hoặc “quá yếu · bỏ qua”.
   - **Quy tắc vùng của <họa sĩ>**: chọn một loại vùng rồi chỉnh 9 thông số (bảng ở mục 3). Dấu `*` là giá trị đã đổi; nhấp đúp để về mặc định. Mọi thay đổi đều hoàn tác được (Ctrl+Z) và được lưu trong dự án `.t17proj` cùng cấu hình phong cách.
   - **Xem vùng**: tô màu bản đồ vùng lên ảnh (độ đậm = mức áp dụng), có chú thích.
   - **Lưu quy tắc (.json)** / **Nạp quy tắc…**: chia sẻ bộ quy tắc giữa các máy.
   - **Artist Fusion**: chọn họa sĩ thứ hai, **Tỉ lệ** và **Hòa màu hai bức**. Hai họa sĩ chia nhau từng mảng tranh (mép mảng có nét cọ), màu của họa sĩ thứ hai được kéo về bảng màu của bức chính.
   - **Độ sâu ước lượng**: phối cảnh xa gần, phần xa vẽ nét to, mềm, nhạt hơn. Ứng dụng **không có model độ sâu**; đây là ước lượng từ độ nét, vị trí trong khung và chủ thể nhận biết được, có thể sai với ảnh chụp từ trên xuống.

### 1b. Region Directed: tự khoanh vùng

1. Chế độ **Region Directed** → **+ Vùng mới** (bật Lasso) hoặc **Từ vùng có sẵn…** (bắt đầu từ một vùng Semantic Vision đã nhận biết, ví dụ khuôn mặt).
2. Trên ảnh: **Lasso** giữ chuột khoanh quanh vùng (giữ **Alt** khi khoanh để bỏ bớt); **Cọ** tô thêm; **Tẩy** tô để xóa. Cỡ cọ: thanh trượt, phím **[ ]**, hoặc Alt + lăn chuột. **Esc** / **Enter** / nút **Xong** để thôi vẽ. Lúc vẽ, bản đồ vùng tự hiện; thôi vẽ thì trở lại như cũ.
3. Vùng đang chọn: tên, **Loại** (mặt, mắt, chữ, tay, nền…: quyết định quy tắc gốc), **Họa sĩ** (như cả tranh, hoặc một họa sĩ khác cho riêng vùng này), Bảo vệ cấu trúc / Giữ chi tiết / Độ trừu tượng / Giữ màu riêng (dấu `*`, nhấp đúp để bỏ), **Viền mềm**, Ẩn / Xóa vùng.
4. Vùng tự vẽ được tin cậy hoàn toàn (không phụ thuộc độ tin cậy nhận diện). Mỗi nét khoanh / tô là một bước Ctrl+Z; vùng được lưu theo từng ảnh trong `.t17proj`.
5. Ví dụ hay dùng: OCR bỏ sót một dòng chữ → khoanh cả bảng chữ, Loại = Chữ / số; muốn nền theo Hokusai trong bức Van Gogh → khoanh nền, Họa sĩ = Hokusai.
4. Tab **Điều chỉnh**: Cường độ, Chi tiết, Tương phản, Giữ màu, **Cỡ cọ**, **Nét xoáy / sóng**, **Độ dày sơn**, Nhấn nét viền, Vân giấy, Biến thể nét. Các thanh này dịch toàn bộ quy tắc; vùng vẫn giữ khác biệt của nó so với nền.

Họa sĩ vẽ chậm hơn bộ lọc thường (vài giây cho ảnh xem trước 1200 px): Studio hiện ngay một **bản nháp** độ phân giải thấp rồi thay bằng bản chi tiết.

Nút **Trước / sau**, **Thư viện**, **Xuất ảnh** và Sketch Focus (vẽ lớp bằng phong cách Studio) đều dùng được với các họa sĩ.

## 2. Bốn họa sĩ (thuật toán riêng, không phải đổi màu)

Van Gogh, Monet và nét bút của Tề Bạch Thạch dùng chung bộ vẽ nét cọ (`atelier/brush.js`): vẽ từ cọ to đến cọ nhỏ; mỗi lớp so bức tranh hiện tại với ảnh tham chiếu đã làm mờ, đặt nét ở chỗ sai khác nhiều nhất trong từng ô lưới, lấy màu tại đó và kéo nét theo trường hướng cho tới khi màu không còn khớp (ý tưởng vẽ nhiều lớp của Hertzmann 1998, mã viết mới). Mỗi nét có vệt lông cọ, đầu nét khô, độ dày sơn.

| Họa sĩ | Dựng hình | Nét cọ | Màu | Chất liệu |
|---|---|---|---|---|
| **Van Gogh** | nét theo hình khối; ở nền và vùng phẳng nét **xoáy** theo trường curl-noise | dài, đầy sơn, song song, đường viền vẽ bằng nét xanh Phổ | tăng độ bão hòa, bóng ngả **cobalt / ultramarine**, sáng ngả **vàng chrome**, xanh lá về viridian, mỗi nét lệch sắc nhẹ | impasto chiếu sáng từ trên trái, vân canvas |
| **Monet** | không viền (lost edges), dáng bằng mảng màu | chấm/nét ngắn dẹt, hướng lỏng quanh hình khối | high-key (không có đen), bóng **tím**, sáng **ấm**; **màu vỡ**: thỉnh thoảng một nét màu kế cận để mắt tự trộn | sơn mỏng, canvas lộ ra |
| **Hokusai** | tranh khắc gỗ: **mảng phẳng** theo vùng màu, chia 3–7 bậc sáng tối theo độ chi tiết; nền và vùng phẳng có **đường sóng** (đường đồng mức của trường nhiễu kéo theo dòng curl) | không có nét cọ: **đường bản khắc** (key block) màu chàm đậm, dày mỏng không đều như dao khắc | bảng màu in giới hạn (xanh Phổ, chàm, son, nâu, kem), dải **bokashi** xanh Phổ chuyển dần ở trời | vân gỗ, giấy |
| **Tề Bạch Thạch** | tả ý: chỉ vẽ chủ thể và mảng tối lớn, phần còn lại để **giấy trắng (lưu bạch)** | 4–5 bậc mực (mặc phân ngũ sắc), mực **loang** ở mép, vài nét bút dài đầu nét **phi bạch** (khô) | điểm màu son / thổ hoàng / chàm ở chỗ ảnh có màu bão hòa | giấy Tuyên, con dấu đỏ trừu tượng (không có chữ thật) |

Đây là diễn giải kỹ thuật vẽ của các họa sĩ bằng thuật toán, không sao chép một bức tranh cụ thể nào.

## 3. Semantic Policy Engine

Một **chính sách** (policy) gồm quy tắc chung của họa sĩ (`global`) và quy tắc cho từng loại vùng (`classes`). Mọi giá trị 0..1:

| Khóa | Ý nghĩa |
|---|---|
| `detail` | Giữ chi tiết: cọ nhỏ nhất được phép dùng ở vùng này và ngưỡng vẽ lại (1 = cọ mảnh nhất, sửa cả khác biệt nhỏ) |
| `stroke` | Cường độ nét cọ: độ phủ và lượng sơn |
| `length` | Độ dài nét (0 = chấm, 1 = nét dài) |
| `abstraction` | Độ trừu tượng (gom màu, mất biên) |
| `color` | Giữ màu gốc (1 = màu ảnh, 0 = bảng màu họa sĩ) |
| `texture` | Vệt lông cọ, độ dày sơn, canvas |
| `edge` | Nét viền của họa sĩ dọc biên thật của vùng |
| `protect` | Bảo vệ cấu trúc: đưa lại chi tiết sáng tối của ảnh gốc (mắt, môi, nét chữ, khớp ngón tay) lên trên lớp sơn |
| `swirl` | Nét theo phong cách (xoáy Van Gogh, sóng Hokusai) thay cho hướng của ảnh |

Loại vùng (ưu tiên thấp → cao, vùng sau thắng khi chồng nhau): `background, object, animal, person, clothes, skin, hair, hand, animalDetail, face, brows, nose, eyes, lips, text`.

Tệp JSON (Lưu quy tắc tạo ra bản đầy đủ; khi nạp chỉ cần phần muốn đổi):

```json
{
  "schema": "t17.atelier-policy", "version": 1, "artist": "vangogh",
  "global": { "swirl": 0.6 },
  "classes": { "eyes": { "detail": 1, "protect": 0.8 }, "background": { "abstraction": 0.7 } },
  "minConfidence": { "face": 0.55 }
}
```

Tệp nạp vào được làm sạch (`sanitizePolicy`): chỉ nhận khóa đã biết, kẹp giá trị 0..1, từ chối schema khác.

### Cách quy tắc được áp dụng (an toàn khi thiếu model / nhận diện yếu)

- Region Map (`atelier/region-map.js`) đổi Semantic Scene thành các lớp mask mềm cho từng loại vùng.
- Policy Engine (`atelier/policy.js → fields`) trộn quy tắc theo từng điểm ảnh: bắt đầu bằng quy tắc chung, mỗi vùng kéo giá trị về quy tắc của nó theo **mask × độ tin cậy × mức áp dụng**.
- **Độ tin cậy**: dưới `minConfidence` (vd. mặt 0,5) vùng không có tác dụng; từ đó tăng dần tới đủ tác dụng ở +0,25. Vùng do người dùng vẽ luôn tin cậy.
- **Thiếu module** → không có vùng đó → điểm ảnh dùng quy tắc chung (= Classic). Ảnh chưa phân tích vẽ giống hệt Classic (có test).
- Vùng chỉ có khung (Object Vision, thú không có mask) được làm mềm và giảm trọng số còn 50–55%.
- Nét cọ **dừng ở ranh giới vùng**, nên nét nền không đè qua mặt hay dòng chữ.

## 4. Nguồn nhận biết vùng (chỉ dùng module có thật)

| Vùng | Lấy từ | Ghi chú |
|---|---|---|
| mặt, mắt, lông mày, mũi, môi | Human Face Vision + Face Details (478 điểm, 13 bộ phận) | bộ phận nhỏ được nới rộng chút để có lề cho nét cọ |
| tóc, da, quần áo, người | Person Segmentation (mask điểm ảnh) | |
| bàn tay | Hand Vision (21 điểm: lòng bàn tay + từng đốt ngón) | hướng đốt ngón cũng định hướng nét |
| cơ thể | Human Pose (33 điểm: thân + tay chân) | hướng chi định hướng nét |
| động vật | Animal Vision (mask) hoặc nhãn thú của Object Vision (chỉ khung) | |
| vật thể | Object Vision (chỉ khung) | trọng số thấp |
| chữ / số | Text & Number Vision (khung từng từ) | |

**Chưa có trong ứng dụng, không giả định**: Depth (độ sâu; Atelier chỉ có ước lượng heuristic, ghi rõ là ước lượng), Animal Face (mắt/tai/mõm thú), Scene Vision (trời/cây/nước). Bảng Atelier ghi rõ điều này; vùng tương ứng dùng quy tắc chung của họa sĩ.

## 5. Kiến trúc

```
atelier/policy.js      Semantic Policy Engine: bảng quy tắc mặc định, JSON, độ tin cậy, trường quy tắc theo điểm ảnh
atelier/region-map.js  Semantic Scene → lớp mask theo loại vùng (+ gợi ý hướng: đốt ngón, chi, dòng chữ)
atelier/brush.js       bộ vẽ nét cọ nhiều lớp, trường hướng (curl, trộn, theo gợi ý), impasto, canvas, bảo vệ cấu trúc
atelier/artists.js     Van Gogh, Monet (đăng ký như phong cách Studio, nhóm "artist")
atelier/artists-east.js  Hokusai (tranh khắc gỗ), Tề Bạch Thạch (thủy mặc tả ý)
atelier/fusion.js      Artist Fusion (cả tranh / từng vùng, hòa màu YIQ, mép nét cọ) và độ sâu ước lượng (heuristic)
atelier/atelier-ui.js  tab Atelier, xem vùng; atelier-ui.css
scripts/atelier-scenes.cjs  tạo Semantic Scene của bộ ảnh đối chứng bằng model thật (Electron)
scripts/atelier-report.cjs  dựng Classic vs Semantic cùng tham số, đo SSIM / tương quan biên / OCR → ATELIER_REPORT.md
scripts/atelier-smoke.cjs   kiểm thử giao diện trong app thật
scripts/lib/atelier-metrics.cjs  thước đo dùng chung cho test và báo cáo
tests/atelier.test.cjs      unit + integration test
```

- Tái dùng engine sẵn có: `E.scene` (tone, flow theo structure tensor, edges, cache), `E.gaussian`, `E.noiseField`, `E.handLine`, `E.maxFilter`.
- Các họa sĩ là phong cách Studio thường (`T17Engine.registry`), nên chạy trong luồng nền (`filters-worker.js`), trong lớp Sketch Focus (`focus-worker.js`), thư viện, xuất ảnh. Studio gửi kèm Semantic Scene của ảnh trong cấu hình (`cfg.atelier`), bản đồ vùng được cache theo ảnh + kích thước.
- Với phong cách họa sĩ, Studio **không** chạy thêm lượt “mặt dịu / giữ chữ” cũ của Semantic Vision: Atelier dùng kết quả nhận diện ngay trong lúc vẽ.
- Ảnh gốc không bị sửa; cấu hình (chế độ, mức áp dụng, quy tắc) nằm trong cấu hình phong cách nên Ctrl+Z và `.t17proj` giữ được.

## 6. Kiểm thử

```
npm test                                      # gồm tests/atelier.test.cjs
npm run packs                                 # model thật (một lần)
xvfb-run -a node scripts/atelier-scenes.cjs   # cảnh nhận diện của bộ ảnh đối chứng
node scripts/atelier-report.cjs --report docs/ATELIER_REPORT.md
xvfb-run -a node scripts/atelier-smoke.cjs    # giao diện trong app thật
```

Bộ ảnh đối chứng (không commit ảnh gốc): ảnh mẫu trong wheel scikit-image (`astronaut`, `chelsea`, `coffee`, `rocket`, `motorcycle_left`) và ảnh thử nghiệm của MediaPipe trên storage.googleapis.com/mediapipe-assets (`thumb_up`, `victory`, `pose`, `cats_and_dogs`); bảng menu chữ tiếng Việt được vẽ lên ảnh `coffee`.

## 7. Phát hiện khi đối chứng P1–P2 (về Semantic Vision, không sửa trong Atelier)

Chạy bộ ảnh đối chứng với model thật cho thấy vài hạn chế của nhận diện mà Atelier phải chịu đựng an toàn:

- **Hand Vision** và **Animal Vision** chỉ tìm được ở ảnh **đầu tiên** của một phiên: chạy nhiều ảnh liên tiếp thì từ ảnh thứ hai trở đi trả 0 kết quả (chạy riêng từng ảnh thì tìm được). Script đối chứng dùng `--fresh` (mở lại app cho từng ảnh) để tránh lỗi này; người dùng mở ảnh mới trong cùng phiên sẽ gặp lỗi đó. Đây là lỗi của Semantic Vision, cần sửa ở module đó.
- **Animal Vision** trả 0 kết quả trên ảnh chó mèo, trong khi Object Vision nhận ra đúng `cat` / `dog`. Atelier dùng nhãn thú của Object Vision làm vùng động vật (chỉ khung, giảm trọng số).
- **Human Pose** báo “người” trên ảnh chó mèo (0,65) và ảnh kiến trúc / tên lửa (0,82). Từ P2, pose chỉ được tin đủ khi có bằng chứng khác chồng lên (mặt, segmentation người/da, Object Vision `person`, bàn tay); nếu không, trọng số chỉ còn 0,3.
- **Face Vision** báo 2 “mặt” trên ảnh chó mèo; Person Segmentation cũng báo người ở đó. Atelier vẫn vẽ các vùng này theo quy tắc mặt (chỉ ảnh hưởng ảnh đó).
- **Object Vision**: khung vật thể to (bàn, cốc) có thể trùm lên dòng chữ chưa được OCR nhận ra; trong Tề Bạch Thạch, vùng vật thể được vẽ mực nên dòng chữ thứ hai của bảng menu bị chấm màu đè lên.
- **OCR** chỉ tìm thấy dòng chữ đầu của bảng menu; dòng thứ hai (chữ đỏ nhỏ) không được bảo vệ nên vẫn bị nét cọ làm nhòe. Vùng chữ tự vẽ tay (Region Directed, P3) sẽ khắc phục trường hợp này.
