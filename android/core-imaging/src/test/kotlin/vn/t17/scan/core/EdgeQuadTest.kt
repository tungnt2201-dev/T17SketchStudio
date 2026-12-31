package vn.t17.scan.core

import org.junit.Test
import kotlin.math.sin
import kotlin.random.Random
import kotlin.test.assertTrue

/**
 * Hard cases for the page corners, drawn here (no photos in the repo): white page on light wood with glare
 * across one side, white page lying on a second white sheet (faint edge), white page on a white table.
 */
class EdgeQuadTest {
    private fun inQuad(x: Double, y: Double, q: List<Pt>): Boolean {
        var sign = 0
        for (i in 0 until 4) {
            val a = q[i]; val b = q[(i + 1) % 4]
            val c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])
            val s = if (c > 0) 1 else -1
            if (sign == 0) sign = s else if (s != sign) return false
        }
        return true
    }

    private fun scene(w: Int, h: Int, page: List<Pt>, table: (Int, Int) -> Int, paper: Int = argb(236, 236, 240),
                      under: List<Pt>? = null, glare: Triple<Double, Double, Double>? = null): Raster {
        val rnd = Random(3)
        val px = IntArray(w * h)
        for (y in 0 until h) for (x in 0 until w) {
            var c = table(x, y)
            if (under != null && inQuad(x + .5, y + .5, under)) c = argb(232, 232, 236)
            if (inQuad(x + .5, y + .5, page)) {
                c = paper
                // a few lines of text
                val u = (x - page[0][0]) / (page[1][0] - page[0][0])
                val row = ((y - page[0][1]) / 18).toInt()
                if (row in 3..20 && row % 2 == 1 && u in .12..(.6 + .3 * sin(row.toDouble())) && (y % 18) in 4..9) c = argb(40, 40, 60)
            }
            if (glare != null) {
                val d = Math.hypot(x - glare.first, y - glare.second) / glare.third
                if (d < 1) { val k = (1 - d) * (1 - d); c = argb(c8(red(c) + (255 - red(c)) * k), c8(green(c) + (255 - green(c)) * k), c8(blue(c) + (255 - blue(c)) * k)) }
            }
            val n = rnd.nextInt(-3, 4)
            px[y * w + x] = argb(c8((red(c) + n).toFloat()), c8((green(c) + n).toFloat()), c8((blue(c) + n).toFloat()))
        }
        return Raster(w, h, px)
    }

    private fun check(name: String, im: Raster, truth: List<Pt>) {
        val d = PageDetector.detect(im)
        val q = d.quad.map { pt(it[0] * im.width, it[1] * im.height) }
        val iou = CornerBench.iou(q, truth)
        println("$name: ${d.method} conf ${d.confidence} IoU ${"%.3f".format(iou)}")
        assertTrue(iou > .9, "$name IoU $iou (${d.method})")
    }

    private val wood = { x: Int, y: Int -> val g = (12 * sin((x * .7 + y * .35) * .21) + 6 * sin(x * .05 + y * .9)).toInt(); argb(205 + g, 180 + g, 140 + g) }

    @Test fun glareAcrossThePageOnWood() {
        val page = listOf(pt(220.0, 120.0), pt(640.0, 160.0), pt(610.0, 760.0), pt(170.0, 720.0))
        check("glare", scene(800, 900, page, wood, glare = Triple(640.0, 500.0, 260.0)), page)
    }

    @Test fun pageOnAnotherWhiteSheet() {
        val page = listOf(pt(250.0, 260.0), pt(660.0, 330.0), pt(590.0, 860.0), pt(150.0, 790.0))
        // the sheet below sticks out at the top, turned the other way
        val under = listOf(pt(380.0, 10.0), pt(790.0, 120.0), pt(640.0, 600.0), pt(230.0, 470.0))
        check("two sheets", scene(800, 900, page, { x, y -> argb(150 + (x + y) / 60, 140 + (x + y) / 60, 130) }, paper = argb(240, 240, 244), under = under), page)
    }

    @Test fun whitePageOnWhiteTable() {
        val page = listOf(pt(160.0, 140.0), pt(620.0, 120.0), pt(660.0, 760.0), pt(130.0, 780.0))
        check("white table", scene(800, 900, page, { _, _ -> argb(226, 222, 224) }, paper = argb(236, 238, 246)), page)
    }

    @Test fun laptopEdgeBesideThePage() {
        // light table, page edge faint; a dark laptop a little to the right, parallel to the page
        val page = listOf(pt(230.0, 250.0), pt(560.0, 240.0), pt(565.0, 800.0), pt(170.0, 780.0))
        val table = { x: Int, y: Int -> if (x > 690 - (y - 200) / 40) argb(45, 45, 50) else argb(200 - y / 30, 182 - y / 30, 150 - y / 30) }
        check("laptop", scene(800, 900, page, table, paper = argb(222, 222, 226)), page)
    }
}
