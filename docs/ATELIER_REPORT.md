# Art Atelier 2.0 — báo cáo chất lượng (Classic vs Semantic Assisted)

Sinh tự động bởi `node scripts/atelier-report.cjs` (cảnh nhận diện tạo bằng `xvfb-run -a node scripts/atelier-scenes.cjs` với **model thật** của Semantic Vision). Mỗi ảnh được dựng hai lần với **cùng họa sĩ, cùng preset, cùng tham số, cùng biến thể nét (seed)**; chỉ khác chế độ.

- **SSIM** (0..1): cấu trúc sáng tối của bức tranh so với ảnh gốc trong vùng, cửa sổ 8 px. Cao hơn = giữ hình mắt, môi, ngón tay, nét chữ tốt hơn.
- **Tương quan biên** (−1..1): biên của tranh có nằm đúng chỗ biên của ảnh gốc không.
- **Δ ngoài vùng**: chênh lệch trung bình (0..255) giữa Classic và Semantic ở phần ảnh không thuộc vùng nào. Nhỏ = phong cách ở nền vẫn như cũ, thay đổi chỉ nằm ở vùng được nhận diện.

Một bức tranh tốt **không** cần SSIM = 1 (khi đó chỉ là ảnh chụp). Mục tiêu là giữ đúng cấu trúc ở chỗ quan trọng trong khi nền vẫn là nét cọ của họa sĩ.

## Van Gogh

| Ảnh | Vùng | SSIM Classic | SSIM Semantic | Tương quan biên Classic | Tương quan biên Semantic | Δ ngoài vùng |
|---|---|---|---|---|---|---|
| 01_portrait | Khuôn mặt | 0.484 | **0.740** | 0.197 | **0.620** | 3.547 |
|  | Mắt | 0.422 | **0.902** | 0.067 | **0.666** |  |
|  | Môi | 0.274 | **0.901** | 0.058 | **0.733** |  |
|  | Cơ thể (pose) | 0.457 | **0.490** | 0.323 | **0.331** |  |
|  | Vật thể | 0.442 | **0.471** | 0.327 | **0.333** |  |
| 02_hand_thumb | Vật thể | 0.620 | **0.637** | 0.459 | **0.480** | 8.482 |
| 03_hand_victory | Vật thể | 0.638 | **0.657** | 0.457 | **0.492** | 7.994 |
| 04_pose_beach | Khuôn mặt | 0.407 | **0.604** | -0.136 | **0.263** | 4.894 |
|  | Cơ thể (pose) | 0.386 | **0.462** | 0.198 | **0.238** |  |
|  | Vật thể | 0.458 | **0.475** | 0.250 | **0.277** |  |
| 05_animals | Cơ thể (pose) | 0.450 | **0.531** | 0.112 | **0.232** | 5.263 |
|  | Động vật | 0.438 | **0.517** | 0.082 | **0.217** |  |
|  | Vật thể | 0.462 | **0.526** | 0.125 | **0.129** |  |
| 06_cat | Động vật | 0.510 | **0.557** | 0.155 | **0.190** | 6.964 |
| 07_architecture | (không nhận diện được vùng nào → Semantic = Classic) | | | | | 0.050 |
| 08_text_menu | Chữ / số | 0.265 | **0.797** | 0.042 | **0.896** | – |
|  | Vật thể | 0.544 | **0.557** | 0.250 | **0.258** |  |
| 09_object_motorcycle | Vật thể | 0.382 | **0.381** | 0.218 | **0.216** | 5.836 |

## Monet

| Ảnh | Vùng | SSIM Classic | SSIM Semantic | Tương quan biên Classic | Tương quan biên Semantic | Δ ngoài vùng |
|---|---|---|---|---|---|---|
| 01_portrait | Khuôn mặt | 0.505 | **0.752** | 0.077 | **0.694** | 0.159 |
|  | Mắt | 0.112 | **0.850** | 0.003 | **0.724** |  |
|  | Môi | 0.316 | **0.868** | 0.157 | **0.808** |  |
|  | Cơ thể (pose) | 0.410 | **0.537** | 0.174 | **0.489** |  |
|  | Vật thể | 0.384 | **0.505** | 0.197 | **0.483** |  |
| 02_hand_thumb | Vật thể | 0.615 | **0.626** | 0.063 | **0.112** | 0.196 |
| 03_hand_victory | Vật thể | 0.618 | **0.643** | 0.144 | **0.274** | 0.075 |
| 04_pose_beach | Khuôn mặt | 0.397 | **0.536** | 0.010 | **0.186** | 0.081 |
|  | Cơ thể (pose) | 0.267 | **0.464** | 0.098 | **0.424** |  |
|  | Vật thể | 0.493 | **0.590** | 0.177 | **0.469** |  |
| 05_animals | Cơ thể (pose) | 0.482 | **0.588** | 0.124 | **0.369** | 0.235 |
|  | Động vật | 0.489 | **0.596** | 0.129 | **0.388** |  |
|  | Vật thể | 0.609 | **0.612** | -0.085 | **0.020** |  |
| 06_cat | Động vật | 0.504 | **0.580** | 0.080 | **0.205** | 0.611 |
| 07_architecture | (không nhận diện được vùng nào → Semantic = Classic) | | | | | 0.011 |
| 08_text_menu | Chữ / số | 0.220 | **0.893** | 0.019 | **0.953** | – |
|  | Vật thể | 0.551 | **0.581** | 0.132 | **0.296** |  |
| 09_object_motorcycle | Vật thể | 0.298 | **0.391** | 0.106 | **0.296** | 0.611 |

