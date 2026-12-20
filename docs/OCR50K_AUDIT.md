# Audit bộ T17_OCR_50K (HAT2023)

Tạo bởi `scripts/ocr-train/audit_split.py` (seed 42). Nhãn không bị sửa; chỉ chuẩn hóa NFC khi huấn luyện.

| Mục | Giá trị |
|---|---|
| Dòng manifest / ảnh / nhãn | 50000 / 50000 / 50000 |
| Ảnh hoặc nhãn thừa (không có trong manifest) | 0 / 0 |
| Mẫu dùng được | 50000 |
| Độ dài nhãn (ký tự) min / trung vị / p95 / max | 1 / 4 / 8 / 17 |
| Rộng ảnh min / trung vị / max (px) | 10 / 97 / 479 |
| Cao ảnh min / trung vị / max (px) | 14 / 58 / 184 |
| Số chữ (nhãn) khác nhau | 26941 |
| Mẫu có dấu tiếng Việt | 40533 |
| Dấu thanh | huyền 6768, hỏi 4449, ngã 2485, nặng 7570, sắc 12131 · dấu mũ/móc/đ 28709 |
| Nhãn VIẾT HOA toàn bộ | 19579 |
| Ảnh trùng hệt (SHA-256) | 0 nhóm |
| Cặp ảnh gần trùng (dHash ≤ 4/128 bit) | 4 (khác nhãn: 0) |
| Nhãn bất thường (1 ký tự hoặc có ký tự không phải chữ) | 358 |

## Lỗi phát hiện

- Không có.

## Chia tập

Nguồn không có mã người viết nên **không thể chia theo người viết**. Thay vào đó: các mẫu cùng chữ hoặc gần trùng ảnh gộp thành một nhóm, mỗi nhóm chỉ vào một tập. Vì vậy tập test chỉ gồm những **từ model chưa từng thấy** khi huấn luyện (khó hơn chia ngẫu nhiên).

| Tập | Mẫu |
|---|---|
| train | 40000 |
| val | 5000 |
| test | 5000 |

Kiểm tra rò rỉ: chữ chung giữa các tập {'train-val': 0, 'train-test': 0, 'val-test': 0}, ảnh chung {'train-val': 0, 'train-test': 0, 'val-test': 0}.

Bảng ký tự (187): `-ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚÝàáâãèéêìíòóôõùúýĂăĐđĨĩŨũƠơƯưẠạẢảẤấẦầẨẩẪẫẬậẮắẰằẲẳẴẵẶặẸẹẺẻẼẽẾếỀềỂểỄễỆệỈỉỊịỌọỎỏỐốỒồỔổỖỗỘộỚớỜờỞởỠỡỢợỤụỦủỨứỪừỬửỮữỰựỲỳỴỵỶỷỸỹ`

