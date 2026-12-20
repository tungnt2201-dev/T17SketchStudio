# Đo OCR chữ viết tay tiếng Việt: HW100 và fine-tune 50K (HAT2023)

Ngày đo: 2026-12-20. Máy đo: Intel Xeon 2.30 GHz, 4 nhân CPU, 15 GB RAM, **không có GPU**. Mọi con số dưới đây là số đo thật bằng
các script trong repo; chỗ nào chưa đo được thì ghi rõ là chưa đo.

## 1. Tóm tắt

| Bộ đo | Engine | CER | Ghi chú |
|---|---|---|---|
| HW100 (100 dòng địa chỉ viết tay) | Tesseract như app đang chạy (`tess-app`) | 53.1% | gần như không đọc được chữ viết tay |
| HW100 | VietOCR như app đang chạy trên main (`viet-app`) | 74.0% | bộ tìm dòng cắt vụn ảnh một dòng |
| HW100 | VietOCR đọc cả dòng (`viet-line`) | 25.4% | |
| HW100 | VietOCR + sửa "strip" (`viet-strip`, nay nằm trong PR 16) | 23.1% | |
| 50K Test (5000 từ) | Tesseract `tess-app` | 85.9% | |
| 50K Test | VietOCR pretrained | 39.9% | |
| 50K Test | VietOCR fine-tune trên HAT2023 | **12.7%** (int8 trong app: 12.7%) | |

**Kết luận ngắn.** Fine-tune 3000 bước trên CPU làm CER trên Test 50K giảm từ 39.9% xuống 12.7% (gấp hơn 3 lần), lượng tử
int8 gần như không mất gì (12.65% → 12.7%). Nhưng trên dòng địa chỉ viết tay HW100 (miền khác, cả dòng chứ không phải từng từ),
model mới **chưa chứng minh được là tốt hơn**: đọc cả dòng 25.4% → 22.7% và lỗi dấu 32.3% → 23.0%, nhưng trên tập Test 20 ảnh
thì ngang nhau (27.9% → 28.7%), WER tăng (57.8% → 66.2%) vì model hay nuốt khoảng trắng hoặc thay bằng dấu gạch nối, và qua đường
đi của app thì kém hơn (21.3% → 23.1%). Vì vậy **không thay engine mặc định**: model mới chỉ là một engine tùy chọn, cài riêng
trên máy, để so sánh.

## 2. Bộ HW100

### 2.1 Nguồn và giấy phép

* Bộ mà file collector nhắm tới (`blue7012/UIT_HWDB` trên Hugging Face) **không tải được**: huggingface.co bị proxy của môi trường
  chặn. Ngoài ra, giấy phép thật của UIT-HWDB là phi thương mại (theo điều khoản HANDS-VNOnDB), trong khi trang HF ghi CC BY 4.0,
  và ảnh của bộ này được vẽ lại từ nét bút điện tử chứ không phải ảnh chụp giấy.
* Dùng thay thế: **Cinnamon AI Handwriting OCR 2018** (địa chỉ viết tay thật trên giấy, nhãn do ban tổ chức cuộc thi gán), lấy
  từ bản sao git `github.com/hungpham13/Vietnamese-HTR` ở commit `a7e3137fb07290084bc3f83291c70574f9b360fd`.
  Dev lấy từ `data/0916_Data_Samples_2`, Test lấy từ `data/1015_Private_Test`.
* Giấy phép ảnh **không được công bố**, nên ảnh **không đưa vào Git** (repo đang public). Repo chỉ giữ manifest, nhãn và
  đường dẫn ảnh gốc kèm SHA-256: `npm run hw100:fetch` tải lại đúng 100 ảnh và kiểm tra từng SHA.
* Nguồn không có mã người viết, nên chia theo **pool của nguồn** (pool dev và pool private test do Cinnamon chia), cộng thêm
  điều kiện: không địa chỉ nào trong Test xuất hiện ở pool dev. Đây là phương án gần nhất với "chia theo người viết".

### 2.2 Cách chọn và làm sạch

