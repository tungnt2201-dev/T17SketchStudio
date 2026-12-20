# Fine-tune VietOCR trên bộ chữ viết tay 50K (HAT2023)

Pipeline chạy lại được và tiếp tục được (resume) để huấn luyện thêm model chữ viết tay của T17 trên
`T17_OCR_50K` (50.000 ảnh từ đơn, nhãn gốc của HAT2023, SoICT Hackathon 2023). Kết quả đo nằm ở
[OCR_HANDWRITING_BENCHMARK.md](OCR_HANDWRITING_BENCHMARK.md). Audit dữ liệu nằm ở [OCR50K_AUDIT.md](OCR50K_AUDIT.md).

> **Quyền dữ liệu.** HAT2023 không ghi giấy phép và không có mã người viết. Anh Tung quyết định (20/12/2026)
> **chỉ dùng cá nhân / nội bộ**: dữ liệu, checkpoint và gói model fine-tune **không đưa lên GitHub, không phát hành**.
> Repo chỉ chứa mã, cấu hình, danh sách chia tập (`bench/ocr50k/split.csv`: mã mẫu → tập) và báo cáo.

## 1. Chuẩn bị (một lần)

```bash
python3 -m venv ~/venv-ocr
~/venv-ocr/bin/pip install "torch==2.6.*" "torchvision==0.21.*" einops pyyaml requests gdown pillow onnx onnxruntime numpy
~/venv-ocr/bin/pip install --no-deps vietocr==0.3.13
# trọng số gốc (Apache-2.0), SHA-256 380512193a8b6cbf6fad80deacdc9b6939d10d473d199892fc6408d13775ea59
curl -L -o .cache/bench/vietocr/vgg_transformer.pth https://vocr.vn/data/vietocr/vgg_transformer.pth
# giải nén T17_OCR_50K.zip vào .cache/t17ocr50k/T17_OCR_50K (có manifest.csv, images/, labels/)
```

## 2. Audit + chia tập

```bash
~/venv-ocr/bin/python scripts/ocr-train/audit_split.py --data .cache/t17ocr50k/T17_OCR_50K \
  --out .cache/t17ocr50k/splits --report docs/OCR50K_AUDIT.md --split-list bench/ocr50k/split.csv
```

Kiểm tra ảnh ↔ TXT ↔ manifest, UTF-8, NFC, nhãn rỗng, SHA-256, ảnh gần trùng (dHash), thống kê độ dài, kích thước,
dấu. Nhãn **không bị sửa**. Chia 80/10/10, seed 42. Nguồn không có mã người viết, nên thay vì chia theo người viết,
các mẫu **cùng chữ hoặc gần trùng ảnh** luôn vào cùng một tập. Tập test chỉ gồm những từ model chưa thấy khi huấn
luyện. Kết quả: `train.csv` / `val.csv` / `test.csv` (id, ảnh, nhãn, SHA-256, kích thước).

## 3. Huấn luyện

```bash
~/venv-ocr/bin/python scripts/ocr-train/finetune_vietocr.py --config scripts/ocr-train/config.json --run .cache/ocr-train/run1
# dừng giữa chừng (Ctrl+C, hết giờ, --time-budget GIÂY) rồi chạy tiếp:
~/venv-ocr/bin/python scripts/ocr-train/finetune_vietocr.py --config scripts/ocr-train/config.json --run .cache/ocr-train/run1 --resume
```

| Tham số (`config.json`) | Giá trị | Ghi chú |
|---|---|---|
| Khởi tạo | VietOCR `vgg_transformer` pretrained | không train từ đầu |
| epochs / max_steps | 10 / 3000 | bản CPU dừng ở 3000 bước (≈ 2,4 epoch); trên GPU đặt `max_steps: 0` |
| batch_size × grad_accum | 16 × 2 | = 32 ảnh mỗi bước |
| lr | 3e-5 | AdamW (β 0,9 / 0,98), weight decay 0,01 |
| warmup | 5% | rồi giảm cosine |
| label_smoothing, clip | 0,1 / 1,0 | |
| early stopping | patience 3 lần đánh giá | lưu `best.pt` theo **Val CER** |
| line_mix, line_words | 0,3 / 2–4 | 30% batch là "dòng" ghép từ 2–4 ảnh từ thật của tập train (nhãn = các nhãn thật nối bằng dấu cách), để model vẫn đọc tốt cả dòng như trong app |
| augment | có | xoay ±3°, nghiêng nhẹ, sáng / tương phản, nhiễu, blur nhẹ (giữ nguyên dấu) |
| val_limit | 1000 | đánh giá trên 1.000 mẫu val cố định (seed 42) cho nhanh trên CPU; GPU: 0 = toàn bộ |
| seed | 42 | thứ tự dữ liệu, augmentation, chia val đều cố định; lưu trong `last.pt` khi resume |
| Mixed precision | `--amp bf16` / `fp16` | máy CPU này: tắt (fp32) |

