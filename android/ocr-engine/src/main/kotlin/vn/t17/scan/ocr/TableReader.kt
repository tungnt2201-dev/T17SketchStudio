package vn.t17.scan.ocr

import vn.t17.scan.core.Raster
import vn.t17.scan.core.Raster2
import vn.t17.scan.core.argb
import vn.t17.scan.core.c8
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Pages with ruled tables: the page is turned upright (a table photographed sideways), the table's ruling is
 * found, every cell is read on its own, and the result is Markdown: text above the table, the table as
 * `| a | b |` rows, text below. Rows printed without a line between them are split on the lines of the
 * column that has one entry per row.
 */
object TableReader {

    /* ---------------- orientation ---------------- */

    /**
     * 0 when the text lines run across the picture, 90 when they run up/down (page turned sideways).
     * Letters of a word are close side by side, lines are further apart: smearing small gaps along the text
     * direction gives long runs, across it short ones.
     */
    fun axis(dark0: BooleanArray, w: Int, h: Int): Int {
        // without the rules of tables and frames (long runs either way)
        val dark = dark0.copyOf()
        val long = max(40, min(w, h) / 20)
        for (y in 0 until h) { var x = 0; while (x < w) { if (!dark0[y * w + x]) { x++; continue }; var e = x; while (e < w && dark0[y * w + e]) e++; if (e - x > long) for (k in x until e) dark[y * w + k] = false; x = e } }
        for (x in 0 until w) { var y = 0; while (y < h) { if (!dark0[y * w + x]) { y++; continue }; var e = y; while (e < h && dark0[e * w + x]) e++; if (e - y > long) for (k in y until e) dark[k * w + x] = false; y = e } }
        // in each tile with text: lines of text leave empty rows between them, but hardly any empty columns
        val t = max(60, min(w, h) / 6)
        var votesH = 0.0; var votesV = 0.0
        var ty = 0
        while (ty + t / 2 < h) {
            var tx = 0
            while (tx + t / 2 < w) {
                val x1 = min(w, tx + t); val y1 = min(h, ty + t)
                val rows = IntArray(y1 - ty); val cols = IntArray(x1 - tx); var ink = 0
                for (y in ty until y1) for (x in tx until x1) if (dark[y * w + x]) { rows[y - ty]++; cols[x - tx]++; ink++ }
                if (ink > (x1 - tx) * (y1 - ty) * .01) {
                    // span between the first and the last inked row / column, share of empty ones inside it
                    fun emptyShare(a: IntArray): Double {
                        val f = a.indexOfFirst { it > 0 }; val l = a.indexOfLast { it > 0 }
                        if (f < 0 || l - f < 8) return 0.0
                        return (f..l).count { a[it] == 0 }.toDouble() / (l - f + 1)
                    }
                    val er = emptyShare(rows); val ec = emptyShare(cols)
                    if (er > ec + .05) votesH += er - ec else if (ec > er + .05) votesV += ec - er
                }
                tx += t
            }
            ty += t
        }
        return if (votesV > votesH * 1.2) 90 else 0
    }

    /** Dark pixels of a cleaned page (Otsu on the normalised grey, at most [side] px). */
    class Ink(val w: Int, val h: Int, val dark: BooleanArray, val scale: Double)

    fun ink(img: Raster, side: Int = 1800): Ink {
        val (w, h) = Raster2.fitLimit(img.width, img.height, side)
        val sm = if (w == img.width && h == img.height) img else Raster2.resize(img, w, h)
        val N = OcrPrep.normalise(sm)
        val t = min(200, OcrPrep.otsu(N.gray)).toFloat()
        return Ink(w, h, BooleanArray(w * h) { N.gray[it] < t }, w.toDouble() / img.width)
    }

    /* ---------------- ruling ---------------- */

