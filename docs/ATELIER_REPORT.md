# Art Atelier 2.0 — báo cáo chất lượng (Classic vs Semantic Assisted)

Sinh tự động bởi `node scripts/atelier-report.cjs` (cảnh nhận diện tạo bằng `xvfb-run -a node scripts/atelier-scenes.cjs` với **model thật** của Semantic Vision). Mỗi ảnh được dựng hai lần với **cùng họa sĩ, cùng preset, cùng tham số, cùng biến thể nét (seed)**; chỉ khác chế độ.

- **SSIM** (0..1): cấu trúc sáng tối của bức tranh so với ảnh gốc trong vùng, cửa sổ 8 px. Cao hơn = giữ hình mắt, môi, ngón tay, nét chữ tốt hơn.
- **Tương quan biên** (−1..1): biên của tranh có nằm đúng chỗ biên của ảnh gốc không.
- **Δ ngoài vùng**: chênh lệch trung bình (0..255) giữa Classic và Semantic ở phần ảnh không thuộc vùng nào. Nhỏ = phong cách ở nền vẫn như cũ, thay đổi chỉ nằm ở vùng được nhận diện.

Một bức tranh tốt **không** cần SSIM = 1 (khi đó chỉ là ảnh chụp). Mục tiêu là giữ đúng cấu trúc ở chỗ quan trọng trong khi nền vẫn là nét cọ của họa sĩ.

## Van Gogh

| Ảnh | Vùng | SSIM Classic | SSIM Semantic | Tương quan biên Classic | Tương quan biên Semantic | Δ ngoài vùng |
|---|---|---|---|---|---|---|
| 01_portrait | Khuôn mặt | 0.484 | **0.799** | 0.197 | **0.745** | 3.556 |
|  | Mắt | 0.422 | **0.964** | 0.067 | **0.913** |  |
|  | Môi | 0.274 | **0.956** | 0.058 | **0.885** |  |
|  | Cơ thể (pose) | 0.457 | **0.519** | 0.323 | **0.375** |  |
|  | Vật thể | 0.442 | **0.478** | 0.327 | **0.346** |  |
| 02_hand_thumb | Bàn tay | 0.599 | **0.856** | 0.379 | **0.782** | 8.716 |
|  | Vật thể | 0.620 | **0.708** | 0.459 | **0.519** |  |
| 03_hand_victory | Bàn tay | 0.622 | **0.863** | 0.480 | **0.784** | 7.960 |
|  | Vật thể | 0.638 | **0.833** | 0.457 | **0.696** |  |
| 04_pose_beach | Khuôn mặt | 0.377 | **0.615** | 0.116 | **0.467** | 4.881 |
|  | Cơ thể (pose) | 0.386 | **0.486** | 0.198 | **0.267** |  |
|  | Vật thể | 0.458 | **0.474** | 0.250 | **0.268** |  |
| 05_animals | Khuôn mặt | 0.390 | **0.891** | -0.073 | **0.932** | 5.354 |
|  | Môi | 0.322 | **0.973** | -0.051 | **0.951** |  |
|  | Cơ thể (pose) | 0.450 | **0.652** | 0.112 | **0.666** |  |
|  | Động vật | 0.450 | **0.669** | 0.100 | **0.749** |  |
|  | Vật thể | 0.462 | **0.604** | 0.125 | **0.123** |  |
| 06_cat | Động vật | 0.540 | **0.764** | 0.183 | **0.702** | 6.227 |
| 07_architecture | (không nhận diện được vùng nào → Semantic = Classic) | | | | | 0.051 |
| 08_text_menu | Chữ / số | 0.265 | **0.896** | 0.042 | **0.980** | – |
|  | Vật thể | 0.544 | **0.557** | 0.250 | **0.258** |  |
| 09_object_motorcycle | Vật thể | 0.382 | **0.381** | 0.218 | **0.216** | 5.836 |

## Monet

