# T17 Art Atelier 2.0 — vẽ tranh theo họa sĩ, xử lý riêng từng vùng

Art Atelier chuyển ảnh thành tranh theo phong cách họa sĩ bằng **thuật toán đặt từng nét cọ**, có nhận biết vùng: mặt, mắt, môi, tóc, bàn tay, cơ thể, quần áo, động vật, vật thể, chữ/số và nền. Mỗi vùng được vẽ theo quy tắc riêng thay vì một bộ lọc chung cho cả ảnh. Mọi thứ chạy offline trên máy, không sửa ảnh gốc.

> Trạng thái: **P1 xong** (Semantic Policy Engine, mặt + chữ, Monet, Van Gogh). P2 (tay / pose / thú, Hokusai, Tề Bạch Thạch), P3 (sửa vùng bằng Lasso/Brush, Artist Fusion, Depth/Scene) và P4 (tăng tốc, xuất, lưu dự án, QA) đang làm tiếp. Xem [báo cáo chất lượng](ATELIER_REPORT.md).

## 1. Dùng trong ứng dụng

1. Mở ảnh trong **Studio** (F1). Chọn **Van Gogh** hoặc **Monet** trong nhóm *Art Atelier · Họa sĩ* ở tab **Phong cách**.
2. Tab **Semantic** → **Phân tích ảnh (A)** để Semantic Vision tìm mặt, chữ, tay, người, thú… (cần cài module trong AI Module Manager). Không phân tích thì tranh vẫn vẽ được, chỉ là giống chế độ Classic.
3. Tab **Atelier**:
   - **Chế độ dựng**
     - *Classic*: một bộ quy tắc cho cả ảnh (giống bộ lọc thường). Dùng để so sánh.
     - *Semantic Assisted* (mặc định): mỗi vùng nhận biết được vẽ theo quy tắc riêng của họa sĩ.
     - *Region Directed*: vùng do bạn tự khoanh / tô, đổi họa sĩ từng vùng (phase 3, nút đang khóa).
   - **Mức áp dụng quy tắc vùng**: 0 = như Classic, 100 = áp dụng đủ.
   - **Vùng đã nhận biết**: danh sách vùng kèm độ tin cậy. Vùng yếu được ghi “yếu · giảm tác dụng” hoặc “quá yếu · bỏ qua”.
   - **Quy tắc vùng của <họa sĩ>**: chọn một loại vùng rồi chỉnh 9 thông số (bảng ở mục 3). Dấu `*` là giá trị đã đổi; nhấp đúp để về mặc định. Mọi thay đổi đều hoàn tác được (Ctrl+Z) và được lưu trong dự án `.t17proj` cùng cấu hình phong cách.
   - **Xem vùng**: tô màu bản đồ vùng lên ảnh (độ đậm = mức áp dụng), có chú thích.
   - **Lưu quy tắc (.json)** / **Nạp quy tắc…**: chia sẻ bộ quy tắc giữa các máy.
4. Tab **Điều chỉnh**: Cường độ, Chi tiết, Tương phản, Giữ màu, **Cỡ cọ**, **Nét xoáy / sóng**, **Độ dày sơn**, Nhấn nét viền, Vân giấy, Biến thể nét. Các thanh này dịch toàn bộ quy tắc; vùng vẫn giữ khác biệt của nó so với nền.

Nút **Trước / sau**, **Thư viện**, **Xuất ảnh** và Sketch Focus (vẽ lớp bằng phong cách Studio) đều dùng được với các họa sĩ.

## 2. Bốn họa sĩ (thuật toán riêng, không phải đổi màu)

Cả bốn dùng chung bộ vẽ nét cọ (`atelier/brush.js`): vẽ từ cọ to đến cọ nhỏ; mỗi lớp so bức tranh hiện tại với ảnh tham chiếu đã làm mờ, đặt nét ở chỗ sai khác nhiều nhất trong từng ô lưới, lấy màu tại đó và kéo nét theo trường hướng cho tới khi màu không còn khớp (ý tưởng vẽ nhiều lớp của Hertzmann 1998, mã viết mới). Mỗi nét có vệt lông cọ, đầu nét khô, độ dày sơn.

| Họa sĩ | Dựng hình | Nét cọ | Màu | Chất liệu |
|---|---|---|---|---|
| **Van Gogh** | nét theo hình khối; ở nền và vùng phẳng nét **xoáy** theo trường curl-noise | dài, đầy sơn, song song, đường viền vẽ bằng nét xanh Phổ | tăng độ bão hòa, bóng ngả **cobalt / ultramarine**, sáng ngả **vàng chrome**, xanh lá về viridian, mỗi nét lệch sắc nhẹ | impasto chiếu sáng từ trên trái, vân canvas |
| **Monet** | không viền (lost edges), dáng bằng mảng màu | chấm/nét ngắn dẹt, hướng lỏng quanh hình khối | high-key (không có đen), bóng **tím**, sáng **ấm**; **màu vỡ**: thỉnh thoảng một nét màu kế cận để mắt tự trộn | sơn mỏng, canvas lộ ra |
| **Hokusai** | P2 | | | |
| **Tề Bạch Thạch** | P2 | | | |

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

**Chưa có trong ứng dụng, không giả định**: Depth (độ sâu), Animal Face (mắt/tai/mõm thú), Scene Vision (trời/cây/nước). Bảng Atelier ghi rõ điều này; vùng tương ứng dùng quy tắc chung của họa sĩ.

## 5. Kiến trúc

```
atelier/policy.js      Semantic Policy Engine: bảng quy tắc mặc định, JSON, độ tin cậy, trường quy tắc theo điểm ảnh
atelier/region-map.js  Semantic Scene → lớp mask theo loại vùng (+ gợi ý hướng: đốt ngón, chi, dòng chữ)
atelier/brush.js       bộ vẽ nét cọ nhiều lớp, trường hướng (curl, trộn, theo gợi ý), impasto, canvas, bảo vệ cấu trúc
atelier/artists.js     Van Gogh, Monet (đăng ký như phong cách Studio, nhóm "artist")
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

## 7. Phát hiện khi đối chứng P1 (về Semantic Vision, không sửa trong P1)

Chạy bộ ảnh đối chứng với model thật cho thấy vài hạn chế của nhận diện mà Atelier phải chịu đựng an toàn:

- **Hand Vision** chạy theo lô ảnh không tìm ra bàn tay trong `thumb_up` / `victory` (chạy riêng `thumb_up` thì tìm được). Không có vùng tay thì tay được vẽ theo quy tắc chung. P2 sẽ xem lại.
- **Animal Vision** trả 0 kết quả trên ảnh chó mèo, trong khi Object Vision nhận ra đúng `cat` / `dog`. Atelier dùng nhãn thú của Object Vision làm vùng động vật (chỉ khung, giảm trọng số).
- **Human Pose** báo “người” trên ảnh chó mèo (0,65) và ảnh tên lửa (0,82). P2 sẽ đối chiếu pose với bằng chứng khác (segmentation, mặt, Object Vision `person`) trước khi tin.
- **OCR** chỉ tìm thấy dòng chữ đầu của bảng menu; dòng thứ hai (chữ đỏ nhỏ) không được bảo vệ nên vẫn bị nét cọ làm nhòe. Vùng chữ tự vẽ tay (Region Directed, P3) sẽ khắc phục trường hợp này.