    /** A ruled table: column boundaries xs, row boundaries ys (pixels of the image it was found on). */
    class Grid(val xs: List<Int>, val ys: List<Int>, val vCover: (Int, Int, Int) -> Double, val hCover: (Int, Int, Int) -> Double) {
        val cols get() = xs.size - 1
        val rows get() = ys.size - 1
    }

    private class Seg(val pos: Double, val a: Int, val b: Int)

    /** Long straight runs of ink along rows (horizontal) or columns; small gaps are bridged. */
    private fun lines(ink: Ink, horizontal: Boolean, minLen: Int): List<Seg> {
        val w = ink.w; val h = ink.h; val d = ink.dark
        val outer = if (horizontal) h else w; val inner = if (horizontal) w else h
        // a line may wander by a pixel or two (slight skew, curved paper): look at a few rows together
        val band = if (horizontal) 3 else 5
        // photocopied rules break up: bridge gaps up to ~1% of the page (text rows are thrown out below by their height)
        val gapMax = max(4, inner / 120)
        val hits = ArrayList<Triple<Int, Int, Int>>() // row, from, to
        for (o in 0 until outer) {
            var start = -1; var last = -1; var cnt = 0
            // a rule is ink nearly all along; letters bridged over small gaps are not
            fun keep() = last - start >= minLen && cnt >= (last - start + 1) * .8
            for (i in 0 until inner) {
                var on = false
                for (k in -band / 2..band / 2) {
                    val oo = o + k
                    if (oo < 0 || oo >= outer) continue
                    if (if (horizontal) d[oo * w + i] else d[i * w + oo]) { on = true; break }
                }
                if (on) { if (start < 0) { start = i; cnt = 0 }; last = i; cnt++ }
                else if (start >= 0 && i - last > gapMax) { if (keep()) hits.add(Triple(o, start, last)); start = -1 }
            }
            if (start >= 0 && keep()) hits.add(Triple(o, start, last))
        }
        // neighbouring rows with overlapping runs are one line
        val out = ArrayList<Seg>()
        val sorted = hits.sortedBy { it.first }
        val used = BooleanArray(sorted.size)
        for (i in sorted.indices) {
            if (used[i]) continue
            var s = 0.0; var n = 0; var a = sorted[i].second; var b = sorted[i].third; var lastRow = sorted[i].first; val firstRow = lastRow
            for (j in i until sorted.size) {
                if (used[j]) continue
                val (r, x0, x1) = sorted[j]
                if (r - lastRow > 2) break
                if (min(b, x1) - max(a, x0) > minLen / 2) { used[j] = true; s += r; n++; a = min(a, x0); b = max(b, x1); lastRow = r }
            }
            // a rule is thin; a line of text bridged into one run is as thick as its letters
            // (a long rule may lean a little: sheared photo, curved paper)
            if (lastRow - firstRow <= band + max(6, outer / 250) + (b - a) * .03) out.add(Seg(s / n, a, b))
        }
        return out
    }

    private fun merge(v: List<Double>, tol: Double): List<Int> {
        val out = ArrayList<Double>()
        for (x in v.sorted()) if (out.isEmpty() || x - out.last() > tol) out.add(x) else out[out.size - 1] = (out.last() + x) / 2
        return out.map { it.roundToInt() }
    }

