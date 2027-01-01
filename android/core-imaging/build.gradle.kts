import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins { id("org.jetbrains.kotlin.jvm") }

java { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
kotlin { compilerOptions { jvmTarget.set(JvmTarget.JVM_17) } }

dependencies {
    testImplementation(kotlin("test"))
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}

tasks.test {
    maxHeapSize = "3g"
    // corner benchmark on local photos (never committed): -Pt17.cornerBench=dir1:dir2 [-Pt17.cornerBench.every=N]
    for (k in listOf("t17.cornerBench", "t17.cornerBench.every", "t17.cornerBench.model", "t17.cornerDebug", "t17.modeSheet")) providers.gradleProperty(k).orNull?.let { systemProperty(k, it) }
    outputs.upToDateWhen { !project.hasProperty("t17.cornerBench") && !project.hasProperty("t17.cornerDebug") && !project.hasProperty("t17.modeSheet") }
    testLogging {
        events("passed", "failed", "skipped")
        showStandardStreams = true
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}
