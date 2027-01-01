package vn.t17.scan.core

import org.junit.Test
import kotlin.math.abs
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class CollageTest {
    private fun inside(s: Collage.Sheet, margin: Double = 11.99) = s.slots.all { it.x >= margin && it.y >= margin && it.x + it.w <= s.w - margin && it.y + it.h <= s.h - margin }
    private fun overlap(a: Collage.Slot, b: Collage.Slot) = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

    @Test fun twoCardsRealSizeOnA4() {
        val s = Collage.layout("card", listOf(1712 to 1080, 1080 to 1712), landscape = false)
        assertEquals(210.0, s.w); assertEquals(297.0, s.h)
        assertEquals(2, s.slots.size)
        s.slots.forEach { assertEquals(85.6, it.w, 1e-9); assertEquals(53.98, it.h, 1e-9) }
        // stacked: front above back, same column, centred
        assertEquals(s.slots[0].x, s.slots[1].x, 1e-9)
        assertTrue(s.slots[1].y > s.slots[0].y + 53.98)
        assertEquals(105.0, s.slots[0].x + 85.6 / 2, 1e-9)
        // the upright picture of the back is turned to landscape
        assertEquals(0, s.slots[0].turns); assertEquals(1, s.slots[1].turns)
        assertTrue(inside(s))
    }

    @Test fun manyCardsUseMoreColumns() {
        val s = Collage.layout("card", List(8) { 856 to 540 }, landscape = false)
        assertEquals(8, s.slots.size)
        assertTrue(inside(s))
        assertEquals(2, s.slots.map { it.x }.distinct().size)
        for (i in s.slots.indices) for (j in i + 1 until s.slots.size) assertTrue(!overlap(s.slots[i], s.slots[j]), "$i/$j overlap")
    }

    @Test fun gridKeepsShapesAndStaysOnTheSheet() {
        for (land in listOf(false, true)) for (kind in listOf("auto", "1", "2", "3")) for (n in 1..Collage.MAX_PIECES) {
            val sizes = List(n) { if (it % 2 == 0) 1000 to 1414 else 1600 to 900 }
            val s = Collage.layout(kind, sizes, land)
            assertEquals(n, s.slots.size)
            assertTrue(inside(s), "$kind $n $land inside")
            s.slots.forEachIndexed { i, sl ->
                val a = sizes[i].first.toDouble() / sizes[i].second
                assertTrue(abs(sl.w / sl.h - a) < 1e-6, "$kind $n shape kept")
            }
            for (i in s.slots.indices) for (j in i + 1 until s.slots.size) assertTrue(!overlap(s.slots[i], s.slots[j]), "$kind $n $land: $i/$j overlap")
        }
    }

    @Test fun suggestsCardsOnlyForCardShapes() {
        assertEquals("card", Collage.suggest(listOf(856 to 540, 540 to 857)))
        assertEquals("auto", Collage.suggest(listOf(1000 to 1414, 856 to 540)))
        assertEquals("card", Collage.suggest(listOf(1000 to 1414), cardJobs = true))
        assertEquals("auto", Collage.suggest(List(9) { 856 to 540 }))
    }

    @Test fun cardAspectIsUsedOnlyWhenAsked() {
        val q = listOf(pt(0.0, 0.0), pt(1650.0, 0.0), pt(1650.0, 1000.0), pt(0.0, 1000.0))
        val card = Geometry.quadSize(q, "card", 0, 0, 0)
        assertEquals(Geometry.CARD_RATIO, card.w.toDouble() / card.h, .01)
        val auto = Geometry.quadSize(q, "auto", 0, 0, 0)
        assertTrue(abs(auto.w.toDouble() / auto.h - Geometry.CARD_RATIO) > .03, "auto does not guess a card")
    }

    @Test fun resolution() {
        assertEquals(300 / 25.4, Collage.pxPerMm(5000, false), 1e-9)
        assertEquals(2400 / 297.0, Collage.pxPerMm(2400, false), 1e-9)
    }
}