    fun grid(ink: Ink): Grid? {
        val w = ink.w; val h = ink.h
        val hs = lines(ink, true, (w * .2).toInt())
        val vs = lines(ink, false, (h * .06).toInt())
        if (hs.size < 2 || vs.size < 2) return null
        // the table: long vertical rules give its height, the long horizontal rules in that height its width
        // (the paper's own edge and lines outside the table fall away)
        val vLong = vs.filter { it.b - it.a >= h * .12 }
        if (vLong.size < 2) return null
        val ya = vLong.map { it.a }.sorted()[vLong.size / 2]; val yb = vLong.map { it.b }.sorted()[vLong.size / 2]
        val hMid = hs.filter { it.pos >= ya - 12 && it.pos <= yb + 12 }
        if (hMid.isEmpty()) return null
        val hx0 = hMid.minOf { it.a }; val hx1 = hMid.maxOf { it.b }
        val vIn = vs.filter { it.pos >= hx0 - 12 && it.pos <= hx1 + 12 && min(it.b, yb) - max(it.a, ya) > 0 }
        if (vIn.size < 2) return null
        val ty0 = vIn.minOf { it.a }; val ty1 = vIn.maxOf { it.b }
        val hIn = hs.filter { it.pos >= ty0 - 12 && it.pos <= ty1 + 12 && it.b - it.a > (hx1 - hx0) * .25 }
        if (hIn.size < 2) return null
        val left = hIn.minOf { it.a }; val right = hIn.maxOf { it.b }
        // keep vertical rules that run through a good part of the table: pieces of one wavy or broken rule
        // (photocopy, curved paper) count together
        val groups = ArrayList<MutableList<Seg>>()
        for (sg in vIn.sortedBy { it.pos }) {
            val gr = groups.lastOrNull()
            if (gr != null && sg.pos - gr.last().pos <= max(6.0, w * .008)) gr.add(sg) else groups.add(mutableListOf(sg))
        }
        val tall = groups.filter { gr -> gr.sumOf { it.b - it.a } > (ty1 - ty0) * .3 }.map { gr -> gr.sumOf { it.pos * (it.b - it.a) } / gr.sumOf { it.b - it.a } }
        var xs = merge(tall + listOf(left.toDouble(), right.toDouble()), max(8.0, w * .012))
        xs = xs.filter { it >= left - 4 && it <= right + 4 }
        if (xs.size < 3) return null
        // row rules: many tables rule only some columns, so a rule across one column is enough
        val narrow = (1 until xs.size).minOf { xs[it] - xs[it - 1] }
        val hAll = lines(ink, true, max(20, (narrow * .6).toInt())).filter { sg ->
            sg.pos >= ty0 - 6 && sg.pos <= ty1 + 6 && (1 until xs.size).any { c -> min(sg.b, xs[c]) - max(sg.a, xs[c - 1]) > (xs[c] - xs[c - 1]) * .6 } }
        var ys = merge(hIn.map { it.pos } + hAll.map { it.pos } + listOf(ty0.toDouble(), ty1.toDouble()), max(6.0, h * .006))
        ys = ys.filter { it >= ty0 - 4 && it <= ty1 + 4 }
        if (ys.size < 2) return null
        // how much of a boundary is really drawn between two points (merged cells have none)
        fun vCover(x: Int, y0: Int, y1: Int): Double {
            var on = 0; var n = 0
            for (y in y0 until y1) { n++; for (dx in -3..3) { val xx = x + dx; if (xx in 0 until w && ink.dark[y * w + xx]) { on++; break } } }
            return if (n == 0) 1.0 else on.toDouble() / n
        }
        fun hCover(y: Int, x0: Int, x1: Int): Double {
            var on = 0; var n = 0
            for (x in x0 until x1) { n++; for (dy in -3..3) { val yy = y + dy; if (yy in 0 until h && ink.dark[yy * w + x]) { on++; break } } }
            return if (n == 0) 1.0 else on.toDouble() / n
        }
        return Grid(xs, ys, ::vCover, ::hCover)
    }

    /* ---------------- reading ---------------- */

    class Cell(val r: Int, val c: Int, var text: String = "", var words: List<OcrWord> = emptyList())

