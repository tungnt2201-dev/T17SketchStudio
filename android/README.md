# T17 Smart Scan & OCR (Android)

Ứng dụng Android quét tài liệu, làm sạch ảnh và nhận dạng chữ tiếng Việt, tách ra từ Smart Scan của
T17 Sketch Studio. Chạy hoàn toàn offline: không đăng nhập, không quảng cáo, không gửi ảnh lên máy chủ.
Mạng chỉ được dùng khi người dùng bấm tải gói mô hình OCR.

- Android 10 (API 29) trở lên, Kotlin + Jetpack Compose + Material 3, MVVM.
- Camera: CameraX, tìm mép trang trực tiếp trên khung hình, tự chụp khi trang đứng yên.
- Làm sạch: thuật toán Smart Scan của bản desktop chuyển sang Kotlin (khử bóng, nếp gấp, vết bẩn, làm trắng
  giấy, làm đậm và sắc nét chữ, xóa dòng kẻ / ô ly / lưới, nắn phối cảnh, xoay thẳng), 7 chế độ.
- OCR: Tesseract (vie + eng, có sẵn trong APK) cho chữ in; VietOCR (ONNX, gói tải thêm ~40 MB) cho chữ viết tay.
- PDF: xuất PDF ảnh, PDF tìm kiếm được (lớp chữ OCR ẩn), JPG, PNG, TXT; công cụ PDF sắp xếp, xoay, xóa,
  chèn, tách, gộp trang mà không làm giảm chất lượng (copy trang gốc bằng PdfBox).
- Ghép trang (1.3): nhiều bản scan trên một tờ A4 (lưới 1-3 cột hoặc tự động, tối đa 12 bản), hoặc thẻ 2 mặt
  (CCCD, bằng lái) đúng cỡ thật 85,6 × 54 mm (`core-imaging` Collage). Trang ghép giữ các bản gốc bên trong
  nên đổi bố cục hoặc tách lại được. Camera có chế độ "Thẻ 2 mặt": chụp mặt trước, mặt sau, rồi ghép.

## Mô-đun

| Mô-đun | Nội dung |
| --- | --- |
| `core-imaging` | Kotlin thuần (JVM): Raster, hình học, tìm trang, Smart Scan pipeline, bố cục ghép trang. Kiểm tra khớp bản JS desktop (ParityTest). |
| `ocr-engine` | Kotlin thuần: tách dòng, VietOCR, sửa chính tả tiếng Việt, tài liệu OCR (schema t17.ocr/1), gói mô hình. |
| `camera` | CameraX, phân tích khung hình tìm trang. |
| `enhance` | Bitmap ⇄ Raster, giải mã ảnh an toàn bộ nhớ, xử lý trang nền. |
| `ocr` | Tesseract4Android + ONNX Runtime, dịch vụ OCR. |
| `pdf-editor` | Hiển thị trang PDF, sửa trang không mất chất lượng, ghi PDF tìm kiếm được. |
| `export` | Xuất PDF / JPG / PNG / TXT qua Storage Access Framework, chia sẻ. |
| `app` | Giao diện Compose: Thư viện, Camera, Tài liệu, Sửa trang, OCR, Công cụ PDF, Cài đặt. |

## Build

Cần JDK 17+ và Android SDK (compileSdk 35). Mạng tới `google()`, Maven Central và JitPack (Tesseract4Android).

```bash
cd android
./gradlew assembleDebug            # APK debug (từng ABI) trong app/build/outputs/apk/debug
./gradlew assembleRelease          # APK release, chưa ký nếu không có khóa
./gradlew :core-imaging:test :ocr-engine:test   # kiểm thử Kotlin thuần, không cần Android SDK
```

Chỉ build và kiểm thử hai mô-đun Kotlin thuần (máy không có Android SDK): `./gradlew -PjvmOnly=true :core-imaging:test :ocr-engine:test`.
Muốn so khớp với bản desktop, tạo dữ liệu mẫu trước: `node scripts/make-parity-fixtures.cjs`.

APK được tách theo ABI: `arm64-v8a` (hầu hết điện thoại hiện nay), `armeabi-v7a` (máy 32-bit cũ), `x86_64` (giả lập).

### Ký APK release

- Trong CI: đặt secret `T17_KEYSTORE_B64` (keystore mã hóa base64) và `T17_KEYSTORE_PASSWORD`; alias `t17smartscan`.
- Hoặc ký APK chưa ký sau khi build: `scripts/sign-apk.sh my-release.jks <mật khẩu> app-arm64-v8a-release-unsigned.apk`
  (dùng `apksig` từ Maven Central, ký v2 và kiểm tra lại chữ ký).
- Mọi bản cập nhật phải ký bằng cùng một khóa; mất khóa thì phải gỡ app cũ rồi cài lại.

### CI

`.github/workflows/android.yml`: chạy kiểm thử Kotlin thuần, build APK release + debug, rồi chạy kiểm thử trên giả lập
ở 3 cấu hình (điện thoại API 34 tai thỏ đục lỗ + điều hướng cử chỉ; máy nhỏ API 29 RAM 1.5 GB tai thỏ dài + 3 nút;
máy tính bảng API 31 tai thỏ góc + 3 nút). Kiểm thử chụp ảnh màn hình từng màn và kiểm tra không có nút nào nằm
dưới thanh trạng thái, tai thỏ, thanh điều hướng hay vùng cử chỉ. APK và ảnh chụp được đưa vào bản phát hành nháp `android-ci`.

## Gói mô hình OCR

Mô hình lớn không nằm trong APK. Trong Cài đặt:

- **Tải về** `t17.handwriting-vi` (VietOCR vgg_transformer, Apache-2.0) từ nhánh `model-packs` của repo, ghim theo commit
  và kiểm tra SHA-256.
- **Nhập** tệp `.t17model` của T17 Sketch Studio (manifest + encoder/decoder ONNX + vocab.json, kiểm tra SHA-256).

Gói có giấy phép không rõ hoặc hạn chế (ví dụ mô hình huấn luyện thêm trên HAT2023) được đánh dấu **chỉ dùng cá nhân /
nội bộ**: app cảnh báo khi nhập, và các gói này không bao giờ được đưa vào APK hay bản phát hành công khai.

## Giấy phép bên thứ ba

Tesseract + tessdata_fast, Tesseract4Android, VietOCR, PdfBox-Android, AndroidX / Compose / CameraX, Reorderable,
Kotlin: Apache-2.0. ONNX Runtime: MIT. Danh sách cũng có trong app (Cài đặt → Giấy phép mã nguồn mở).
