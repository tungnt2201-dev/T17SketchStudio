plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Release signing comes from the environment (CI secret); without it the release APK is left unsigned.
val ksFile = System.getenv("T17_KEYSTORE")?.let { file(it) }?.takeIf { it.isFile }

android {
    namespace = "vn.t17.smartscan"
    compileSdk = 35
    ndkVersion = "27.2.12479018"

    defaultConfig {
        applicationId = "vn.t17.smartscan"
        minSdk = 29
        targetSdk = 35
        versionCode = 13
        versionName = "1.7.3"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (ksFile != null) create("release") {
            storeFile = ksFile
            storePassword = System.getenv("T17_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("T17_KEY_ALIAS") ?: "t17smartscan"
            keyPassword = System.getenv("T17_KEY_PASSWORD") ?: System.getenv("T17_KEYSTORE_PASSWORD")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // no key in CI: an unsigned APK, signed afterwards with the owner's key (scripts/sign-apk)
            signingConfig = if (ksFile != null) signingConfigs.getByName("release") else null
        }
        debug { applicationIdSuffix = ".debug"; versionNameSuffix = "-debug" }
    }

    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "armeabi-v7a", "x86_64")
            isUniversalApk = false
        }
    }

    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    buildFeatures { compose = true; buildConfig = true }
    packaging {
        // BouncyCastle (PDF encryption) brings post-quantum tables (Picnic, SIKE) that PDF never uses: ~4 MB
        resources { excludes += setOf("/META-INF/{AL2.0,LGPL2.1}", "META-INF/DEPENDENCIES", "META-INF/LICENSE*", "META-INF/NOTICE*", "org/bouncycastle/pqc/**") }
        // compressed dex: ~3 MB smaller download (phones that cannot fetch files over ~30 MB)
        dex { useLegacyPackaging = true }
        // compressed native libraries: smaller download, and the APK can be signed outside the build
        jniLibs { useLegacyPackaging = true }
    }
    testOptions { animationsDisabled = true }
    lint { abortOnError = false; checkReleaseBuilds = true }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

// versionCode per ABI so every split installs over the previous one
val abiCodes = mapOf("armeabi-v7a" to 1, "arm64-v8a" to 2, "x86_64" to 4)
androidComponents {
    onVariants { variant ->
        variant.outputs.forEach { out ->
            val abi = out.filters.find { it.filterType == com.android.build.api.variant.FilterConfiguration.FilterType.ABI }?.identifier
            val base = out.versionCode.orNull ?: 1
            if (abi != null) out.versionCode.set(base * 10 + (abiCodes[abi] ?: 0))
        }
    }
}

dependencies {
    implementation(project(":core-imaging"))
    implementation(project(":ocr-engine"))
    implementation(project(":camera"))
    implementation(project(":enhance"))
    implementation(project(":ocr"))
    implementation(project(":pdf-editor"))
    implementation(project(":export"))
    implementation(project(":docquad"))

    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.icons)
    implementation(libs.androidx.core)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime)
    implementation(libs.androidx.lifecycle.viewmodel)
    implementation(libs.androidx.navigation)
    implementation(libs.coroutines.android)
    implementation(libs.reorderable)
    implementation(libs.androidx.documentfile)
    debugImplementation(libs.compose.ui.tooling)

    testImplementation(libs.junit)
    androidTestImplementation(platform(libs.compose.bom))
    androidTestImplementation(libs.compose.ui.test)
    androidTestImplementation(libs.androidx.test.ext)
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.rules)
    androidTestImplementation(libs.androidx.test.uiautomator)
    debugImplementation(libs.compose.ui.test.manifest)
}