    private fun crop(img: Raster, x0: Int, y0: Int, x1: Int, y1: Int, scale: Double, wipe: List<Int> = emptyList(), vRun: Int = 0): Raster {
        val w = max(1, x1 - x0); val h = max(1, y1 - y0)
        val src = Raster(w, h, IntArray(w * h) { val x = x0 + it % w; val y = y0 + it / w; img.px[y.coerceIn(0, img.height - 1) * img.width + x.coerceIn(0, img.width - 1)] })
        fun isDark(p: Int) = ((p shr 16 and 255) + (p shr 8 and 255) + (p and 255)) < 3 * 140
        // pieces of vertical rules (much taller than a letter) near the sides of the crop
        if (vRun > 0) for (x in 0 until w) {
            if (x > w * .15 && x < w * .85) continue
            var y = 0
            while (y < h) {
                if (!isDark(src.px[y * w + x])) { y++; continue }
                var e = y; while (e < h && isDark(src.px[e * w + x])) e++
                if (e - y >= vRun) for (k in y until e) for (dx in -1..1) { val xx = x + dx; if (xx in 0 until w) src.px[k * w + xx] = -1 }
                y = e
            }
        }
        // rules across the column: only rows that are dark nearly all the way across
        for (ry in wipe) for (y in (ry - 4).coerceAtLeast(0)..(ry + 4).coerceAtMost(h - 1)) {
            var dark = 0
            for (x in 0 until w) if (isDark(src.px[y * w + x])) dark++
            if (dark > w * .5) for (x in 0 until w) src.px[y * w + x] = -1
        }
        val N = OcrPrep.normalise(src)
        val g = Raster(w, h, IntArray(w * h) { val q = c8(N.gray[it]); argb(q, q, q) })
        val W = (w * scale).roundToInt().coerceAtLeast(1); val H = (h * scale).roundToInt().coerceAtLeast(1)
        // white margin: the recogniser reads text touching the border badly
        val big = if (scale == 1.0) g else Raster2.resize(g, W, H)
        val m = 12
        val out = IntArray((W + 2 * m) * (H + 2 * m)) { -1 }
        for (y in 0 until H) System.arraycopy(big.px, y * W, out, (y + m) * (W + 2 * m) + m, W)
        return Raster(W + 2 * m, H + 2 * m, out)
    }

    /** Bits of the rules read as characters at the ends of a cell, and rule dashes on their own. */
    private val EDGE = Regex("^[\\s|)(\\[\\]!;:¡'\"‘’“”_~¬—–-]+|[\\s|)(\\[\\]!;:¡'\"‘’“”_~¬—–-]+$")
    private val DASHES = Regex("(^|\\s)[—–_~¬-]{2,}(?=\\s|$)")
    internal fun clean(t: String): String {
        var x = DASHES.replace(t, " ")
        x = EDGE.replace(x, "")
        // a closing bracket is kept when the cell has its opening one: (B1), (B3)
        if (t.trimEnd().endsWith(")") && x.contains("(") && !x.endsWith(")")) x += ")"
        return x.replace(Regex("\\s+"), " ").trim()
    }

    private fun esc(t: String) = clean(t).replace("|", "\\|")

    /** Skew of the page in degrees (rules and text lines), by the sharpest row profile of the ink. */
    fun skew(ink: Ink, maxDeg: Double = 4.0): Double {
        val w = ink.w; val h = ink.h
        val pts = ArrayList<Int>()
        val step = max(1, (w * h / 400_000.0).toInt())
        var i = 0
        while (i < w * h) { if (ink.dark[i]) pts.add(i); i += step }
        if (pts.size < 500) return 0.0
        var best = 0.0; var bs = -1.0
        var a = -maxDeg
        val hist = IntArray(h + 2 * w)
        while (a <= maxDeg + 1e-9) {
            val t = Math.tan(Math.toRadians(a))
            java.util.Arrays.fill(hist, 0)
            for (p in pts) { val x = p % w; val y = p / w; val r = (y - x * t).roundToInt() + w; if (r in hist.indices) hist[r]++ }
            var sc = 0.0; for (v in hist) sc += v.toDouble() * v
            if (sc > bs) { bs = sc; best = a }
            a += .1
        }
        return best
    }