## Chữ / số: đọc lại bằng OCR

Bảng menu của `08_text_menu` (chữ tiếng Việt có dấu và số) được cắt ra từ từng bức tranh và đọc bằng Tesseract với cùng dữ liệu tiếng Việt/Anh của ứng dụng. CER = tỉ lệ lỗi ký tự (0 = đọc đúng hết).

Chuỗi đúng: `CÀ PHÊ SỮA ĐÁ 29.000đ Mở cửa 6:30 - 22:00 · ĐT 0905 123 456`

| Bản | CER | OCR đọc được |
|---|---|---|
| original | 0.102 | `/ CÀ PHÊ SUA ĐÁ 29.000đ 1 Mở cửa 6:30 - 22:00 - ĐT 0905 123 456` |
| vangogh Classic | 0.712 | `/ CA PHE Sữa ĐÁ 29.000đ Hh Mộ cửa 6 30- 33 09- Đ7 9905 123456 q —— _ — SS = = => J` |
| vangogh Semantic | 0.254 | `' CÀ PHÊ SUA ĐÁ 29.000đ ì Mó cửa 6 3Ô - 22 00 - OT 9905323456` |
| monet Classic | 1.000 | `` |
| monet Semantic | 0.763 | `/ CA PHE SUA DA 29.000d /` |

## Thời gian dựng (Node, 1 luồng CPU, máy kiểm thử)

| Ảnh | Họa sĩ | MP | Classic | Semantic | Số nét |
|---|---|---|---|---|---|
| 01_portrait | Van Gogh | 1.21 | 3351 ms | 4164 ms | 10158 |
| 01_portrait | Monet | 1.21 | 3321 ms | 4181 ms | 23456 |
| 02_hand_thumb | Van Gogh | 0.76 | 2321 ms | 2343 ms | 4802 |
| 02_hand_thumb | Monet | 0.76 | 1665 ms | 2286 ms | 21543 |
| 03_hand_victory | Van Gogh | 0.77 | 2677 ms | 3552 ms | 4828 |
| 03_hand_victory | Monet | 0.77 | 2299 ms | 2325 ms | 21601 |
| 04_pose_beach | Van Gogh | 0.96 | 3904 ms | 3641 ms | 5056 |
| 04_pose_beach | Monet | 0.96 | 2129 ms | 2899 ms | 16371 |
| 05_animals | Van Gogh | 0.72 | 2179 ms | 2606 ms | 4212 |
| 05_animals | Monet | 0.72 | 1629 ms | 2386 ms | 12006 |
| 06_cat | Van Gogh | 0.67 | 2033 ms | 2122 ms | 3564 |
| 06_cat | Monet | 0.67 | 1725 ms | 2547 ms | 14128 |
| 07_architecture | Van Gogh | 0.96 | 3091 ms | 2933 ms | 3676 |
| 07_architecture | Monet | 0.96 | 2238 ms | 2704 ms | 15150 |
| 08_text_menu | Van Gogh | 0.96 | 2889 ms | 3656 ms | 18407 |
| 08_text_menu | Monet | 0.96 | 2473 ms | 3041 ms | 43074 |
| 09_object_motorcycle | Van Gogh | 0.97 | 2770 ms | 3197 ms | 5460 |
| 09_object_motorcycle | Monet | 0.97 | 3266 ms | 3210 ms | 19087 |

## Ảnh so sánh

Mỗi ảnh: **gốc | Classic | Semantic Assisted**, phóng to quanh vùng chính, cùng họa sĩ và tham số. Bản đầy đủ do script ghi vào `.cache/atelier/out`.

**01_portrait_monet**

![01_portrait_monet.jpg](atelier/01_portrait_monet.jpg)

**01_portrait_vangogh**

![01_portrait_vangogh.jpg](atelier/01_portrait_vangogh.jpg)

**04_pose_beach_monet**

![04_pose_beach_monet.jpg](atelier/04_pose_beach_monet.jpg)

**05_animals_vangogh**

![05_animals_vangogh.jpg](atelier/05_animals_vangogh.jpg)

**06_cat_monet**

![06_cat_monet.jpg](atelier/06_cat_monet.jpg)

**08_text_menu_monet**

![08_text_menu_monet.jpg](atelier/08_text_menu_monet.jpg)

**08_text_menu_vangogh**

![08_text_menu_vangogh.jpg](atelier/08_text_menu_vangogh.jpg)

## Ảnh không có vùng nào được nhận diện

Các ảnh sau không có kết quả Semantic Vision dùng được, nên Semantic Assisted vẽ như Classic (đúng thiết kế an toàn): 07_architecture.
