# ONNX Runtime (JNI looks up these classes by name)
-keep class ai.onnxruntime.** { *; }
# Tesseract4Android (JNI)
-keep class com.googlecode.tesseract.android.** { *; }
# PdfBox-Android: fonts / filters loaded by reflection
-keep class com.tom_roush.pdfbox.** { *; }
-keep class com.tom_roush.fontbox.** { *; }
-dontwarn com.gemalto.jp2.**
-dontwarn org.bouncycastle.**
-dontwarn javax.xml.**
-dontwarn org.slf4j.**
# org.json is part of Android
-dontwarn org.json.**