`scripts/hw100/select.cjs` (seed 17) lọc theo thứ tự: nhãn có ký tự lạ, ảnh bị loại khi xem bằng mắt (`scripts/hw100/review.json`),
địa chỉ lặp trong pool, địa chỉ Test có trong dev, ảnh không đọc được, ảnh < 300×40, ảnh quá ít hoặc quá nhiều mực, trùng SHA-256,
gần trùng (dHash ≤ 2). Cả 100 nhãn đã được **xem bằng mắt so với ảnh**; 10 mẫu bị loại vì chữ bị cắt, nhãn khác chữ trong ảnh
(ví dụ ảnh viết "Hải Thanh", nhãn ghi "Thanh Hải"), hoặc ảnh ghép. Không nhãn nào được tạo bằng OCR.

Kết quả: 80 dev + 20 test, file `bench/hw100/manifest.jsonl`, `manifest.csv`, `labels/hw100_NNN.txt`, `SOURCE.json`.

### 2.3 Kết quả HW100

CER/WER tính trên chuỗi NFC. "CER bỏ dấu" so sánh sau khi bỏ hết dấu. "Lỗi dấu" chỉ tính trên chữ đã đọc đúng chữ cái gốc:
dấu thanh (huyền, sắc, hỏi, ngã, nặng) và dấu mũ/móc/trăng, đ.

| Cấu hình | CER | WER | CER bỏ dấu | Lỗi dấu (thanh / mũ-móc) | CER dev (80) | CER test (20) | ms/ảnh | RAM đỉnh |
|---|---|---|---|---|---|---|---|---|
| `tess-app` (Tesseract như app) | 53.1% | 97.0% | 47.1% | 81.7% (62.0% / 38.9%) | 52.7% | 54.4% | 183 | 178 MB |
| `tess-app-raw` (không sửa tiếng Việt) | 53.8% | 97.8% | 47.9% | 83.8% (62.7% / 41.0%) | 53.6% | 55.0% | 172 | 178 MB |
| `tess-best-line` (tessdata_best, PSM 7) | 53.2% | 95.6% | 47.7% | 80.1% (61.0% / 40.4%) | 53.5% | 51.8% | 466 | 288 MB |
| `tess-app+scan` | 54.8% | 101.0% | 49.0% | 81.6% (62.5% / 40.1%) | 53.8% | 58.8% | 150 | 435 MB |
| `viet-line` (VietOCR cả dòng) | 25.4% | 57.8% | 20.5% | 32.3% (27.3% / 11.3%) | 24.7% | 28.4% | 4089 | 268 MB |
| `viet-line+vi` (+ sửa tiếng Việt) | 25.4% | 57.6% | 20.5% | 32.1% (27.0% / 11.0%) | 24.6% | 28.6% | 3779 | 281 MB |
| `viet-line+scan` | 24.7% | 61.2% | 19.2% | 36.9% (31.3% / 12.2%) | 23.6% | 28.9% | 3473 | 384 MB |
| `viet-app` (main trước PR 16) | 74.0% | 97.7% | 70.9% | 61.2% (47.4% / 32.0%) | 76.5% | 64.1% | 3757 | 294 MB |
| `viet-strip` (bản sửa thử trong bench) | 23.1% | 58.7% | 18.0% | 33.1% (27.9% / 11.4%) | 21.9% | 27.5% | 3901 | 312 MB |
| `viet-app` (sau PR 16, main v0.11.1) | **21.3%** | 56.2% | 16.2% | 32.6% (27.8% / 10.7%) | 19.8% | 27.1% | 3798 | 280 MB |
| `viet-line`, model fine-tune int8 | 22.7% | 66.2% | 18.9% | **23.0%** (19.5% / 7.5%) | 21.2% | 28.7% | 3658 | 305 MB |
| `viet-app`, model fine-tune int8 | 23.1% | 65.4% | 18.9% | 26.0% (22.1% / 7.5%) | 21.6% | 29.0% | 3401 | 294 MB |
| `viet-line+scan`, model fine-tune int8 | 24.3% | 68.5% | 19.7% | 27.5% (23.8% / 8.9%) | 23.2% | 28.6% | 3809 | 399 MB |

Thời gian là CPU 1–2 luồng WASM, đo khi máy đang chạy việc khác (huấn luyện), nên chỉ để so sánh tương đối.
Kết quả từng ảnh: `bench/hw100/results.json`.

Nhận xét:

* **Tesseract không dùng được cho chữ viết tay** (CER ~53%, gần như mọi từ đều sai). Smart Scan không giúp Tesseract (54.8%).
* **VietOCR đọc cả dòng tốt hơn Tesseract hơn hai lần** (25.4%). Smart Scan giảm CER nhẹ (24.7%) nhưng làm tăng lỗi dấu
  (32.3% → 36.9%), vì làm mảnh nét chấm/dấu nhỏ. Không nên bật Smart Scan mặc định trước khi đọc chữ viết tay.
* **Đường đi của app trên main (`viet-app`) rất tệ (74%)** với ảnh chỉ có một dòng: bộ tìm dòng chia một dòng thành 14–25 mảnh,
  và model "bịa" chữ ("Contraction") ở lề trắng. Bản sửa "strip" (ảnh rộng ≥ 6× chiều cao thì đọc như một dòng) và bản sửa
  "Contraction" đã chuyển sang PR 16. Sau khi PR 16 merge, `viet-app` giảm từ 74.0% xuống **21.3%**, tốt nhất trong các cấu hình với model gốc.
* Từ điển tiếng Việt (`+vi`) gần như không đổi kết quả.
* Tập dev có thể đã "lộ" cho VietOCR (dữ liệu pretrain của VietOCR có chữ viết tay, nhiều khả năng là Cinnamon), nên nên tin số
  của tập Test hơn.

## 3. So sánh các model

| Model | Giấy phép | Tiếng Việt viết tay | Kích thước | Ghi chú |
|---|---|---|---|---|
| Tesseract 5 (`vie`, fast/best) | Apache-2.0 | Không (chỉ chữ in) | 1–12 MB | đang là mặc định cho chữ in, giữ nguyên |
| VietOCR vgg_transformer | Apache-2.0 | Có | 40.5 MB (int8 ONNX) | đang có trong app (`t17.handwriting-vi`) |
| PaddleOCR PP-OCRv5 latin / v6 | Apache-2.0 | **Không**: bộ ký tự thiếu 44 chữ có dấu (ả, ạ, ế…) | ~8–20 MB | muốn dùng phải huấn luyện lại |
| TrOCR (base/large handwritten) | MIT | **Không**: chỉ học tiếng Anh (IAM) | 334M tham số (~1.3 GB fp32) | quá nặng, phải fine-tune lại hoàn toàn |
| VieSVTR | CC BY-NC | Có | nhỏ | phi thương mại |
| vnhtr | MIT (code) | Có | | trọng số chỉ gửi qua email |

Kết luận: với yêu cầu offline, chạy CPU, có dấu tiếng Việt, **VietOCR là lựa chọn hợp lý nhất**; nâng cấp tốt nhất là fine-tune
VietOCR (không huấn luyện từ đầu).

## 4. Bộ 50K (HAT2023)

* Nguồn: HAT2023, SoICT Hackathon 2023, Hugging Face `DataStudio/OCR_handwritting_HAT2023`, ảnh từng **từ** viết tay. Không có
  mã người viết, giấy phép không công bố. Theo quyết định của người dùng: chỉ dùng cá nhân/nội bộ, **không** đưa dữ liệu hay model
  đã huấn luyện lên GitHub hoặc chia sẻ ra ngoài.
* Kiểm tra đầy đủ: `docs/OCR50K_AUDIT.md`. 50000 ảnh, 50000 nhãn, 0 lỗi, 0 trùng tuyệt đối, 4 cặp gần trùng (cùng nhãn, đã gom
  vào cùng phần).
* Chia Train/Val/Test = 40000/5000/5000 (seed 42), gom nhóm theo cùng nhãn hoặc ảnh gần trùng nên **không có từ nào và ảnh nào nằm
  ở hai phần**. Danh sách chia: `bench/ocr50k/split.csv` (chỉ mã mẫu và phần, không có ảnh hay nhãn).

## 5. Fine-tune

Script: `scripts/ocr-train/finetune_vietocr.py`, cấu hình `scripts/ocr-train/config.json`, hướng dẫn `docs/OCR_FINETUNE.md`.

* Khởi tạo từ VietOCR vgg_transformer pretrained. AdamW, weight decay 0.01, warmup 5%, cosine, lr 3e-5, batch 16 × tích lũy 2,
  label smoothing 0.1, clip 1.0, early stopping patience 3, chọn checkpoint tốt nhất theo **CER trên Val** (1000 mẫu Val).