    /**
     * Reads [img] (upright) as Markdown. null when no ruled table is found.
     * Each column is read as one block; its lines go to the row they sit in. Rows printed without rules
     * between them are split on the column that holds one entry per row.
     */
    fun read(img0: Raster, engine: OcrEngine, opt: OcrPipeline.Options = OcrPipeline.Options()): PageReading? {
        val t0 = System.currentTimeMillis()
        var ink = ink(img0)
        // straighten first: rules must lie along the rows
        val sk = skew(ink)
        val img = if (abs(sk) >= .15) Raster2.rotateSmall(img0, -sk) else img0
        if (img !== img0) ink = ink(img)
        val g = grid(ink) ?: return null
        if (g.cols < 2 || g.rows < 1) return null
        val s = 1 / ink.scale
        val W = img.width.toDouble(); val H = img.height.toDouble()
        val letter = runCatching { OcrPrep.segment(img).size }.getOrDefault(20.0).coerceIn(6.0, 80.0)
        val up = (32 / letter).coerceIn(1.0, 3.0)
        val ys = g.ys.map { it * s }
        // the rules inside the table, to be wiped from the column pictures (else read as dashes)
        val rulesY = g.ys.map { (it * s).roundToInt() }
        // one block per column: its lines with their place on the page
        class L(val cy: Double, val top: Double, val line: EngineLine)
        val cols = ArrayList<List<L>>()
        for (c in 0 until g.cols) {
            if (opt.cancelled()) return null
            opt.onLine(c, g.cols)
            // a little past the rules (they may lean): the rule pieces are wiped in the crop
            val x0 = ((g.xs[c] + 1) * s).roundToInt().coerceAtLeast(0); val x1 = ((g.xs[c + 1] + 1) * s).roundToInt().coerceAtMost(img.width)
            val y0 = (ys.first() + 3 * s).roundToInt(); val y1 = (ys.last() - 2 * s).roundToInt()
            if (x1 - x0 < 6 || y1 - y0 < 6) { cols.add(emptyList()); continue }
            val im = crop(img, x0, y0, x1, y1, up, rulesY.map { it - y0 }, (letter * 2.2).roundToInt())
            val res = engine.recognize(im, "6", opt.cancelled)
            fun bx(b: Box) = Box((b.x0 - 12) / up + x0, (b.y0 - 12) / up + y0, (b.x1 - 12) / up + x0, (b.y1 - 12) / up + y0)
            cols.add(res.mapNotNull { ln ->
                val ws = ln.words.filter { OcrPipeline.keepWord(it.text, it.conf) && it.conf >= opt.minConfidence * .5 }
                val b = ln.bbox ?: return@mapNotNull null
                if (ws.isEmpty()) null else {
                    val bb = bx(b)
                    L((bb.y0 + bb.y1) / 2, bb.y0, EngineLine(ws.joinToString(" ") { it.text }, ws.sumOf { it.conf } / ws.size, bb, ws.map { w -> EngineWord(w.text, w.conf, w.bbox?.let(::bx)) }))
                }
            }.sortedBy { it.cy })
        }
        // curved or sheared paper: a rule is not at the same height at every column, nor is the text along it.
        // Each column is shifted by how much the rules drawn across both it and the left column differ there.
        val anchorCol = (0 until max(1, g.cols / 2)).maxByOrNull { cols[it].size } ?: 0
        fun localY(p: Int, c: Int): Int? {
            val x0 = g.xs[c] + 3; val x1 = g.xs[c + 1] - 3
            if (x1 - x0 < 6) return null
            val reach = (letter * ink.scale * 3).roundToInt().coerceAtLeast(6)
            var best = -1; var bc = 0
            for (y in (p - reach).coerceAtLeast(0)..(p + reach).coerceAtMost(ink.h - 1)) {
                var n = 0
                for (x in x0 until x1) if (ink.dark[y * ink.w + x]) n++
                if (n > bc) { bc = n; best = y }
            }
            return if (bc >= (x1 - x0) * .6) best else null
        }
        for (c in cols.indices) {
            if (c == anchorCol || cols[c].isEmpty()) continue
            val d = g.ys.mapNotNull { p -> val a = localY(p, anchorCol); val b = localY(p, c); if (a != null && b != null) (b - a).toDouble() else null }.sorted()
            if (d.isEmpty()) continue
            val shift = d[d.size / 2] * s
            if (abs(shift) >= 2) cols[c] = cols[c].map { L(it.cy - shift, it.top - shift, it.line) }
        }
        // lines to rows
        val rowsOut = ArrayList<Pair<Double, List<Cell>>>()
        val tol = letter * .6
        for (r in 0 until g.rows) {
            val yTop = ys[r]; val yBot = ys[r + 1]
            val inRow = cols.map { ls -> ls.filter { it.cy >= yTop && it.cy < yBot } }
            // several entries in one ruled row: the column with the most separate lines that is not wrapped text
            val counts = inRow.map { it.size }.filter { it > 0 }
            val mode = counts.groupingBy { it }.eachCount().maxWithOrNull(compareBy({ it.value }, { -it.key }))?.key ?: 1
            val anchor = if (mode >= 2) inRow.firstOrNull { it.size == mode } else null
            val starts = anchor?.map { it.top } ?: listOf(yTop)
            val n = starts.size
            val sub = List(n) { List(g.cols) { c -> Cell(r, c) } }
            inRow.forEachIndexed { c, ls ->
                for (l in ls) {
                    var i = 0
                    while (i + 1 < n && starts[i + 1] - tol <= l.top) i++
                    val cell = sub[i][c]
                    cell.text = if (cell.text.isEmpty()) l.line.text else cell.text + " " + l.line.text
                    cell.words = cell.words + l.line.words.map { w -> OcrWord(ViText.nfc(w.text), w.conf, w.bbox?.let { b -> NBox(b.x0 / W, b.y0 / H, (b.x1 - b.x0) / W, (b.y1 - b.y0) / H) } ?: NBox(0.0, yTop / H, 1.0, (yBot - yTop) / H)) }
                }
            }
            sub.forEachIndexed { i, cells -> rowsOut.add((if (i == 0) yTop else starts[i]) to cells) }
        }
        val rows = rowsOut.filter { (_, cells) -> cells.any { it.text.isNotBlank() } }
        if (rows.isEmpty()) return null
        val correct = opt.correct && opt.vietnamese
        val out = ArrayList<Detection>()
        val tx0 = g.xs.first() * s / W; val tx1 = g.xs.last() * s / W
        rows.forEachIndexed { i, (y, cells) ->
            val texts = cells.map { c -> esc(if (correct && c.text.isNotBlank()) ViText.correctLine(c.text).text else c.text) }
            val words = cells.flatMap { it.words }
            val next = rows.getOrNull(i + 1)?.first ?: ys.last()
            val box = NBox(tx0, y / H, tx1 - tx0, max(1.0, next - y) / H)
            val conf = if (words.isEmpty()) 1.0 else words.sumOf { it.conf } / words.size
            out.add(Detection("| " + texts.joinToString(" | ") + " |", null, emptyList(), words, conf, box))
            if (i == 0) out.add(Detection("| " + cells.joinToString(" | ") { "---" } + " |", null, emptyList(), emptyList(), 1.0,
                NBox(tx0, (y + 1) / H, tx1 - tx0, 1 / H)))
        }
        // text outside the table: the page without the table, read as usual
        val ty0 = ys.first(); val ty1 = ys.last()
        val gx0 = (g.xs.first() * s).roundToInt(); val gx1 = (g.xs.last() * s).roundToInt()
        val rest = img.px.copyOf()
        for (y in (ty0.roundToInt() - 3).coerceAtLeast(0) until (ty1.roundToInt() + 4).coerceAtMost(img.height))
            for (x in (gx0 - 3).coerceAtLeast(0) until (gx1 + 4).coerceAtMost(img.width)) rest[y * img.width + x] = -1
        val other = OcrPipeline.recognizePage(Raster(img.width, img.height, rest), engine, OcrPipeline.Options(layout = "page",
            minConfidence = opt.minConfidence, minLineConf = .55, vietnamese = opt.vietnamese, correct = opt.correct, cancelled = opt.cancelled))
        // noise along the page edge (shadow, torn paper) read as letters: lines hugging the border
        val text = other.detections.filter { d ->
            val nearEdge = d.bbox.x < .02 || d.bbox.x + d.bbox.w > .98 || d.bbox.y < .01 || d.bbox.y + d.bbox.h > .99
            !(nearEdge && d.confidence < .75) && d.text.count { it.isLetterOrDigit() } >= 2
        }
        val above = text.filter { it.bbox.y + it.bbox.h / 2 < ty0 / H }
        val below = text.filter { it.bbox.y + it.bbox.h / 2 > ty1 / H }
        val all = above + (if (above.isNotEmpty()) listOf(blank(ty0 / H - .002)) else emptyList()) + out +
            (if (below.isNotEmpty()) listOf(blank(ty1 / H + .001)) else emptyList()) + below
        return PageReading(all, System.currentTimeMillis() - t0, rows.size, letter, "table")
    }

