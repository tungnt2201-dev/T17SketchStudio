import java.net.URI
import java.security.MessageDigest

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "vn.t17.scan.ocrandroid"
    compileSdk = 35
    defaultConfig { minSdk = 29; consumerProguardFiles("consumer-rules.pro") }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    buildFeatures { compose = true }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.material3)
    implementation(libs.androidx.core)
    implementation(libs.coroutines.android)
    api(project(":ocr-engine"))
    implementation(project(":enhance"))
    api(libs.onnxruntime.android)
    implementation(libs.tesseract4android)
}

// Tesseract language data (tessdata_fast, Apache-2.0): small enough (4.6 MB) to ship inside the APK so OCR of
// printed text works right after install. Downloaded at build time and checked by SHA-256.
val tessdata = mapOf(
    "vie.traineddata" to "79df64caf7bcfb2a27df5042ecb6121e196eada34da774956995747636d5bfa1",
    "eng.traineddata" to "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2",
)
val tessDir = layout.buildDirectory.dir("generated/tessassets")
val fetchTessdata by tasks.registering {
    outputs.dir(tessDir)
    doLast {
        val dir = tessDir.get().dir("tessdata").asFile.apply { mkdirs() }
        val cache = rootProject.file(".cache/tessdata")
        for ((name, sha) in tessdata) {
            val f = File(dir, name)
            fun hash(x: File) = MessageDigest.getInstance("SHA-256").digest(x.readBytes()).joinToString("") { "%02x".format(it) }
            if (f.isFile && hash(f) == sha) continue
            val local = File(cache, name)
            if (local.isFile && hash(local) == sha) local.copyTo(f, overwrite = true)
            else URI("https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/$name").toURL().openStream().use { i -> f.outputStream().use { i.copyTo(it) } }
            check(hash(f) == sha) { "SHA-256 mismatch for $name" }
        }
    }
}
android.sourceSets["main"].assets.srcDir(tessDir)
tasks.named("preBuild") { dependsOn(fetchTessdata) }