| Ảnh | Vùng | SSIM Classic | SSIM Semantic | Tương quan biên Classic | Tương quan biên Semantic | Δ ngoài vùng |
|---|---|---|---|---|---|---|
| 01_portrait | Khuôn mặt | 0.505 | **0.795** | 0.077 | **0.803** | 0.159 |
|  | Mắt | 0.112 | **0.941** | 0.003 | **0.942** |  |
|  | Môi | 0.316 | **0.931** | 0.157 | **0.931** |  |
|  | Cơ thể (pose) | 0.410 | **0.554** | 0.174 | **0.524** |  |
|  | Vật thể | 0.384 | **0.511** | 0.197 | **0.499** |  |
| 02_hand_thumb | Bàn tay | 0.665 | **0.874** | 0.265 | **0.857** | 0.196 |
|  | Vật thể | 0.615 | **0.674** | 0.063 | **0.240** |  |
| 03_hand_victory | Bàn tay | 0.625 | **0.854** | 0.232 | **0.797** | 0.076 |
|  | Vật thể | 0.618 | **0.803** | 0.144 | **0.623** |  |
| 04_pose_beach | Khuôn mặt | 0.270 | **0.565** | -0.009 | **0.511** | 0.081 |
|  | Cơ thể (pose) | 0.267 | **0.491** | 0.098 | **0.457** |  |
|  | Vật thể | 0.493 | **0.591** | 0.177 | **0.472** |  |
| 05_animals | Khuôn mặt | 0.315 | **0.896** | 0.141 | **0.943** | 0.322 |
|  | Môi | 0.291 | **0.959** | 0.197 | **0.951** |  |
|  | Cơ thể (pose) | 0.482 | **0.723** | 0.124 | **0.787** |  |
|  | Động vật | 0.509 | **0.771** | 0.130 | **0.868** |  |
|  | Vật thể | 0.609 | **0.669** | -0.085 | **0.093** |  |
| 06_cat | Động vật | 0.555 | **0.844** | 0.090 | **0.845** | 0.755 |
| 07_architecture | (không nhận diện được vùng nào → Semantic = Classic) | | | | | 0.005 |
| 08_text_menu | Chữ / số | 0.220 | **0.925** | 0.019 | **0.979** | – |
|  | Vật thể | 0.551 | **0.581** | 0.132 | **0.296** |  |
| 09_object_motorcycle | Vật thể | 0.298 | **0.391** | 0.106 | **0.296** | 0.611 |

## Hokusai

| Ảnh | Vùng | SSIM Classic | SSIM Semantic | Tương quan biên Classic | Tương quan biên Semantic | Δ ngoài vùng |
|---|---|---|---|---|---|---|
| 01_portrait | Khuôn mặt | 0.568 | **0.736** | 0.377 | **0.697** | 0.023 |
|  | Mắt | 0.600 | **0.914** | 0.152 | **0.761** |  |
|  | Môi | 0.491 | **0.826** | 0.280 | **0.717** |  |
|  | Cơ thể (pose) | 0.545 | **0.623** | 0.563 | **0.656** |  |
|  | Vật thể | 0.534 | **0.602** | 0.590 | **0.671** |  |
| 02_hand_thumb | Bàn tay | 0.498 | **0.723** | 0.371 | **0.742** | 0.066 |
|  | Vật thể | 0.540 | **0.660** | 0.425 | **0.595** |  |
| 03_hand_victory | Bàn tay | 0.565 | **0.767** | 0.498 | **0.802** | 0.045 |
|  | Vật thể | 0.600 | **0.774** | 0.487 | **0.765** |  |
| 04_pose_beach | Khuôn mặt | 0.557 | **0.700** | 0.546 | **0.638** | 0.012 |
|  | Cơ thể (pose) | 0.469 | **0.571** | 0.548 | **0.671** |  |
|  | Vật thể | 0.600 | **0.652** | 0.616 | **0.691** |  |
| 05_animals | Khuôn mặt | 0.480 | **0.759** | 0.173 | **0.842** | 0.015 |
|  | Môi | 0.392 | **0.838** | 0.173 | **0.905** |  |
|  | Cơ thể (pose) | 0.488 | **0.643** | 0.288 | **0.598** |  |
|  | Động vật | 0.510 | **0.667** | 0.278 | **0.661** |  |
|  | Vật thể | 0.368 | **0.544** | 0.113 | **0.109** |  |
| 06_cat | Động vật | 0.563 | **0.751** | 0.358 | **0.697** | 0.196 |
| 07_architecture | (không nhận diện được vùng nào → Semantic = Classic) | | | | | 0.000 |
| 08_text_menu | Chữ / số | 0.662 | **0.907** | 0.435 | **0.976** | – |
|  | Vật thể | 0.577 | **0.619** | 0.471 | **0.573** |  |
| 09_object_motorcycle | Vật thể | 0.539 | **0.578** | 0.533 | **0.578** | 0.126 |