    /** An empty line: Markdown needs one between a paragraph and a table. */
    private fun blank(y: Double) = Detection("", null, emptyList(), emptyList(), 1.0, NBox(0.0, y, 1.0, .001))

    /* ---------------- whole page ---------------- */

    /** Box of a picture turned by [k] quarter turns clockwise, back on the unturned picture (0..1). */
    fun unturn(b: NBox, k: Int): NBox = when (((k % 4) + 4) % 4) {
        1 -> NBox(b.y, 1 - b.x - b.w, b.h, b.w)
        2 -> NBox(1 - b.x - b.w, 1 - b.y - b.h, b.w, b.h)
        3 -> NBox(1 - b.y - b.h, b.x, b.h, b.w)
        else -> b
    }

    /** How many quarter turns clockwise make the page upright: lines across, then the more readable way up. */
    fun upright(img: Raster, engine: OcrEngine, cancelled: () -> Boolean = { false }): Int {
        val ink = ink(img, 1200)
        val ax = axis(ink.dark, ink.w, ink.h)
        val cands = if (ax == 90) listOf(1, 3) else listOf(0, 2)
        // read a middle piece both ways; the right way up gives more, surer words
        val side = min(img.width, img.height)
        val cw = (side * .6).roundToInt(); val cx = (img.width - cw) / 2; val cy = (img.height - cw) / 2
        val piece = Raster(cw, cw, IntArray(cw * cw) { img.px[(cy + it / cw) * img.width + cx + it % cw] })
        val small = if (cw > 1400) Raster2.resize(piece, 1400, 1400) else piece
        var best = cands[0]; var bs = -1.0
        for (k in cands) {
            if (cancelled()) break
            val r = engine.recognize(Raster2.rotate90(small, k), "3", cancelled)
            val sc = r.flatMap { it.words }.filter { it.text.count { ch -> ch.isLetter() } >= 2 }.sumOf { it.conf * it.conf }
            if (sc > bs) { bs = sc; best = k }
        }
        return best
    }

    fun turnBack(r: PageReading, k: Int): PageReading = if (k == 0) r else PageReading(
        r.detections.map { d -> d.copy(bbox = unturn(d.bbox, k), words = d.words.map { it.copy(bbox = unturn(it.bbox, k)) }) }, r.ms, r.lines, r.size, r.layout)

    @Suppress("unused") private fun near(a: Double, b: Double, t: Double) = abs(a - b) <= t
}
