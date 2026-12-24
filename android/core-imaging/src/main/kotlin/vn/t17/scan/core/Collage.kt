package vn.t17.scan.core

import kotlin.math.ceil
import kotlin.math.min

/**
 * Several scans on one sheet ("Ghép trang"): ID cards at their real size (CCCD, driving licence: front and
 * back on one A4 page, as for a photocopy), or any pictures in a grid. All sizes in millimetres on the sheet;
 * the caller draws at its own pixels per millimetre.
 */
object Collage {
    const val A4_W = 210.0
    const val A4_H = 297.0
    const val CARD_W = 85.6
    const val CARD_H = 53.98
    const val MAX_PIECES = 12

    /** Layout id -> Vietnamese label, in the order shown. */
    val LAYOUTS = linkedMapOf(
        "card" to "Thẻ cỡ thật (CCCD, bằng lái)",
        "auto" to "Tự động",
        "1" to "1 cột",
        "2" to "2 cột",
        "3" to "3 cột",
    )

    /**
     * Where one piece goes: its box on the sheet (mm, top-left origin) and quarter turns clockwise to apply
     * to the piece before it is fitted into the box (card layout turns upright cards to landscape).
     */
    data class Slot(val x: Double, val y: Double, val w: Double, val h: Double, val turns: Int = 0)

    data class Sheet(val w: Double, val h: Double, val slots: List<Slot>)

    fun sheet(landscape: Boolean): Pair<Double, Double> = if (landscape) A4_H to A4_W else A4_W to A4_H

    /** Looks like an ID-1 card (either way up): aspect within 6 % of 85.6 : 54. */
    fun isCardShape(w: Int, h: Int): Boolean {
        if (w <= 0 || h <= 0) return false
        val r = maxOf(w, h).toDouble() / minOf(w, h)
        return kotlin.math.abs(r - Geometry.CARD_RATIO) / Geometry.CARD_RATIO < .06
    }

    /** Best layout for these pieces (pixel sizes): real-size cards when every piece is card-shaped. */
    fun suggest(sizes: List<Pair<Int, Int>>, cardJobs: Boolean = false): String =
        if (sizes.isNotEmpty() && sizes.size <= 8 && (cardJobs || sizes.all { isCardShape(it.first, it.second) })) "card" else "auto"

    /** Columns for the "auto" layout. */
    fun autoCols(n: Int, landscape: Boolean): Int = if (landscape) when {
        n <= 3 -> n.coerceAtLeast(1)
        n == 4 -> 2
        n <= 6 -> 3
        else -> 4
    } else when {
        n <= 3 -> 1
        n <= 6 -> 2
        else -> 3
    }

    /**
     * Places [sizes] (pixel width x height of each piece, in order) on an A4 sheet. Pieces keep their shape
     * (fitted and centred in their cell), except in the card layout, where each piece fills a real-size card.
     */
    fun layout(kind: String, sizes: List<Pair<Int, Int>>, landscape: Boolean, margin: Double = 12.0, gap: Double = 8.0): Sheet {
        val (W, H) = sheet(landscape)
        val n = sizes.size
        if (n == 0) return Sheet(W, H, emptyList())
        if (kind == "card") cardLayout(sizes, W, H, margin, gap)?.let { return it }
        val cols = when (kind) {
            "1" -> 1; "2" -> 2; "3" -> 3
            else -> autoCols(n, landscape)
        }.coerceAtMost(n)
        val rows = ceil(n / cols.toDouble()).toInt()
        val cw = (W - 2 * margin - (cols - 1) * gap) / cols
        val ch = (H - 2 * margin - (rows - 1) * gap) / rows
        val slots = sizes.mapIndexed { i, (pw, ph) ->
            val r = i / cols
            // a short last row is centred
            val inRow = if (r == rows - 1) n - r * cols else cols
            val c = i % cols
            val rowW = inRow * cw + (inRow - 1) * gap
            val cx = (W - rowW) / 2 + c * (cw + gap)
            val cy = margin + r * (ch + gap)
            val a = if (pw > 0 && ph > 0) pw.toDouble() / ph else 1.0
            val (w, h) = if (cw / ch > a) ch * a to ch else cw to cw / a
            Slot(cx + (cw - w) / 2, cy + (ch - h) / 2, w, h)
        }
        return Sheet(W, H, slots)
    }

    /** Real-size cards, landscape, in the fewest columns that fit; the block is centred on the sheet. */
    private fun cardLayout(sizes: List<Pair<Int, Int>>, W: Double, H: Double, margin: Double, gap: Double): Sheet? {
        val n = sizes.size
        // a bit more room between the two sides of a card than between grid cells, as on a photocopy
        val g = gap * 1.5
        for (cols in 1..3) {
            val rows = ceil(n / cols.toDouble()).toInt()
            val bw = cols * CARD_W + (cols - 1) * g
            val bh = rows * CARD_H + (rows - 1) * g
            if (bw > W - 2 * margin || bh > H - 2 * margin) continue
            val x0 = (W - bw) / 2
            val y0 = (H - bh) / 2
            val slots = sizes.mapIndexed { i, (pw, ph) ->
                val r = i / cols; val c = i % cols
                Slot(x0 + c * (CARD_W + g), y0 + r * (CARD_H + g), CARD_W, CARD_H, if (ph > pw) 1 else 0)
            }
            return Sheet(W, H, slots)
        }
        return null
    }

    /** Pixels per millimetre for a sheet whose long side should be about [longSidePx]. */
    fun pxPerMm(longSidePx: Int, landscape: Boolean): Double {
        val (w, h) = sheet(landscape)
        return min(300 / 25.4, longSidePx / maxOf(w, h))
    }
}