Mỗi lần chạy ghi `hparams.json`, `log.jsonl` (loss, lr, giây/bước, Val CER), `last.pt` (để resume) và `best.pt`.
Tập test **không bao giờ** được đọc khi huấn luyện.

Trên GPU (khuyến nghị cho lượt đủ 10 epoch): sửa `max_steps: 0`, `val_limit: 0`, thêm `--amp bf16` (Ampere trở lên)
hoặc `--amp fp16`. Script tự dùng GPU khi có (`--device cuda`), checkpoint đọc được trên cả CPU và GPU.

## 4. Đánh giá

```bash
# đọc tập test bằng checkpoint (hoặc "pretrained")
~/venv-ocr/bin/python scripts/ocr-train/finetune_vietocr.py --predict .cache/ocr-train/run1/best.pt \
  --csv .cache/t17ocr50k/splits/test.csv --root .cache/t17ocr50k/T17_OCR_50K --out pred-ft.jsonl
node scripts/ocr-train/score.cjs pretrained=pred-pre.jsonl finetuned=pred-ft.jsonl --json scores.json
```

`score.cjs` dùng chung `vision/ocr-metrics.js` với app (CER, WER, CER bỏ dấu, lỗi dấu thanh / mũ-móc).

## 5. Đóng gói vào T17 (chỉ trên máy)

```bash
PYTHON=~/venv-ocr/bin/python scripts/ocr-train/make_pack.sh .cache/ocr-train/run1/best.pt .cache/ocr-train/pack 0.1.0
```

Xuất ONNX (so khớp với PyTorch), chuyển trọng số sang int8 như gói VietOCR đang phát hành, đóng gói
`t17.handwriting-vi-hat2023-0.1.0.t17model` (khoảng 33 MB). Trong app: **Cài đặt → AI Module Manager → Install from Local
File…**, xác nhận gói chưa xác minh. Smart Scan → OCR → *Bộ máy OCR* sẽ có thêm **Chữ viết tay · VietOCR fine-tune
HAT2023**. Tesseract và VietOCR gốc giữ nguyên, nên có thể so trực tiếp (nút *So sánh 2 bộ máy* so với VietOCR gốc).
OCR Review và PDF tìm kiếm được dùng chung dữ liệu `t17.ocr/1` nên chạy như cũ. Kiểm tra lại chuỗi đóng gói: chạy với
checkpoint bước 0 (chưa huấn luyện) cho ra tệp ONNX **trùng từng byte** với gói VietOCR 1.0.0 đang phát hành.

## 6. Ghi chú

- CPU 4 nhân: khoảng 2,2 giây mỗi bước 32 ảnh, nên 1 epoch (1.250 bước) mất khoảng 45 phút. Mỗi lần đánh giá 1.000 ảnh val
  mất khoảng 2–3 phút. GPU tầm trung sẽ nhanh hơn 20–50 lần.
- Trên Windows có GPU NVIDIA: cài torch bản CUDA theo hướng dẫn của pytorch.org, rồi chạy đúng các lệnh trên.

## Kết quả lần chạy thử trên CPU (2026-12-20)

Val CER 41.3% → 13.3%, Test 50K 39.9% → 12.7% (int8 cũng 12.7%). Trên HW100 chưa hơn model gốc qua đường đi của app. Chi tiết và khuyến nghị: `docs/OCR_HANDWRITING_BENCHMARK.md`. Log: `bench/ocr50k/run1-log.jsonl`.