## Tề Bạch Thạch

| Ảnh | Vùng | SSIM Classic | SSIM Semantic | Tương quan biên Classic | Tương quan biên Semantic | Δ ngoài vùng |
|---|---|---|---|---|---|---|
| 01_portrait | Khuôn mặt | 0.528 | **0.809** | 0.420 | **0.755** | 0.009 |
|  | Mắt | 0.485 | **0.931** | 0.163 | **0.860** |  |
|  | Môi | 0.315 | **0.911** | 0.308 | **0.890** |  |
|  | Cơ thể (pose) | 0.450 | **0.507** | 0.355 | **0.352** |  |
|  | Vật thể | 0.444 | **0.494** | 0.381 | **0.377** |  |
| 02_hand_thumb | Bàn tay | 0.517 | **0.729** | 0.262 | **0.662** | 0.005 |
|  | Vật thể | 0.514 | **0.571** | 0.155 | **0.342** |  |
| 03_hand_victory | Bàn tay | 0.510 | **0.721** | 0.349 | **0.692** | 0.072 |
|  | Vật thể | 0.486 | **0.695** | 0.266 | **0.603** |  |
| 04_pose_beach | Khuôn mặt | 0.480 | **0.507** | 0.227 | **0.317** | 0.012 |
|  | Cơ thể (pose) | 0.391 | **0.335** | 0.246 | **0.191** |  |
|  | Vật thể | 0.546 | **0.507** | 0.301 | **0.194** |  |
| 05_animals | Khuôn mặt | 0.481 | **0.807** | 0.146 | **0.888** | 0.064 |
|  | Môi | 0.480 | **0.885** | 0.181 | **0.928** |  |
|  | Cơ thể (pose) | 0.543 | **0.594** | 0.203 | **0.590** |  |
|  | Động vật | 0.574 | **0.665** | 0.248 | **0.711** |  |
|  | Vật thể | 0.637 | **0.465** | 0.164 | **0.049** |  |
| 06_cat | Động vật | 0.606 | **0.765** | 0.333 | **0.721** | 0.018 |
| 07_architecture | (không nhận diện được vùng nào → Semantic = Classic) | | | | | 0.001 |
| 08_text_menu | Chữ / số | 0.423 | **0.898** | 0.264 | **0.977** | – |
|  | Vật thể | 0.552 | **0.601** | 0.301 | **0.283** |  |
| 09_object_motorcycle | Vật thể | 0.361 | **0.353** | 0.171 | **0.175** | 0.430 |

## Chữ / số: đọc lại bằng OCR

Bảng menu của `08_text_menu` (chữ tiếng Việt có dấu và số) được cắt ra từ từng bức tranh và đọc bằng Tesseract với cùng dữ liệu tiếng Việt/Anh của ứng dụng. CER = tỉ lệ lỗi ký tự (0 = đọc đúng hết).

Chuỗi đúng: `CÀ PHÊ SỮA ĐÁ 29.000đ Mở cửa 6:30 - 22:00 · ĐT 0905 123 456`

| Bản | CER | OCR đọc được |
|---|---|---|
| original | 0.102 | `/ CÀ PHÊ SUA ĐÁ 29.000đ 1 Mở cửa 6:30 - 22:00 - ĐT 0905 123 456` |
| vangogh Classic | 0.712 | `/ CA PHE Sữa ĐÁ 29.000đ Hh Mộ cửa 6 30- 33 09- Đ7 9905 123456 q —— _ — SS = = => J` |
| vangogh Semantic | 0.186 | `CÀ PHÊ SỮA ĐÁ 29.000đ : / MG cửa 6 30 - 22 00 - OT 9905 123456` |
| vangogh Region Directed | 0.085 | `/ CA PHÊ SUA ĐÁ 29.000đ Mở cửa 6:30 - 22:00 - ĐT 0905 123 456` |
| monet Classic | 1.000 | `` |
| monet Semantic | 0.729 | `/ CA PHÊ SUA DA 29.000đ /` |
| monet Region Directed | 0.068 | `CÀ PHÊ SỮA ĐÁ 29.000đ / Mở cửa 6:30 - 22:00 - DT 0905 123 456` |
| hokusai Classic | 0.695 | `I CÀ PH S0A ĐÁ 29. ood = / SH ee` |
| hokusai Semantic | 0.102 | `Í CÀ PHÊ SUA ĐÁ 29.000đ / Mở cửa 6:30 - 22:00 - ĐT 0905 123 456` |
| hokusai Region Directed | 0.085 | `/ CA PHÊ SUA ĐÁ 29.000đ Mở cửa 6:30 - 22:00 - ĐT 0905 123 456` |
| qibaishi Classic | 0.305 | `CAPRESUADA 29.0006 > Mở cua 6:30 22:00 DT 0905 123 456` |
| qibaishi Semantic | 0.169 | `CA PHÊ SUA ĐÁ 29.000đ ay Mở cửa ®30 - 22:00 DT 0905 123 456` |
| qibaishi Region Directed | 0.068 | `1 CÀ PHÊ SUA ĐÁ 29.000đ Mở cửa 6:30 - 22:00 - ĐT 0905 123 456` |

