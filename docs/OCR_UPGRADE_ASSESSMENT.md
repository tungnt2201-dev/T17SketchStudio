# T17 OCR Pro: đánh giá và đề xuất nâng cấp OCR (giai đoạn A + PoC)

Ngày 19/12/2026 · nhánh `claude/project-thread-91qw15` · app đang ở v0.8.0 (main)

> Tóm tắt: OCR hiện tại (Tesseract) đọc chữ in tốt nhưng **không đọc được chữ viết tay**. Trên ảnh thật của người dùng, nó sai 65–76% ký tự. Tiền xử lý và sửa dấu chỉ cải thiện vài điểm. Thử nghiệm với **VietOCR** (Apache-2.0, chạy offline qua ONNX, dùng kèm bộ tách dòng mới) cho kết quả tốt hơn rõ rệt ở mọi nhóm ảnh: trên ảnh thật còn sai **48%**, trên ảnh mô phỏng sai **2,0%** (Tesseract sai 6,9%). Đề xuất: giữ Tesseract làm engine nhẹ mặc định, thêm VietOCR làm **gói cài thêm "Handwriting OCR"**, và làm lại bước xem và sửa kết quả OCR. Chữ viết tay vẫn sẽ cần người sửa lại, vì không có engine offline nào đọc đúng hoàn toàn.

## 1. Hiện trạng

| Phần | Hiện tại | Đánh giá |
|---|---|---|
| Engine | Tesseract 5 LSTM qua tesseract.js 7 (WASM SIMD), Web Worker | Giữ làm engine nhẹ (chữ in, số) |
| Model | `tessdata_fast` vie + eng (0,5 + 4 MB), gói `.t17model` có SHA-256 | Giữ. `tessdata_best` (12 MB) **không** tốt hơn (mục 4) |
| Tiền xử lý | Phóng to ảnh nhỏ ≤ 2×, giới hạn 3600 px, Tesseract tự nhị phân hóa | Smart Scan đã có nắn trang, xóa ô ly/chấm, nhưng OCR chỉ dùng chế độ trang (PSM 3) |
| Bố cục | Tesseract tự tìm khối/dòng (PSM 3) | Dễ nhầm hình vẽ là chữ, khung chữ lệch trên trang có hình vẽ (ảnh chụp màn hình của bạn) |
| Lọc | Bỏ từ có tin cậy < 45% | Làm mất chữ trên trang viết tay; bỏ luôn dấu `=` |
| Sửa kết quả | Mỗi dòng một ô nhập; sửa xong thì mất khung từng từ nếu số từ đổi | Chạy lại OCR sẽ **ghi đè** phần đã sửa |
| Xuất | TXT, PDF tìm kiếm được (Type 3, ToUnicode, NFC) | Unicode tiếng Việt đúng. Cần kiểm thêm bằng nhiều trình đọc |
| Cache | Theo ảnh + cấu hình scan + ngôn ngữ | Ổn |

Nguyên nhân lỗi chính trên ảnh của bạn:
1. **Mô hình**: Tesseract được huấn luyện bằng chữ in, nên chữ viết tay gần như không đọc được (mục 4). Đây là nguyên nhân chính.
2. **Bố cục**: hình vẽ, mũi tên, ô ly/chấm bị coi là chữ. Dấu thanh viết tay to, cách xa chữ, nên bị tách thành "dòng" riêng.
3. **Độ phân giải**: ảnh thử là ảnh chụp màn hình (500–1270 px), chữ chỉ cao khoảng 12–20 px. Ảnh gốc từ điện thoại sẽ tốt hơn.

## 2. Bộ kiểm thử (OCR Benchmark Lab)

- `bench/ocr-vi/gt-*.txt`: 6 trang, 60 câu tiếng Việt **viết riêng cho dự án** (ghi chú công trình, đời thường, công việc, bài văn, công thức nấu ăn, đơn từ; có số, ngày, đơn vị, số điện thoại).
- `scripts/ocr-bench-make.cjs` dựng **180 ảnh mô phỏng**, có thể dựng lại bất cứ lúc nào. Dùng 9 font SIL OFL có hỗ trợ tiếng Việt, mỗi file được khóa bằng SHA-256:
  - chữ in: sạch, nhỏ và mờ;
  - chữ tay mô phỏng: sạch, nhỏ, lẫn hình vẽ, "messy" (từng chữ lệch, trang bị bóp méo đàn hồi);
  - chữ thảo.
