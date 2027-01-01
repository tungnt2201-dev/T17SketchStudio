package vn.t17.smartscan

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import vn.t17.scan.core.PageDetector
import vn.t17.scan.core.Raster
import vn.t17.scan.docquad.DocQuadNet
import vn.t17.smartscan.TestKit.app
import kotlin.math.hypot

/** The corner model (weights downloaded once) loads on this device's ABI and finds a drawn page (wood table, text lines). */
@RunWith(AndroidJUnit4::class)
class CornerModelTest {
    private val truth = listOf(180.0 to 200.0, 760.0 to 260.0, 700.0 to 1050.0, 120.0 to 980.0)

    private fun inside(x: Double, y: Double): Boolean {
        var c = false; var j = 3
        for (i in 0 until 4) {
            val (xi, yi) = truth[i]; val (xj, yj) = truth[j]
            if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c
            j = i
        }
        return c
    }

    private fun page(): Raster {
        val w = 900; val h = 1200
        val px = IntArray(w * h)
        for (y in 0 until h) for (x in 0 until w) {
            val grain = if (((y + x / 30) / 7) % 2 == 0) 0 else 12
            px[y * w + x] = if (inside(x + .5, y + .5)) {
                val t = ((y - 200) / 44)
                val line = t in 1..17 && (y - 200) % 44 < 5 && x > 220 && x < 520 + (t % 3) * 60
                if (line) 0xFF28283C.toInt() else 0xFFEEECE6.toInt()
            } else (0xFF000000.toInt() or ((120 + grain) shl 16) or ((92 + grain) shl 8) or (64 + grain))
        }
        return Raster(w, h, px)
    }

    @Test fun modelFindsThePage() {
        // weights are downloaded on first use (not in the APK): wait for them, skip when the emulator is offline
        DocQuadNet.fetch(app)
        val until = System.currentTimeMillis() + 120_000
        while (!DocQuadNet.ready(app) && System.currentTimeMillis() < until) Thread.sleep(500)
        org.junit.Assume.assumeTrue("corner model weights could not be downloaded", DocQuadNet.ready(app))
        val net = DocQuadNet.get(app)
        assertNotNull("corner model did not load", net)
        val im = page()
        val t0 = System.currentTimeMillis()
        val q = net!!.detect(im)
        val ms = System.currentTimeMillis() - t0
        assertNotNull(q)
        android.util.Log.i("CornerModelTest", "model ${q!!.quad} peak ${q.peak} mask ${q.maskIou} conf ${q.confidence} in $ms ms")
        assertTrue("confidence ${q.confidence}", q.confidence >= PageDetector.HINT_MIN)
        q.quad.forEachIndexed { i, p ->
            val d = hypot(p[0] * im.width - truth[i].first, p[1] * im.height - truth[i].second)
            assertTrue("corner $i off by $d px", d < 40)
        }
        val det = PageDetector.detect(im)
        assertTrue("detector ${det.method}", det.method.contains("model") || det.method.contains("checked"))
    }
}
