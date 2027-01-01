package vn.t17.scan.core

import org.json.JSONArray
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The Kotlin port must do what the desktop Smart Scan core does: same page corners, same paper pattern,
 * nearly the same pixels, on simulated phone photos (perspective, shadow, fold, noise, wood / dark table).
 * Fixtures: node android/scripts/make-parity-fixtures.cjs (skipped when absent).
 */
class ParityTest {
    private fun cornerError(a: List<Pt>, b: List<Pt>) = a.indices.maxOf { hypot(a[it][0] - b[it][0], a[it][1] - b[it][1]) }
    private fun quadOf(j: JSONArray) = (0 until 4).map { pt(j.getJSONArray(it).getDouble(0), j.getJSONArray(it).getDouble(1)) }

    @Test
    fun matchesJavaScriptCore() {
        val dir = TestImages.parityDir()
        assumeTrue("parity fixtures not generated", dir != null)
        val index = JSONArray(File(dir, "index.json").readText())
        val out = File("build/parity").apply { mkdirs() }
        for (k in 0 until index.length()) {
            val c = index.getJSONObject(k)
            val id = c.getString("id")
            val photo = TestImages.load(File(dir, "$id.photo.png"))
            val t0 = System.currentTimeMillis()
            val det = PageDetector.detect(photo)
            val t1 = System.currentTimeMillis()
            val truth = quadOf(c.getJSONArray("truth"))
            val e = cornerError(det.quad, truth)
            assertTrue(det.confidence >= ScanCore.AUTO_CONF, "$id confidence ${det.confidence}")
            assertTrue(e < .01, "$id corner error ${"%.2f".format(e * 100)}%")
            val r = ScanCore.processPage(photo, ScanCore.defaultJob(c.getString("mode")), 1100)
            val t2 = System.currentTimeMillis()
            TestImages.save(r.image, File(out, "$id.kt.png"))
            val js = TestImages.load(File(dir, "$id.js.png"))
            val meta = c.getJSONObject("meta")
            val jsPat = meta.optJSONObject("pattern")?.getString("type")
            assertEquals(jsPat, r.meta.pattern?.type, "$id pattern")
            assertEquals(meta.getBoolean("inverted"), r.meta.inverted, "$id inverted")
            assertTrue(abs(meta.getDouble("skew") - r.meta.skew) <= .2, "$id skew js ${meta.getDouble("skew")} kt ${r.meta.skew}")
            assertTrue(abs(js.width - r.image.width) <= 1 && abs(js.height - r.image.height) <= 1, "$id size ${js.width}x${js.height} vs ${r.image.width}x${r.image.height}")
            val w = minOf(js.width, r.image.width); val h = minOf(js.height, r.image.height)
            var sum = 0.0; var big = 0
            for (y in 0 until h) for (x in 0 until w) {
                val a = js.px[y * js.width + x]; val b = r.image.px[y * r.image.width + x]
                val d = max(abs(red(a) - red(b)), max(abs(green(a) - green(b)), abs(blue(a) - blue(b))))
                sum += d
                if (d > 48) big++
            }
            val mad = sum / (w * h); val bigF = big.toDouble() / (w * h)
            println("$id detect ${t1 - t0} ms, process ${t2 - t1} ms, corner ${"%.3f".format(e * 100)}%, pattern ${r.meta.pattern?.type}, mean diff ${"%.2f".format(mad)}, >48: ${"%.3f".format(bigF * 100)}%")
            assertTrue(mad < 2.5, "$id mean abs diff $mad")
            assertTrue(bigF < .01, "$id strongly different pixels $bigF")
        }
    }
}
