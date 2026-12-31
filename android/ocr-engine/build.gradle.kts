import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins { id("org.jetbrains.kotlin.jvm") }

java { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
kotlin { compilerOptions { jvmTarget.set(JvmTarget.JVM_17) } }

val ortVersion = "1.32.0"

dependencies {
    api(project(":core-imaging"))
    // Provided at run time: org.json is part of Android; ONNX Runtime comes from onnxruntime-android in the app.
    compileOnly("org.json:json:20240303")
    compileOnly("com.microsoft.onnxruntime:onnxruntime:$ortVersion")
    testImplementation("org.json:json:20240303")
    testImplementation("com.microsoft.onnxruntime:onnxruntime:$ortVersion")
    testImplementation(kotlin("test"))
    testImplementation("junit:junit:4.13.2")
    testImplementation(project(":core-imaging"))
}

tasks.test {
    providers.gradleProperty("t17.table").orNull?.let { systemProperty("t17.table", it) }
    outputs.upToDateWhen { !project.hasProperty("t17.table") }
    maxHeapSize = "3g"
    // real model + real pages: set T17_MODELS=/path/with/handwriting-vi (skipped when absent)
    environment("T17_ROOT", rootDir.parentFile.absolutePath)
    testLogging {
        events("passed", "failed", "skipped")
        showStandardStreams = true
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}