## Thời gian dựng (Node, 1 luồng CPU, máy kiểm thử)

| Ảnh | Họa sĩ | MP | Classic | Semantic | Số nét |
|---|---|---|---|---|---|
| 01_portrait | Van Gogh | 1.21 | 2837 ms | 3518 ms | 10780 |
| 01_portrait | Monet | 1.21 | 2285 ms | 3586 ms | 23725 |
| 01_portrait | Hokusai | 1.21 | 2676 ms | 3404 ms | 0 |
| 01_portrait | Tề Bạch Thạch | 1.21 | 2757 ms | 3654 ms | 1878 |
| 02_hand_thumb | Van Gogh | 0.76 | 2208 ms | 2390 ms | 7132 |
| 02_hand_thumb | Monet | 0.76 | 1533 ms | 2103 ms | 22843 |
| 02_hand_thumb | Hokusai | 0.76 | 1649 ms | 1788 ms | 0 |
| 02_hand_thumb | Tề Bạch Thạch | 0.76 | 1964 ms | 2035 ms | 469 |
| 03_hand_victory | Van Gogh | 0.77 | 2035 ms | 2224 ms | 7697 |
| 03_hand_victory | Monet | 0.77 | 1456 ms | 1995 ms | 23070 |
| 03_hand_victory | Hokusai | 0.77 | 1574 ms | 1781 ms | 0 |
| 03_hand_victory | Tề Bạch Thạch | 0.77 | 1909 ms | 2066 ms | 660 |
| 04_pose_beach | Van Gogh | 0.96 | 2495 ms | 2922 ms | 5204 |
| 04_pose_beach | Monet | 0.96 | 1902 ms | 2944 ms | 16395 |
| 04_pose_beach | Hokusai | 0.96 | 2167 ms | 2554 ms | 0 |
| 04_pose_beach | Tề Bạch Thạch | 0.96 | 2185 ms | 2607 ms | 523 |
| 05_animals | Van Gogh | 0.72 | 1873 ms | 2741 ms | 13442 |
| 05_animals | Monet | 0.72 | 1401 ms | 2460 ms | 19190 |
| 05_animals | Hokusai | 0.72 | 1565 ms | 2358 ms | 0 |
| 05_animals | Tề Bạch Thạch | 0.72 | 1634 ms | 2429 ms | 760 |
| 06_cat | Van Gogh | 0.67 | 1827 ms | 2587 ms | 54680 |
| 06_cat | Monet | 0.67 | 1271 ms | 2300 ms | 61524 |
| 06_cat | Hokusai | 0.67 | 1475 ms | 1863 ms | 0 |
| 06_cat | Tề Bạch Thạch | 0.67 | 1713 ms | 2032 ms | 865 |
| 07_architecture | Van Gogh | 0.96 | 2566 ms | 2670 ms | 3670 |
| 07_architecture | Monet | 0.96 | 1904 ms | 2482 ms | 15150 |
| 07_architecture | Hokusai | 0.96 | 2147 ms | 2184 ms | 0 |
| 07_architecture | Tề Bạch Thạch | 0.96 | 2244 ms | 2407 ms | 331 |
| 08_text_menu | Van Gogh | 0.96 | 2379 ms | 3185 ms | 18407 |
| 08_text_menu | Monet | 0.96 | 1735 ms | 2617 ms | 43074 |
| 08_text_menu | Hokusai | 0.96 | 2073 ms | 2291 ms | 0 |
| 08_text_menu | Tề Bạch Thạch | 0.96 | 2275 ms | 2540 ms | 481 |
| 09_object_motorcycle | Van Gogh | 0.97 | 2437 ms | 2619 ms | 5460 |
| 09_object_motorcycle | Monet | 0.97 | 1891 ms | 2573 ms | 19087 |
| 09_object_motorcycle | Hokusai | 0.97 | 2173 ms | 2252 ms | 0 |
| 09_object_motorcycle | Tề Bạch Thạch | 0.97 | 2323 ms | 2527 ms | 924 |