- **Ảnh thật**: 8 ảnh sổ tay và bản vẽ hiện trường của người dùng, cắt 8 vùng chữ (khoảng 45 dòng). Chữ đúng do Claude gõ lại và **cần người dùng xác nhận**. Ảnh và chữ đúng là dữ liệu riêng, chỉ để trong `.cache/bench/real-samples`, **không commit**.
- `scripts/ocr-bench.cjs` đo CER, WER, "letters" (CER sau khi bỏ hết dấu, để tách lỗi dấu khỏi lỗi chữ cái) và thời gian. Có `--scan MODE` để chấm sau Smart Scan, và `--external` để chấm engine khác.

Giới hạn: chữ tay mô phỏng bằng font dễ hơn chữ tay thật nhiều. Bộ ảnh thật còn nhỏ, độ phân giải thấp, chỉ có một người viết. Vì vậy kết luận định lượng dựa chủ yếu vào **chênh lệch giữa các engine trên cùng ảnh**, không dựa vào con số tuyệt đối.

Chưa đo: peak RAM, độ chính xác bounding box (chưa có nhãn khung), bảng và nhiều cột. Các mục này để sang giai đoạn C hoặc P1.

## 3. Công nghệ đã khảo sát

| Giải pháp | Giấy phép | Chữ tay VN | Kích thước | Offline trong Electron | Kết luận |
|---|---|---|---|---|---|
| Tesseract `tessdata_fast` (hiện tại) | Apache-2.0 | Rất kém | 0,5 MB/ngôn ngữ | Có | **Giữ** làm engine nhẹ |
| Tesseract `tessdata_best`, `script/Vietnamese` | Apache-2.0 | Rất kém | 12 MB | Có (cần core simd-lstm) | **Không dùng**: không tốt hơn bản fast |
| **VietOCR** `vgg_transformer` (pbcquoc/vietocr) | Apache-2.0 (code và weights cùng repo) | Có huấn luyện (10 triệu ảnh, gồm chữ tay và scan thật) | 152 MB fp32, **68 MB** sau khi nén | Có, qua ONNX + onnxruntime-web (MIT, WASM 11 MB) | **Chọn cho PoC**, kết quả mục 4 |
| VietOCR `vgg_seq2seq` | Apache-2.0 | Có | 90 MB | Có | Kém hơn transformer trên ảnh thật (lặp chữ) |
| vnhtr (VGG-Transformer/TrOCR + Rethinking Head) | MIT (code) | Chuyên chữ tay | Weights phải xin qua email | — | Chưa dùng được (không có weights công khai) |
| TrOCR fine-tune tiếng Việt | MIT (code), weights không rõ giấy phép | Tốt | 334M+ tham số (~1,3 GB) | Nặng | **Không** (quá nặng, giấy phép không rõ) |
| PaddleOCR (PP-OCR det + rec latin) | Apache-2.0 | Chữ in | det ~5 MB, rec ~10 MB | Có (ONNX) | P1: có thể dùng bộ phát hiện dòng nếu bộ tách dòng mới không đủ |
| docTR / OnnxTR | Apache-2.0 | Chữ in | 15–50 MB | Có (ONNX) | Không ưu tiên |
| `langdata_lstm/vie.wordlist` (Tesseract) | Apache-2.0 | — | 43 KB | Có | **Dùng** làm từ điển sửa dấu |
| underthesea, pyvi | Apache-2.0 / MIT | — | Python | Không chạy trong app | Chỉ tham khảo |
| duyet/vietnamese-wordlist | **GPL** | — | — | — | **Không dùng** (giấy phép) |

Không dùng mã của các repo trên. Bộ tách dòng, bộ sửa dấu theo âm tiết và bộ chấm điểm đều tự viết. Từ VietOCR chỉ lấy weights (Apache-2.0); mô hình được chuyển sang ONNX bằng script tự viết.

## 4. Kết quả đo

