import java.net.URI
import java.security.MessageDigest

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

// ncnn (Tencent, BSD-3-Clause) is built from its release source, CPU only, with just the layers DocQuadNet uses
val ncnnVersion = "20261020"
val ncnnSha256 = "699d9acc67489eee0993a551ca1ebc247bbf0f4e33babe1dec810e6a9a52b988"
val ncnnDir = layout.buildDirectory.dir("ncnn-src").get().asFile

val fetchNcnn by tasks.registering {
    val out = ncnnDir
    outputs.dir(out)
    doLast {
        val src = File(out, "ncnn-$ncnnVersion")
        if (File(src, "CMakeLists.txt").isFile) return@doLast
        out.mkdirs()
        val zip = File(out, "ncnn.zip")
        URI("https://github.com/Tencent/ncnn/releases/download/$ncnnVersion/ncnn-$ncnnVersion-full-source.zip").toURL().openStream().use { i -> zip.outputStream().use { i.copyTo(it) } }
        val sha = MessageDigest.getInstance("SHA-256").digest(zip.readBytes()).joinToString("") { "%02x".format(it) }
        check(sha == ncnnSha256) { "ncnn source checksum mismatch: $sha" }
        copy { from(zipTree(zip)); into(src) }
        zip.delete()
    }
}

android {
    namespace = "vn.t17.scan.docquad"
    compileSdk = 35
    ndkVersion = "27.2.12479018"
    defaultConfig {
        minSdk = 29
        consumerProguardFiles("consumer-rules.pro")
        externalNativeBuild {
            cmake {
                arguments("-DNCNN_SOURCE_DIR=${File(ncnnDir, "ncnn-$ncnnVersion").absolutePath}", "-DANDROID_STL=c++_static")
            }
        }
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
    }
    externalNativeBuild { cmake { path = file("src/main/cpp/CMakeLists.txt"); version = "3.22.1" } }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    // the model is stored as is (no compression on top of fp16 weights)
    androidResources { noCompress += listOf("bin", "param") }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

tasks.matching { it.name.startsWith("configureCMake") || it.name.startsWith("buildCMake") || it.name.startsWith("generateJsonModel") }
    .configureEach { dependsOn(fetchNcnn) }

dependencies {
    api(project(":core-imaging"))
}
