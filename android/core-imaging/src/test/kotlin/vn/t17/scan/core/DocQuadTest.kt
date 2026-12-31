package vn.t17.scan.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DocQuadTest {
    @Test fun decodesPeaksIntoThePhotosCoordinates() {
        // a 1000 x 500 photo: 256 x 128 in the square, 64 px of black above and below
        val b = DocQuad.box(1000, 500)
        assertEquals(256, b.w); assertEquals(128, b.h); assertEquals(64, b.oy)
        val n = DocQuad.OUT * DocQuad.OUT
        val heat = FloatArray(4 * n) { -8f }
        val cells = listOf(10 to 20, 50 to 20, 50 to 43, 10 to 43) // (x, y) on the 64 grid
        cells.forEachIndexed { c, (x, y) -> heat[c * n + y * 64 + x] = 6f }
        val mask = FloatArray(n) { i -> val x = i % 64; val y = i / 64; if (x in 11..50 && y in 21..43) 5f else -5f }
        val q = DocQuad.decode(heat, mask, b)
        // cell centre (x + .5) * 4 in the square, minus the offset, over the picture's size there
        assertEquals((10.5 * 4) / 256, q.quad[0][0], 1e-3)
        assertEquals((20.5 * 4 - 64) / 128, q.quad[0][1], 1e-3)
        assertEquals((50.5 * 4) / 256, q.quad[2][0], 1e-3)
        assertTrue(q.peak > .99)
        assertTrue("mask agreement ${q.maskIou}", q.maskIou > .85)
        assertTrue(q.confidence > .8)
    }

    @Test fun inputIsLetterboxedOnBlack() {
        val im = Raster(100, 50).apply { px.fill(0xFFFF0000.toInt()) }
        val (x, b) = DocQuad.input(im)
        val hw = 256 * 256
        assertEquals(0f, x[10 * 256 + 128], 0f)                 // above the picture: black
        assertEquals(1f, x[(b.oy + 5) * 256 + 128], 1e-3f)       // red plane inside
        assertEquals(0f, x[hw + (b.oy + 5) * 256 + 128], 1e-3f)  // green plane inside
    }
}