* Tăng cường dữ liệu nhẹ, giữ dấu: xoay ±3°, nghiêng, sáng/tương phản, mờ, nhiễu. 30% batch là "dòng giả" ghép 2–4 từ, để model
  không quên cách đọc cả dòng.
* Ảnh đầu vào giống hệt app: xám, cao 32 px, rộng tối đa 512 px.
* **Do không có GPU**, đây là lần chạy thử trên CPU: 3000 bước (2.4 epoch, khoảng 3 giờ với 4 luồng CPU, có một lần dừng và chạy tiếp bằng `--resume`), đánh giá Val mỗi 250 bước. Trên GPU nên chạy đủ 5–15 epoch theo `docs/OCR_FINETUNE.md`.

### 5.1 Kết quả trên Val (dùng để chọn checkpoint)

| Bước | 0 (pretrained) | 250 | 500 | 750 | 1000 | 1250 | 1500 | 1750 | 2000 | 2250 | 2500 | 2750 | 3000 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Val CER | 41.3% | 34.8% | 23.8% | 20.3% | 17.6% | 15.9% | 14.8% | 14.4% | 13.9% | 13.7% | 13.4% | 13.7% | **13.3%** |

Checkpoint chọn: bước 3000 (Val CER thấp nhất). Đường cong vẫn đang xuống, nên chạy lâu hơn trên GPU nhiều khả năng còn tốt hơn.
Log đầy đủ: `bench/ocr50k/run1-log.jsonl`, tham số: `bench/ocr50k/run1-hparams.json`.

### 5.2 Kết quả cuối trên Test 5000 mẫu (chỉ đo một lần, sau khi đã chọn checkpoint)

| Model | CER | WER | CER bỏ dấu | Lỗi dấu | sai thanh | sai mũ/móc | Đúng cả từ | Tốc độ | Kích thước |
|---|---|---|---|---|---|---|---|---|---|
| Tesseract `tess-app` | 85.9% | 118.1% | 80.7% | 92.1% | 70.8% | 46.9% | | 16 ms/ảnh | |
| Tesseract `tess-best-line` | 69.6% | 127.4% | 60.4% | 91.7% | 69.2% | 46.3% | | 44 ms/ảnh | |
| VietOCR pretrained, PyTorch fp32 | 39.9% | 99.1% | 28.3% | 70.3% | 59.3% | 25.1% | 15.9% | 45 ms/ảnh | 152 MB |
| VietOCR pretrained, int8 ONNX trong app | 39.6% | 97.7% | | 69.0% | | | | 297 ms/ảnh | 40.5 MB |
| **VietOCR fine-tune, PyTorch fp32** | **12.7%** | **38.0%** | **8.1%** | **21.8%** | 17.5% | 7.4% | **62.1%** | 12 ms/ảnh (theo lô) | 152 MB |
| **VietOCR fine-tune, int8 ONNX trong app** | **12.7%** | 38.1% | | 21.6% | | | | 327 ms/ảnh | 40.5 MB (gói 33 MB) |

WER > 100% khi model đọc một từ thành nhiều từ. Bản int8 đo bằng đúng mã của app (`vision/vietocr.js`, onnxruntime-web WASM);
RAM đỉnh khoảng 300 MB cho cả tiến trình. Lượng tử int8 không làm giảm độ chính xác (12.65% → 12.7%).

### 5.3 Ví dụ đọc sai

Test 50K (đáp án | pretrained | fine-tune):

| Đáp án | Pretrained | Fine-tune |
|---|---|---|
| MIỆNG | MIẾNG | MIẶNG |
| NHÈM | NHEM | NHèm |
| KI-LÔ-MÉT | KI-LÔ-MET | KI-LÔ-MET |
| suyễn | suyên | suyến |
| Đót | Xt | Đét |
| ngáp | Ingan | ngán |
| fe-rít | pe - ut | pe-rít |
| Hủng | Hừng | Hửng |

Lỗi còn lại chủ yếu là sai một dấu thanh (ngã ↔ sắc, hỏi ↔ huyền), lẫn chữ hoa và chữ thường, và chữ rất ngắn.

HW100 (dòng địa chỉ):