### 4.1 Ảnh thật (8 vùng chữ, khoảng 45 dòng, ảnh chụp màn hình độ phân giải thấp)

| Phương án | CER | WER | CER bỏ dấu |
|---|---|---|---|
| OCR hiện tại (Tesseract, ảnh gốc) | 76,1% | 94,8% | 74,2% |
| Smart Scan (viết tay) → Tesseract | 66,7% | 91,1% | 64,1% |
| Smart Scan → tách dòng mới → Tesseract | 68,0% | 90,2% | 65,4% |
| Như trên + sửa dấu tiếng Việt | 67,8% | 89,5% | 65,2% |
| Tách dòng mới (không Smart Scan) → VietOCR | 65,1% | 92,5% | — |
| **Smart Scan → tách dòng mới (dòng sạch) → VietOCR, ONNX fp32** | **48,0%** | **84,3%** | 43,2% |
| Như trên, model nén 68 MB (encoder int8 + decoder fp32) | 49,1% | 87,5% | 44,8% |
| Như trên, model nén toàn bộ int8 (40 MB) | 52,6–54,6% | 88% | — |

Ví dụ một dòng, chữ đúng là "Lạt thít nhựa = 200 Cái": Tesseract đọc ra "+ xi sa bài", còn VietOCR đọc ra "t lạt thi nhựa - son cái".

### 4.2 Ảnh mô phỏng (180 trang, 1.830 dòng)

| Nhóm | Tesseract hiện tại | Tesseract + sửa dấu | **VietOCR + tách dòng mới** |
|---|---|---|---|
| Chữ in sạch | 1,4% | 1,4% | **0,3%** |
| Chữ in nhỏ/mờ | 1,4% | 1,3% | **0,4%** |
| Chữ tay sạch | 3,8% | 3,5% | **0,7%** |
| Chữ tay nhỏ | 3,7% | 3,5% | **1,3%** |
| Chữ tay lẫn hình vẽ | 3,9% | 3,7% | 4,0% (khung vẽ còn sót bị đọc thành ký tự) |
| Chữ tay "messy" | 9,6% | 9,2% | **2,5%** |
| Chữ thảo | 36,8–38,1% | 35,6–37,4% | **2,0–6,1%** |
| **Tất cả (CER / WER)** | 6,9% / 21,5% | 6,6% / 20,3% | **2,0% / 6,0%** |

`tessdata_best` (12 MB) cho tổng CER 7,1% (bản fast là 6,9%) và chậm hơn 3 lần, nên không nâng cấp lên bản này.

### 4.3 Tốc độ và dung lượng (CPU)
- Tesseract: khoảng 0,5 giây cho một trang mô phỏng.
- VietOCR ONNX: khoảng 0,35–0,5 giây mỗi dòng (onnxruntime Python, 4 luồng). Trong app (WASM, 1–4 luồng) ước tính 0,5–2 giây mỗi dòng, tức một trang 15 dòng mất khoảng 10–30 giây. Sẽ đo lại trong Electron ở giai đoạn C.
- Gói đề xuất: runtime onnxruntime-web khoảng 11 MB và model VietOCR khoảng 68 MB. Cả hai là **gói tùy chọn**, không nằm trong EXE.

### 4.4 Các bước khác
- **Sửa dấu tiếng Việt** (`vision/vi-text.js`): kiểm tra âm tiết theo luật chính tả (phụ âm đầu + vần + thanh; vần tắc -p -t -c -ch chỉ đi với thanh sắc/nặng; k/gh/ngh...). Chỉ sửa từ **không thể là âm tiết tiếng Việt**, chọn âm tiết gần nhất trong từ điển (sai dấu, sai mũ, chữ trông giống nhau). Sửa O→0, l→1 trong số. Kết quả: WER chữ tay giảm khoảng 1 điểm và không làm hỏng chữ in. Đã bỏ một quy tắc làm hỏng từ đúng như "muống" và "mướt".
- **NFC**: mọi đầu ra đều được chuẩn hóa NFC. PDF đã ghi NFC kèm ToUnicode.
- **Tách dòng mới** (`vision/ocr-prep.js`): chuẩn hóa nền, bỏ nét vẽ (quá dài, quá cao, quá mảnh), tìm dòng theo mật độ mực, gom dấu thanh về dòng bên dưới, và cắt **ảnh dòng sạch** (chỉ giữ mực của dòng đó). Tesseract không được lợi từ bộ tách dòng này, vì chế độ trang của nó đã tốt với chữ in. Nhưng VietOCR **bắt buộc** cần nó: không có dòng sạch, VietOCR chỉ đạt 65–76%.

