package vn.t17.scan.core

import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File

class CornerDebug {
    @Test fun debug() {
        val f = System.getProperty("t17.cornerDebug") ?: ""
        assumeTrue(f.isNotEmpty())
        val im = TestImages.load(File(f))
        val eq = EdgeQuad(im, 560)
        println("work ${eq.w}x${eq.h} thr ${eq.thr} lo ${eq.thrLo} lines ${eq.lineList().size}")
        val c = eq.candidates(all = true)
        println("cands ${c.size}"); println(eq.lineList().joinToString { "%.0f/%.0f/%.0f".format(it[0] * 57.3, it[1], it[2]) })
        for (k in c.take(10)) println("%.4f sides %s c %.2f area %.2f q %s".format(k.score, k.sides.joinToString { "%.2f".format(it) }, k.contrast, k.area, k.q.joinToString(" ") { "%.0f,%.0f".format(it[0], it[1]) }))
        val d = PageDetector.detect(im)
        println("detect ${d.method} ${d.confidence} " + d.quad.joinToString(" ") { "%.3f,%.3f".format(it[0], it[1]) })
        // overlay: lines (blue), top-3 quads (red, orange, yellow)
        val sm = Raster2.resize(im, eq.w, eq.h)
        val px = sm.px
        fun dot(x: Int, y: Int, col: Int) { if (x in 0 until eq.w && y in 0 until eq.h) px[y * eq.w + x] = col }
        for (l in eq.lineList()) { val th = l[0]; val r = l[1]; for (t in -1000..1000) { val x = r * Math.cos(th) - t * Math.sin(th); val y = r * Math.sin(th) + t * Math.cos(th); dot(x.toInt(), y.toInt(), argb(60, 120, 255)) } }
        val cols = intArrayOf(argb(255, 0, 0), argb(255, 150, 0), argb(255, 255, 0))
        for ((i, k) in c.take(3).withIndex().reversed()) for (s in 0 until 4) { val a = k.q[s]; val b = k.q[(s + 1) % 4]; for (t in 0..400) { dot((a[0] + (b[0] - a[0]) * t / 400).toInt(), (a[1] + (b[1] - a[1]) * t / 400).toInt(), cols[i]) } }
        TestImages.save(sm, File("build/corner-debug.png"))
    }
}