* Đáp án: `Số 165 Tô Hiệu, Phường Dịch Vọng, Quận Cầu Giấy, Hà Nội`
  * gốc: `Sở 165 Tô Hiệu, Phường Dịch Vong, Quận Cầu Giấy, Hà Nội`
  * fine-tune: `SỐ-N65 Tô-Hiệu, Phường Dịch Vọng,Quận Cầu Giấy i Hà Nội`
* Đáp án: `Thôn Phú Lâm Tây, Xã Hành Thiện, Huyện Nghĩa Hành, Quảng Ngãi`
  * gốc: `Thôn Phú Lâm Tây, Xể Kanh, Thú)o, Huyeb, Nghiế Hanh, Quang Ngai`
  * fine-tune: `Thôn Phứ Lâm Tây S Xả Hành Thiệbo, Huyện Nghiếu Hành Quảng Ngãi`

Model fine-tune đặt dấu tốt hơn hẳn, nhưng hay bỏ khoảng trắng hoặc thay bằng dấu gạch nối (trên HW100 nó viết 1002 khoảng trắng,
đáp án có 1162). Nguyên nhân: HAT2023 là ảnh từng từ, có nhiều từ phiên âm có gạch nối (KI-LÔ-MÉT), và "dòng giả" ghép từ chưa
dạy đủ khoảng cách giữa các từ.

## 6. Khuyến nghị

1. **Giữ Tesseract làm mặc định cho chữ in**, và giữ VietOCR gốc (sau PR 16) làm engine chữ viết tay. Đó là cấu hình tốt nhất
   đã đo được trên dòng chữ viết tay thật (HW100 21.3%).
2. **Model fine-tune HAT2023 dùng như engine tùy chọn, chỉ trên máy của bạn**: cài `t17.handwriting-vi-hat2023-0.1.0.t17model` bằng
   AI Module Manager → Install from Local File (gói "chưa xác minh"), rồi chọn trong Smart Scan → Bộ máy OCR
   "Chữ viết tay · VietOCR fine-tune HAT2023 (thử nghiệm)". Nút So sánh sẽ đặt kết quả cạnh VietOCR gốc. Phù hợp với ảnh từng từ, nhãn ngắn,
   chữ in hoa viết tay; với đoạn văn nhiều từ thì chưa hơn.
3. **Không bật Smart Scan trước khi đọc chữ viết tay** chỉ để tăng độ chính xác: trên HW100 nó làm tăng lỗi dấu.
4. **Lần huấn luyện tiếp theo (trên GPU)**: chạy đủ 10 epoch, Val đầy đủ 5000 mẫu; tăng `line_mix` lên 0.5 và ghép dòng giả có
   khoảng trắng rộng hơn, có dấu phẩy; thêm một ít dữ liệu cả dòng (ví dụ phần dev của Cinnamon, *không* dùng phần test) để model
   không quên khoảng trắng; đo lại HW100 trước khi coi là tốt hơn.
5. **Đáng thử tiếp**: luồng OCR cho biết SenOCR-Vi (PaddleOCR-VL-1.6 tinh chỉnh tiếng Việt, Apache-2.0, chạy CPU qua ONNX) đọc ảnh
   thật tốt hơn VietOCR rõ rệt (nguyên trang 29.0% so với 43.8%). Model này lớn hơn và chậm hơn nhiều; nên đo trên HW100 bằng
   cùng bộ script trước khi tích hợp.
6. Không dùng PaddleOCR PP-OCRv5/v6 hay TrOCR mà không huấn luyện lại (thiếu chữ có dấu, hoặc chỉ biết tiếng Anh).

## 7. Cách chạy lại

```bash
npm run hw100:fetch                      # tải 100 ảnh, kiểm tra SHA-256 -> .cache/hw100/HW100
npm run packs                            # gói model của app (Tesseract, VietOCR, runtime ONNX)
node scripts/hw100/bench.cjs --json res.json --configs tess-app,viet-line,viet-app
node scripts/hw100/report.cjs res.json   # bảng Markdown
```

Trong app: menu **Công cụ → OCR Benchmark Lab** (Ctrl+Alt+B), mở thư mục `.cache/hw100/HW100` hoặc một file kết quả JSON.
50K và fine-tune: xem `docs/OCR_FINETUNE.md`.