## 5. Kiến trúc đề xuất

```
Ảnh → Smart Scan (nắn, xóa ô ly/chấm) → tách dòng (ocr-prep) ─┬→ Tesseract (OCR Lite, mặc định, chữ in/số)
                                                               └→ VietOCR ONNX (Handwriting OCR, gói cài thêm)
     → sửa dấu tiếng Việt (vi-text, tắt được) → dữ liệu OCR chuẩn (JSON) → Xem & sửa → PDF / TXT / JSON
```

- **Chọn engine**: Tự động / Chữ in / Chữ viết tay. Chế độ Tự động dùng VietOCR khi gói đã cài và trang là ảnh viết tay (chế độ Smart Scan "viết tay" hoặc Tesseract tin cậy thấp), còn lại dùng Tesseract.
- **So sánh khi cần**: với dòng có độ tin cậy thấp, cho xem kết quả của engine còn lại. Không tự ghép hai kết quả mâu thuẫn; người dùng chọn.
- **Dữ liệu OCR chuẩn**: mỗi dòng có `text`, `raw`, `bbox`, `words[]`, `conf`, `engine` (id + version của model), `changes` (các chỗ đã tự sửa) và `status: auto|confirmed|edited`. Dữ liệu này dùng chung cho Smart Scan PDF, Semantic Vision (bảo vệ vùng chữ), Art Atelier, CAD sau này và tìm kiếm offline.
- **Xem & sửa**: bấm vào một dòng để xem ảnh dòng phóng to và chữ OCR; dòng tin cậy thấp được tô màu; phím lên/xuống để duyệt nhanh nhiều trang. Phần đã sửa hoặc đã xác nhận **không bị ghi đè** khi chạy lại OCR. Xuất PDF, TXT, JSON theo nội dung đã xác nhận.

## 6. Lộ trình

**P0 (giai đoạn C, đề xuất làm ngay):**
1. Gói `t17.runtime.onnx` (onnxruntime-web WASM, MIT) và gói `t17.handwriting-vi` (VietOCR ONNX khoảng 68 MB, SHA-256, cài và gỡ qua AI Module Manager).
2. Pipeline OCR mới trong worker: Smart Scan → tách dòng → engine, có thể hủy, nạp lười, dùng CPU.
3. Sửa dấu tiếng Việt và gói từ điển `vie.wordlist` (43 KB, Apache-2.0).
4. Dữ liệu OCR chuẩn và Xem & sửa (giữ phần đã sửa, đánh dấu tin cậy thấp, ảnh dòng phóng to). Xuất TXT, JSON, PDF.
5. Test: bench, unit, E2E Electron, kiểm PDF bằng pdftotext/pdf.js. Build Windows portable.

**P1:** so sánh hai engine trên từng dòng; đo RAM và tốc độ trong Electron; chấm khung chữ; nhận dạng bảng, nhiều cột, ký hiệu kỹ thuật (Technical OCR); tách dòng nghiêng bằng dải dọc.

**P2:** fine-tune VietOCR bằng các trang sổ tay người dùng đã xác nhận (chỉ khi P0 chưa đủ và có đủ dữ liệu); thêm bộ phát hiện dòng PP-OCR nếu bộ tách dòng gặp trang phức tạp.

**Không nên làm:** đổi sang `tessdata_best`; TrOCR hoặc VLM lớn (nặng, giấy phép không rõ); đưa model vào EXE; tự động ghép kết quả nhiều engine; dùng OCR trên cloud.

## 7. Cần người dùng
- Xác nhận chữ đúng của 8 vùng ảnh, hoặc sửa những chỗ Claude đọc sai.
- Nếu được, gửi **ảnh gốc độ phân giải đầy đủ** (không phải ảnh chụp màn hình) để đo lại.
- Duyệt phương án P0.

## 8. Giai đoạn C (v0.10) — đã làm gì, đo lại

