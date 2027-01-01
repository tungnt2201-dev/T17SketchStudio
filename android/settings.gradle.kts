// T17 Smart Scan & OCR for Android.
// Pure Kotlin modules (core-imaging, ocr-engine) build on any JVM; pass -PjvmOnly=true to build and test
// only those (no Android SDK needed).
pluginManagement {
    repositories {
        if (providers.gradleProperty("jvmOnly").orNull != "true") google()
        maven("https://repo1.maven.org/maven2")
        // Google's mirror of Maven Central: used when Central answers 429 (rate limit) on shared CI runners
        maven("https://maven-central.storage-download.googleapis.com/maven2")
        gradlePluginPortal()
    }
    plugins {
        id("com.android.application") version "8.12.0"
        id("com.android.library") version "8.12.0"
        id("org.jetbrains.kotlin.jvm") version "2.2.21"
        id("org.jetbrains.kotlin.android") version "2.2.21"
        id("org.jetbrains.kotlin.plugin.compose") version "2.2.21"
        id("org.jetbrains.kotlin.plugin.serialization") version "2.2.21"
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        if (providers.gradleProperty("jvmOnly").orNull != "true") google()
        maven("https://repo1.maven.org/maven2")
        // Google's mirror of Maven Central: used when Central answers 429 (rate limit) on shared CI runners
        maven("https://maven-central.storage-download.googleapis.com/maven2")
        maven("https://jitpack.io") { content { includeGroup("cz.adaptech.tesseract4android") } }
    }
}
rootProject.name = "T17SmartScan"

include(":core-imaging", ":ocr-engine")
val jvmOnly = providers.gradleProperty("jvmOnly").orNull == "true"
if (!jvmOnly) include(":camera", ":enhance", ":ocr", ":pdf-editor", ":export", ":docquad", ":app")
