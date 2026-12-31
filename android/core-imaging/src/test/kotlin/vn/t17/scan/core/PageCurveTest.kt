package vn.t17.scan.core

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import kotlin.math.abs
import kotlin.math.sin

class PageCurveTest {
    /**
     * A page on a dark table whose top and bottom edges bow by [bow] of the width (an open book seen from
     * above), with dark horizontal rules that follow the bow. Corners at (150,150) (1050,150) (1050,1450) (150,1450).
     */
    private fun page(bow: Double): Raster {
        val w = 1200; val h = 1600
        val px = IntArray(w * h) { 0xFF4A3A2C.toInt() }
        val x0 = 150; val x1 = 1050; val y0 = 150; val y1 = 1450
        for (x in x0 until x1) {
            val u = (x - x0 + .5) / (x1 - x0)
            val d = bow * (x1 - x0) * sin(Math.PI * u) // outward at the top, outward at the bottom
            val top = y0 - d; val bot = y1 + d
            for (y in 0 until h) {
                if (y < top || y >= bot) continue
                val v = (y - top) / (bot - top)
                val rule = (1..12).any { k -> abs(v - k / 13.0) * (bot - top) < 2.5 }
                px[y * w + x] = if (rule) 0xFF202030.toInt() else 0xFFF0EEE8.toInt()
            }
        }
        return Raster(w, h, px)
    }

    private val q = listOf(pt(150.0, 150.0), pt(1050.0, 150.0), pt(1050.0, 1450.0), pt(150.0, 1450.0))

    @Test fun flatPageStaysStraight() {
        val c = PageCurve.estimate(page(0.0), q)
        assertTrue("flat page measured as curved: ${c.sag()}", c.isStraight)
    }

    @Test fun bowedEdgesAreMeasuredAndUnrolled() {
        val im = page(.05)
        val c = PageCurve.estimate(im, q)
        assertNotNull(c.top); assertNotNull(c.bottom)
        assertEquals(.05, c.top!![PageCurve.N / 2], .01)
        assertEquals(.05, c.bottom!![PageCurve.N / 2], .01)
        val out = PageCurve.warp(im, q, c, 450, 650)
        // each rule is now a straight row: its height at the left and in the middle agree
        fun ruleY(x: Int): List<Int> = (1 until out.height - 1).filter { y -> red(out.px[y * out.width + x]) < 90 && red(out.px[(y - 1) * out.width + x]) >= 90 }
        val left = ruleY(40); val mid = ruleY(225)
        assertEquals(12, left.size); assertEquals(12, mid.size)
        for (i in left.indices) assertTrue("rule $i: ${left[i]} vs ${mid[i]}", abs(left[i] - mid[i]) <= 3)
        // straight warp of the same page leaves the rules bent
        val flat = Geometry.warpPerspective(im, q, 450, 650)
        val r = (1 until flat.height - 1).filter { y -> red(flat.px[y * flat.width + 225]) < 90 && red(flat.px[(y - 1) * flat.width + 225]) >= 90 }
        assertTrue(r.first() < 10 || r.size != 12 || abs(r.first() - left.first()) > 8)
    }

    /** Flat SmartDoc pages (local data, -Pt17.cornerBench=...): how often a flat page is called curved. */
    @Test fun flatPagesOfTheBench() {
        val dirs = System.getProperty("t17.cornerBench")?.split(':')?.filter { it.isNotBlank() }?.map(::File) ?: emptyList()
        assumeTrue(dirs.isNotEmpty())
        var n = 0; var curved = 0
        for (dir in dirs) {
            val idx = JSONArray(File(dir, "index.json").readText())
            for (k in 0 until idx.length() step 4) {
                val o = idx.getJSONObject(k)
                val im = TestImages.load(File(dir, o.getString("file")))
                val c = o.getJSONArray("corners")
                val qq = (0 until 4).map { pt(c.getJSONArray(it).getDouble(0), c.getJSONArray(it).getDouble(1)) }
                val cv = PageCurve.estimate(im, qq)
                n++
                if (!cv.isStraight) { curved++; println("curved ${o.getString("file")} ${cv.sag()}") }
            }
        }
        println("flat pages called curved: $curved / $n")
    }
}