## P3: Region Directed, Artist Fusion, độ sâu ước lượng

**Artist Fusion · Van Gogh + 45% Monet (06_cat)** · Van Gogh | pha | Monet. Bức pha khác cả hai bức gốc ít hơn chúng khác nhau: là hai họa sĩ chia nhau từng mảng, không phải phong cách thứ ba.

| | Van Gogh ↔ Monet | Pha ↔ Van Gogh | Pha ↔ Monet |
|---|---|---|---|
| chênh lệch trung bình (0..255) | 22.4 | 4.4 | 18.4 |

![p3_fusion_cat.jpg](atelier/p3_fusion_cat.jpg)

**Region Directed · nền phía trên vẽ theo Hokusai trong bức Van Gogh (01_portrait)** · Ảnh gốc | Van Gogh | Van Gogh + vùng “Nền” (khoanh Lasso) giao cho Hokusai. Vùng vẽ tay được tin hoàn toàn; nửa dưới gần như không đổi.

| | Δ trong vùng | Δ ngoài vùng (nửa dưới) |
|---|---|---|
| so với bức Van Gogh | 19.1 | 0.2 |

![p3_region_artist.jpg](atelier/p3_region_artist.jpg)

**Độ sâu ước lượng · Monet (07_architecture)** · Bản đồ độ sâu ước lượng (sáng = gần) | Monet | Monet + phối cảnh xa gần 100%. Đây là ước lượng từ độ nét và vị trí, không phải model độ sâu.

| | Δ vùng xa | Δ vùng gần | SSIM xa (không → có) |
|---|---|---|---|
| so với Monet | 26.4 | 2.6 | 0.711 → 0.597 |

![p3_depth_arch.jpg](atelier/p3_depth_arch.jpg)


## Ảnh so sánh

Mỗi ảnh: **gốc | Classic | Semantic Assisted**, phóng to quanh vùng chính, cùng họa sĩ và tham số. Bản đầy đủ do script ghi vào `.cache/atelier/out`.

**01_portrait_hokusai**

![01_portrait_hokusai.jpg](atelier/01_portrait_hokusai.jpg)

**01_portrait_monet**

![01_portrait_monet.jpg](atelier/01_portrait_monet.jpg)

**01_portrait_qibaishi**

![01_portrait_qibaishi.jpg](atelier/01_portrait_qibaishi.jpg)

**01_portrait_vangogh**

![01_portrait_vangogh.jpg](atelier/01_portrait_vangogh.jpg)

**02_hand_thumb_hokusai**

![02_hand_thumb_hokusai.jpg](atelier/02_hand_thumb_hokusai.jpg)

**02_hand_thumb_qibaishi**

![02_hand_thumb_qibaishi.jpg](atelier/02_hand_thumb_qibaishi.jpg)

**04_pose_beach_monet**

![04_pose_beach_monet.jpg](atelier/04_pose_beach_monet.jpg)

**05_animals_vangogh**

![05_animals_vangogh.jpg](atelier/05_animals_vangogh.jpg)

**06_cat_monet**

![06_cat_monet.jpg](atelier/06_cat_monet.jpg)

**06_cat_vangogh**

![06_cat_vangogh.jpg](atelier/06_cat_vangogh.jpg)

**08_text_menu_hokusai**

![08_text_menu_hokusai.jpg](atelier/08_text_menu_hokusai.jpg)

**08_text_menu_monet**

![08_text_menu_monet.jpg](atelier/08_text_menu_monet.jpg)

**08_text_menu_qibaishi**

![08_text_menu_qibaishi.jpg](atelier/08_text_menu_qibaishi.jpg)

**08_text_menu_vangogh**

![08_text_menu_vangogh.jpg](atelier/08_text_menu_vangogh.jpg)

## Ảnh không có vùng nào được nhận diện

Các ảnh sau không có kết quả Semantic Vision dùng được, nên Semantic Assisted vẽ như Classic (đúng thiết kế an toàn): 07_architecture.