P0 đã được duyệt và triển khai: xem [OCR_UPGRADE.md](OCR_UPGRADE.md) (hướng dẫn) và [OCR_E2E.md](OCR_E2E.md) (kiểm thử trong app).

- **Nén model khác với PoC.** onnxruntime-web không có toán tử `ConvInteger`, nên bản encoder int8 động của PoC
  không chạy được trong app. Thay bằng nén **chỉ trọng số** (int8 + tỉ lệ theo kênh + `DequantizeLinear`, tính toán
  vẫn float32): 29,4 + 11,1 MB, chạy được trên WebAssembly. Ảnh thật: CER 49,1% (fp32 47,5%); tổng hợp: 1,9%.
- **Đo lại bằng chính code JS của app** (`ocr-bench.cjs --configs hand+vi+lex`, onnxruntime-web trong Node, cùng
  pipeline Smart Scan Viết tay → tìm dòng → VietOCR → sửa dấu + từ điển): ảnh thật **CER 48,9%** so với 66,5% của
  v0.9; chữ đúng đã cập nhật theo góp ý của người dùng (vùng 1).
- Sửa dấu thêm luật "uơ / ưo trước phụ âm cuối = ươ" (`nguời` → `người`, `đuờng` → `đường`). Đường kẻ ngang mảnh
  dài được coi là nét vẽ, không thành dòng chữ (không ảnh hưởng số đo ảnh thật).
- Tesseract giữ nguyên bố cục trang như v0.9 (đo tốt nhất cho chữ in), thêm bước sửa dấu và từ điển.

## 9. P1 đã làm (v0.10.2)

- Thước đo mới cho ảnh nguyên trang: `npm run ocr:bench -- --samples .cache/bench/real-pages --scan handwriting --unordered`
  ghép dòng đọc ra với dòng chuẩn không theo thứ tự (trang có hình vẽ không có thứ tự đọc rõ ràng), báo số dòng khớp và
  số ký tự thừa. Trang tổng hợp có thêm `*.boxes.json`: chấm khung dòng (IoU ≥ 0,5).
- Tìm dòng: cắt cột XY, tách nhãn khỏi nét vẽ (`wallAt`), tách phần xa đỉnh dòng thành dòng riêng, lượt tìm chữ dọc
  trong toạ độ xoay (`rot: 90`), đo nghiêng từng cột (±3°, bước 0,25°) và nắn thẳng ảnh dòng (`level`).
- Kết quả trên 8 ảnh thật nguyên trang (94 dòng chuẩn): CER 54,8% → 43,7%, dòng khớp 39 → 59. Khối ghi chú 48,9% → 47,5%.
  Tổng hợp 36 trang: CER 2,1%, khung dòng recall 100%, precision 98,1%.
- Bài học: khi gom dòng trên toạ độ đã dịch theo góc nghiêng, phải làm tròn và cộng bù độ dịch (hàng âm / lẻ làm hồ sơ
  hàng rỗng → rơi về cách gom cũ, kết quả tệ hơn); nhận dòng nghiêng mà không nắn ảnh dòng thì VietOCR đọc kém hơn.
- Sau góp ý của người dùng: chữ viết to (cỡ chữ theo mực), ảnh một dòng (strip), bỏ chữ bịa (lề trắng, mảnh ít mực,
  dòng < 40%), Tự động chuyển sang VietOCR khi Tesseract không chắc. Khối ghi chú 47,5% → 42,8%; tổng hợp 2,1% → 1,5%.
- Còn lại: bảng kẻ ô (tách theo ô), ký hiệu kỹ thuật (cần model có các ký tự này: chỉ làm khi có dữ liệu thật đủ để đo).
- Hướng tiếp theo đề xuất (chờ người dùng chọn): model đọc cả trang chạy offline, PaddleOCR-VL 0.9B (Apache-2.0, đã có
  bản ONNX / GGUF cộng đồng) hoặc SenOCR-Vi (tinh chỉnh tiếng Việt, có chữ viết tay). Gói tùy chọn ~1 GB, chậm hơn
  nhiều trên CPU; chỉ đưa vào app nếu đo trên 8 ảnh thật tốt hơn rõ.
