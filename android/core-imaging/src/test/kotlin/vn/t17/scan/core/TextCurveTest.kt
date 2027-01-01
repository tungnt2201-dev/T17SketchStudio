package vn.t17.scan.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.roundToInt

class TextCurveTest {
    private val W = 1000; private val H = 1400

    /** rows of content: staff line y values (groups of 5) and text line bands, in the page's straight frame */
    private val staffLines = (0 until 6).flatMap { g -> (0 until 5).map { 120.0 + g * 150 + it * 11 } }
    private val textRows = (0 until 6).map { 1040.0 + it * 45 }

    /** page whose content moves down by [bend](x, y) px (spine-like bend, stronger near the bottom) */
    private fun page(bend: (Double, Double) -> Double): Raster {
        val px = IntArray(W * H) { 0xFFF4F2EE.toInt() }
        fun ink(x: Int, y: Int) { if (y in 0 until H) px[y * W + x] = 0xFF181818.toInt() }
        for (x in 40 until W - 40) {
            for (yl in staffLines) { val y = (yl + bend(x.toDouble(), yl)).roundToInt(); ink(x, y); ink(x, y + 1) }
            // notes: a blob every 37 px on the staves
            for ((i, yl) in staffLines.withIndex()) if (i % 5 == 2 && (x / 37) % 2 == 0 && x % 37 < 9) {
                val y = (yl + bend(x.toDouble(), yl)).roundToInt()
                for (dy in -5..5) ink(x, y + dy)
            }
            for (yt in textRows) {
                if ((x / 23) % 5 == 4) continue // spaces between words
                val y = (yt + bend(x.toDouble(), yt)).roundToInt()
                for (dy in 0 until 14) if ((x + dy) % 3 != 0) ink(x, y + dy)
            }
        }
        return Raster(W, H, px)
    }

    private val spine = { x: Double, y: Double -> val u = x / W; 38.0 * (y / H) * (u * u) + 6.0 * u }

    /** y of a thin dark line near [y0] in column [x] */
    private fun lineAt(im: Raster, x: Int, y0: Int, r: Int = 30): Int? =
        (y0 - r..y0 + r).filter { it in 1 until H }.sortedBy { abs(it - y0) }.firstOrNull { red(im.px[it * W + x]) < 90 && red(im.px[(it - 1) * W + x]) >= 90 }

    @Test fun flatPageIsLeftAlone() {
        assertNull(TextCurve.estimate(page { _, _ -> 0.0 }))
    }

    @Test fun bentLinesComeOutStraight() {
        val im = page(spine)
        val f = TextCurve.estimate(im)
        assertNotNull("bend not found", f)
        val out = TextCurve.warp(im, f!!)
        // last staff's lines: same height at the left, middle and right after the warp
        var worstBefore = 0; var worstAfter = 0
        for (yl in staffLines.takeLast(5).filterIndexed { i, _ -> i != 2 }) {
            val mid = lineAt(out, W / 2, (yl + spine(W / 2.0, yl)).roundToInt()) ?: continue
            for (x in listOf(80, 300, 700, 920)) {
                val a = lineAt(out, x, mid, 5) ?: error("line lost at x=$x y=$yl")
                worstAfter = maxOf(worstAfter, abs(a - mid))
                worstBefore = maxOf(worstBefore, abs((spine(x.toDouble(), yl) - spine(W / 2.0, yl)).roundToInt()))
            }
        }
        assertTrue("before $worstBefore px", worstBefore >= 15)
        assertTrue("after $worstAfter px", worstAfter <= 3)
    }

    @Test fun musicStavesAreNotPaperRulings() {
        val p = Pattern.detect(page { _, _ -> 0.0 })
        assertEquals("none", p.type)
    }

    @Test fun tableWedgeAtTheBorderIsPainted() {
        val im = Raster(600, 800, IntArray(600 * 800) { 0xFFFFFFFF.toInt() })
        // table wedge in the bottom-right corner
        for (y in 740 until 800) for (x in 0 until 600) if (x > 600 - (y - 740) * 3) im.px[y * 600 + x] = 0xFF302820.toInt()
        // a letter stroke touching the left border
        for (y in 300 until 330) for (x in 0 until 3) im.px[y * 600 + x] = 0xFF101010.toInt()
        val n = ScanCore.clearWedges(im, Raster.WHITE)
        assertTrue("painted $n", n > 1500)
        assertEquals(0xFFFFFFFF.toInt(), im.px[799 * 600 + 599])
        assertEquals(0xFF101010.toInt(), im.px[310 * 600 + 1])
    }
}
