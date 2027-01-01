package vn.t17.scan.ocr

import vn.t17.scan.core.Raster
import vn.t17.scan.core.argb
import vn.t17.scan.core.clamp
import vn.t17.scan.core.luma
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.tan

/** A grey page divided by its paper background. */
class NormPage(val w: Int, val h: Int, val gray: FloatArray)

/** A connected part of the ink (8-connected). Coordinates may be shifted (de-tilted) or transposed copies. */
class Part(
    val id: Int, val area: Int,
    var x0: Int, var y0: Int, var x1: Int, var y1: Int,
    var cx: Double, var cy: Double, var my: Double,
    val orig: Part? = null, val core: Boolean = false,
) {
    val w get() = x1 - x0 + 1
    val h get() = y1 - y0 + 1
    fun copyShift(d: Int) = Part(id, area, x0, y0 - d, x1, y1 - d, cx, cy - d, my - d, orig = this)
    fun origin(): Part = orig ?: this
}

/** A text line found on the page (pixel box in the normalised page). rot = 90 for a vertical label. */
class SegLine(val x0: Int, val y0: Int, val x1: Int, val y1: Int, val ids: Set<Int>, val parts: Int, val rot: Int, val col: Int, val tilt: Double)

class Segmentation(
    val w: Int, val h: Int, val gray: FloatArray, val labels: IntArray, val size: Double, val bigHand: Boolean,
    val threshold: Int, val columns: List<IntArray>, val lines: List<SegLine>, val graphics: Int, val graphicIds: Set<Int>,
)

/** A grey line or page image ready for a recogniser, with its place on the normalised page. */
class LineImage(val image: Raster, val scale: Double, val x0: Int, val y0: Int, val leveled: Double = 0.0)

/**
 * OCR page preparation. Port of vision/ocr-prep.js 1.0.0 (T17 Sketch Studio):
 *  1. normalise(): grey + divide by the paper background;
 *  2. binarise + connected components, estimate the writing size (median letter height);
 *  3. segment(): text lines from the components themselves, so drawings, arrows, boxes and ruled lines are
 *     left out, a sloping handwritten line is followed, diacritics and dots are attached to their line;
 *  4. lineImage(): one clean grey image per line, only that line's ink, letters scaled to ~ target px.
 */
object OcrPrep {
    const val VERSION = "1.0.0-android"

    private class LineAcc(var x0: Int, var y0: Int, var x1: Int, var y1: Int) {
        val ids = HashSet<Int>()
        val cs = ArrayList<Part>()
        var n = 0
        var rot = 0
        var col = 0
        var tilt = 0.0
        // chain method state
        val ys = ArrayList<Double>()
        var cy = 0.0
        var hh = 0.0
        fun add(c: Part) {
            ids.add(c.id); cs.add(c); n++
            x0 = min(x0, c.x0); x1 = max(x1, c.x1); y0 = min(y0, c.y0); y1 = max(y1, c.y1)
        }
    }

    fun grayOf(im: Raster) = FloatArray(im.size) { luma(im.px[it]) }

    private fun blur(f: FloatArray, w: Int, h: Int, r: Int): FloatArray {
        if (r < 1) return f
        val t = FloatArray(w * h)
        val o = FloatArray(w * h)
        val n = (2 * r + 1).toFloat()
        for (y in 0 until h) {
            val row = y * w
            var s = 0f
            for (x in -r..r) s += f[row + clamp(x, 0, w - 1)]
            for (x in 0 until w) { t[row + x] = s / n; s += f[row + clamp(x + r + 1, 0, w - 1)] - f[row + clamp(x - r, 0, w - 1)] }
        }
        val acc = FloatArray(w)
        for (x in 0 until w) { var s = 0f; for (y in -r..r) s += t[clamp(y, 0, h - 1) * w + x]; acc[x] = s }
        for (y in 0 until h) {
            val a = clamp(y + r + 1, 0, h - 1) * w; val b = clamp(y - r, 0, h - 1) * w
            for (x in 0 until w) { o[y * w + x] = acc[x] / n; acc[x] += t[a + x] - t[b + x] }
        }
        return o
    }

    /** Paper brightness map: per block the bright end (90th percentile), smoothed and interpolated. */
    private fun background(g: FloatArray, w: Int, h: Int): FloatArray {
        val B = max(8, (max(w, h) / 72.0).roundToInt())
        val bw = ceil(w.toDouble() / B).toInt(); val bh = ceil(h.toDouble() / B).toInt()
        val m = FloatArray(bw * bh)
        val hist = IntArray(64)
        for (by in 0 until bh) for (bx in 0 until bw) {
            hist.fill(0)
            var n = 0
            val x0 = bx * B; val y0 = by * B; val x1 = min(w, x0 + B); val y1 = min(h, y0 + B)
            for (y in y0 until y1) for (x in x0 until x1) { hist[g[y * w + x].toInt() shr 2]++; n++ }
            var k = 63; var c = 0
            val want = n * .1
            while (k > 0 && c + hist[k] < want) { c += hist[k]; k-- }
            m[by * bw + bx] = (k * 4 + 2).toFloat()
        }
        var sm = blur(m, bw, bh, 2)
        for (i in m.indices) if (m[i] < sm[i] * .8f) m[i] = sm[i]
        sm = blur(m, bw, bh, 1)
        val o = FloatArray(w * h)
        for (y in 0 until h) {
            val fy = clamp((y + .5) / B - .5, 0.0, (bh - 1).toDouble())
            val y0 = floor(fy).toInt(); val y1 = min(bh - 1, y0 + 1); val ty = (fy - y0).toFloat()
            for (x in 0 until w) {
                val fx = clamp((x + .5) / B - .5, 0.0, (bw - 1).toDouble())
                val x0 = floor(fx).toInt(); val x1 = min(bw - 1, x0 + 1); val tx = (fx - x0).toFloat()
                o[y * w + x] = (sm[y0 * bw + x0] * (1 - tx) + sm[y0 * bw + x1] * tx) * (1 - ty) + (sm[y1 * bw + x0] * (1 - tx) + sm[y1 * bw + x1] * tx) * ty
            }
        }
        return o
    }

    fun normalise(im: Raster): NormPage {
        val w = im.width; val h = im.height
        val g = grayOf(im)
        val bg = background(g, w, h)
        return NormPage(w, h, FloatArray(w * h) { clamp(255 * g[it] / max(40f, bg[it]), 0f, 255f) })
    }

    fun otsu(f: FloatArray): Int {
        val hist = DoubleArray(256)
        for (v in f) hist[v.toInt()]++
        var sum = 0.0
        val n = f.size
        for (i in 0 until 256) sum += i * hist[i]
        var sB = 0.0; var wB = 0.0; var best = 0.0; var t = 128
        for (i in 0 until 256) {
            wB += hist[i]
            if (wB == 0.0) continue
            val wF = n - wB
            if (wF == 0.0) break
            sB += i * hist[i]
            val mB = sB / wB; val mF = (sum - sB) / wF
            val v = wB * wF * (mB - mF) * (mB - mF)
            if (v > best) { best = v; t = i }
        }
        return t
    }

    private fun components8(mask: ByteArray, w: Int, h: Int): Pair<IntArray, List<Part>> {
        val lab = IntArray(w * h)
        val comps = ArrayList<Part>()
        val stack = IntArray(w * h)
        var id = 0
        for (p in 0 until w * h) {
            if (mask[p].toInt() == 0 || lab[p] != 0) continue
            id++
            var sp = 0
            stack[sp++] = p
            lab[p] = id
            var area = 0; var x0 = w; var y0 = h; var x1 = 0; var y1 = 0; var sy = 0.0
            while (sp > 0) {
                val q = stack[--sp]
                val x = q % w; val y = q / w
                area++; sy += y
                if (x < x0) x0 = x
                if (x > x1) x1 = x
                if (y < y0) y0 = y
                if (y > y1) y1 = y
                for (dy in -1..1) {
                    val yy = y + dy
                    if (yy < 0 || yy >= h) continue
                    for (dx in -1..1) {
                        val xx = x + dx
                        if (xx < 0 || xx >= w) continue
                        val r = yy * w + xx
                        if (mask[r].toInt() != 0 && lab[r] == 0) { lab[r] = id; stack[sp++] = r }
                    }
                }
            }
            comps.add(Part(id, area, x0, y0, x1, y1, (x0 + x1) / 2.0, (y0 + y1) / 2.0, sy / area))
        }
        return lab to comps
    }

    private fun median(a: List<Double>): Double = if (a.isEmpty()) 0.0 else a.sorted()[a.size shr 1]

    class Options(
        val columns: Boolean = true, val tilt: Boolean = true, val vertical: Boolean = true, val inkSize: Boolean = true,
        val maxGap: Double = 9.0, val chain: Boolean = false,
    )

    private class BandOpt(val maxGap: Double, val wallAt: ((Double, Double, Double, Double) -> Boolean)?)

    /** Finds the text lines of a page. */
    fun segment(im: Raster, opt: Options = Options()): Segmentation = segment(normalise(im), opt)

    fun segment(N: NormPage, opt: Options = Options()): Segmentation {
        val w = N.w; val h = N.h; val g = N.gray
        val t = clamp(otsu(g), 90, 215)
        val mask = ByteArray(w * h) { if (g[it] < t) 1 else 0 }
        val (labels, comps) = components8(mask, w, h)
        val minH = max(3, (min(w, h) * .004).roundToInt())
        val cand = comps.filter { it.h >= minH && it.area >= minH * 2 && it.h < h * .25 && it.w < w * .6 }
        var size = median(cand.filter { it.w < it.h * 6 }.map { it.h.toDouble() }).takeIf { it > 0 }
            ?: median(cand.map { it.h.toDouble() }).takeIf { it > 0 } ?: 16.0
        // big handwriting breaks into many small pieces (loops, dots, accents) that pull the median down:
        // the ink-weighted median follows the letters that carry the writing
        var bigHand = false
        if (opt.inkSize) {
            val ps = cand.filter { it.w < it.h * 6 }.sortedBy { it.h }
            val tot = ps.sumOf { it.area }
            var acc = 0
            var wm = size
            for (c in ps) { acc += c.area; if (acc >= tot / 2.0) { wm = c.h.toDouble(); break } }
            val tall = cand.filter { it.h > size * 3.4 && it.h < size * 8 && it.w < size * 4 && it.w > size * .5 }
            val ink = tall.sumOf { it.area }
            if (wm > size * 1.4 && tall.size >= 2 && ink >= tot * .15) { size = min(wm, size * 2.2); bigHand = true }
        }
        size = max(size, minH * 1.5)
        val graphics = ArrayList<Part>(); val core = ArrayList<Part>(); val marks = ArrayList<Part>()
        for (c in comps) {
            val fill = c.area.toDouble() / (c.w * c.h)
            if (c.area < 3 && c.h < 3) continue // specks
            if (c.h > size * 3.4 || c.w > size * 26 || (c.w > size * 7 && c.h < size * .25) || (c.w > size * 7 && fill < .12 && c.h < size * .6) ||
                (c.w > size * 7 && c.h > size * 2.2 && fill < .08) || (c.h > size * 2.6 && c.w < size * .35)) { graphics.add(c); continue }
            if (c.h >= size * .62 || c.w >= size * 1.1) core.add(c) else marks.add(c)
        }
        val gid = graphics.map { it.id }.toHashSet()
        fun finish(L: List<LineAcc>, cols: List<IntArray>) = finishSeg(L, w, h, g, labels, size, t, graphics, cols, bigHand)
        if (!opt.chain) {
            // is there a stroke of the drawing crossing rows y0..y1 somewhere between columns x0 and x1?
            val wallAt = { xa: Double, xb: Double, ya: Double, yb: Double ->
                val y0 = max(0, ya.roundToInt()); val y1 = min(h - 1, yb.roundToInt())
                var found = false
                if (y1 - y0 >= 2) {
                    for (x in max(0, xa.roundToInt())..min(w - 1, xb.roundToInt())) {
                        var n = 0
                        for (y in y0..y1) { val id = labels[y * w + x]; if (id != 0 && gid.contains(id)) n++ }
                        if (n >= (y1 - y0 + 1) * .7) { found = true; break }
                    }
                }
                found
            }
            // columns first (XY-cut on blank vertical strips), then row bands inside each column
            val cols = if (!opt.columns) listOf(intArrayOf(0, w)) else columns(core, size, w)
            val L = ArrayList<LineAcc>()
            cols.forEachIndexed { k, ab ->
                val a = ab[0]; val b = ab[1]
                var cc: List<Part> = core.filter { it.cx >= a && it.cx < b }
                var mc: List<Part> = marks.filter { it.cx >= a && it.cx < b }
                // rows tilted inside this column: band on de-tilted positions (shift by whole pixels)
                val tn = if (!opt.tilt) 0.0 else tiltOf(cc, size)
                val x0 = (a + b) / 2.0
                val off = ceil(abs(tn) * max(x0 - a, b - x0)).toInt() + 1
                fun shOf(c: Part): Int = (tn * (c.cx - x0)).roundToInt() - off
                if (tn != 0.0) { cc = cc.map { it.copyShift(shOf(it)) }; mc = mc.map { it.copyShift(shOf(it)) } }
                val wall: (Double, Double, Double, Double) -> Boolean = if (tn != 0.0) { xa, xb, ya, yb ->
                    val d = (tn * ((xa + xb) / 2 - x0)).roundToInt() - off
                    wallAt(xa, xb, ya + d, yb + d)
                } else wallAt
                val Lc = bands(cc, mc, size, w, if (tn != 0.0) h + 2 * off else h, BandOpt(opt.maxGap, wall))
                if (Lc != null) for (l in Lc) {
                    if (tn != 0.0) {
                        val orig = l.cs.map { it.origin() }
                        l.cs.clear(); l.cs.addAll(orig)
                        l.x0 = orig.minOf { it.x0 }; l.x1 = orig.maxOf { it.x1 }; l.y0 = orig.minOf { it.y0 }; l.y1 = orig.maxOf { it.y1 }
                        l.tilt = tn
                    }
                    l.col = k
                    L.add(l)
                }
            }
            if (L.isNotEmpty()) {
                val L2 = if (opt.vertical) vertical(L, core, marks, size, w, h, opt, cols) else L
                return finish(L2, cols)
            }
        }
        // left-to-right chaining: a component joins the line whose current centre height (near it) matches best
        val coreS = core.sortedBy { it.x0 }
        val lines = ArrayList<LineAcc?>()
        for (c in coreS) {
            var best: LineAcc? = null
            var bd = Double.POSITIVE_INFINITY
            for (L in lines) {
                L ?: continue
                val gap = (c.x0 - L.x1).toDouble()
                if (gap > size * opt.maxGap) continue
                if (gap < -size * 3 && (c.cy < L.y0 || c.cy > L.y1)) continue
                val yc = if (L.ys.isNotEmpty()) L.ys.average() else L.cy
                val dy = abs(c.cy - yc)
                val tol = max(size * .62, min(c.h.toDouble(), L.hh) * .55)
                val ov = (min(c.y1, L.y1) - max(c.y0, L.y0)).toDouble()
                if (dy > tol && ov < min(c.h.toDouble(), L.hh) * .4) continue
                val d = dy + max(0.0, gap) * .05
                if (d < bd) { bd = d; best = L }
            }
            if (best == null) { best = LineAcc(c.x0, c.y0, c.x1, c.y1).also { it.cy = c.cy; it.hh = c.h.toDouble() }; lines.add(best) }
            best.add(c)
            best.ys.add(c.cy)
            if (best.ys.size > 4) best.ys.removeAt(0)
            best.hh = (best.hh * (best.n - 1) + c.h) / best.n
        }
        // merge fragments of the same line (a line broken by a wide gap or by a big letter)
        lines.sortBy { it!!.x0 }
        for (i in lines.indices) for (j in i + 1 until lines.size) {
            val A = lines[i] ?: continue
            val B = lines[j] ?: continue
            val ov = (min(A.y1, B.y1) - max(A.y0, B.y0)).toDouble()
            val mh = min(A.y1 - A.y0, B.y1 - B.y0).toDouble()
            val yA = (A.y0 + A.y1) / 2.0; val yB = (B.y0 + B.y1) / 2.0
            if (ov > mh * .6 && abs(yA - yB) < size * .7 && (B.x0 - A.x1) < size * 14) {
                A.ids.addAll(B.ids); A.cs.addAll(B.cs)
                A.x0 = min(A.x0, B.x0); A.x1 = max(A.x1, B.x1); A.y0 = min(A.y0, B.y0); A.y1 = max(A.y1, B.y1); A.n += B.n
                lines[j] = null
            }
        }
        var L: List<LineAcc> = lines.filterNotNull()
        // weak "lines" made only of accents / stray strokes are dissolved into the nearest real line
        fun inkOf(l: LineAcc) = l.cs.sumOf { it.area }.toDouble()
        val medInk = median(L.map { inkOf(it) })
        fun weak(l: LineAcc) = l.cs.size <= 8 && (l.cs.maxOf { it.h } < size * 1.05 || inkOf(l) < medInk * .18)
        if (L.size > 1) {
            val strong = L.filter { !weak(it) }
            if (strong.isNotEmpty()) {
                for (l in L) {
                    if (!weak(l)) continue
                    for (c in l.cs) {
                        var best: LineAcc? = null
                        var bd = Double.POSITIVE_INFINITY
                        for (S in strong) {
                            if (c.cx < S.x0 - size * 2 || c.cx > S.x1 + size * 2) continue
                            val d = if (c.cy < S.y0) (S.y0 - c.cy) * .7 else if (c.cy > S.y1) (c.cy - S.y1) else 0.0
                            if (d < bd) { bd = d; best = S }
                        }
                        if (best != null && bd < size * 2.2) {
                            best.ids.add(c.id); best.cs.add(c)
                            best.x0 = min(best.x0, c.x0); best.x1 = max(best.x1, c.x1); best.y0 = min(best.y0, c.y0); best.y1 = max(best.y1, c.y1)
                        }
                    }
                }
                L = strong
            }
        }
        // marks: diacritics above (up to ~0.9 letter height), dots / commas below
        for (m in marks) {
            var best: LineAcc? = null
            var bd = Double.POSITIVE_INFINITY
            for (ln in L) {
                if (m.cx < ln.x0 - size * .6 || m.cx > ln.x1 + size * .6) continue
                val d = if (m.cy < ln.y0) (ln.y0 - m.cy) * .8 else if (m.cy > ln.y1) (m.cy - ln.y1) * 1.6 else 0.0
                if (d > size * 1.2) continue
                if (d < bd) { bd = d; best = ln }
            }
            if (best != null) {
                best.ids.add(m.id)
                best.y0 = min(best.y0, m.y0); best.y1 = max(best.y1, m.y1); best.x0 = min(best.x0, m.x0); best.x1 = max(best.x1, m.x1)
            }
        }
        L = L.filter { it.n > 1 || (it.x1 - it.x0) > size * .8 && (it.y1 - it.y0) > size * .6 }
        return finish(L, listOf(intArrayOf(0, w)))
    }

    /** Dominant row tilt (tan of the angle) within ±3°; 0 when level (within ~0.6°) or too little writing. */
    private fun tiltOf(cs0: List<Part>, size: Double): Double {
        val cs = cs0.filter { it.h >= size * .6 && it.h <= size * 1.7 && it.w <= size * 2.5 }
        if (cs.size < 16) return 0.0
        val x0 = cs.sumOf { it.cx } / cs.size
        val bin = max(2.0, size * .35)
        fun sharp(t: Double): Double {
            val H = HashMap<Int, Double>()
            for (c in cs) { val k = ((c.my - t * (c.cx - x0)) / bin).roundToInt(); H[k] = (H[k] ?: 0.0) + c.area }
            return H.values.sumOf { it * it }
        }
        var best = 0.0
        var bs = sharp(0.0)
        var d = -3.0
        while (d <= 3.0) {
            if (d != 0.0) {
                val t = tan(d * Math.PI / 180)
                val v = sharp(t)
                if (v > bs) { bs = v; best = t }
            }
            d += .25
        }
        if (bs < sharp(0.0) * 1.15) return 0.0
        return if (abs(best) < tan(.6 * Math.PI / 180)) 0.0 else best
    }

    /** Column boundaries: blank vertical strips at least ~1.2 letters wide with real writing on both sides. */
    private fun columns(core: List<Part>, size: Double, w: Int): List<IntArray> {
        val occ = FloatArray(w)
        for (c in core) for (x in c.x0..c.x1) occ[x] += c.h.toFloat()
        val sm = FloatArray(w)
        val r = max(1, (size * .2).roundToInt())
        for (x in 0 until w) {
            var a = 0f; var n = 0
            for (k in max(0, x - r)..min(w - 1, x + r)) { a += occ[k]; n++ }
            sm[x] = a / n
        }
        val top = sm.maxOrNull() ?: 0f
        val lim = top * .03f
        val runs = ArrayList<IntArray>()
        var s0 = -1
        for (x in 0..w) {
            val z = x < w && sm[x] <= lim
            if (z && s0 < 0) s0 = x
            if (!z && s0 >= 0) { runs.add(intArrayOf(s0, x)); s0 = -1 }
        }
        val total = core.sumOf { it.area }.toDouble()
        val cuts = ArrayList<Int>()
        for (run in runs) {
            val a = run[0]; val b = run[1]
            if (a == 0 || b == w || b - a < size * 1.2) continue
            val m = (a + b) / 2.0
            val left = core.filter { it.cx < m }; val right = core.filter { it.cx >= m }
            val la = left.sumOf { it.area }; val ra = right.sumOf { it.area }
            if (left.size >= 4 && right.size >= 4 && la > total * .08 && ra > total * .08) cuts.add(m.roundToInt())
        }
        val xs = listOf(0) + cuts + listOf(w)
        return (1 until xs.size).map { intArrayOf(xs[it - 1], xs[it]) }
    }

    /**
     * Labels written along a vertical edge (letters rotated 90°): parts of weak lines and parts no line took
     * are banded again in transposed coordinates; a vertical run of >= 3 letters becomes a line with rot 90.
     */
    private fun vertical(L: List<LineAcc>, core: List<Part>, marks: List<Part>, size: Double, w: Int, h: Int, opt: Options, cols: List<IntArray>): List<LineAcc> {
        fun solid(l: LineAcc) = l.n >= 3 && (l.x1 - l.x0) >= size * 2.2
        fun isCore(c: Part) = c.h >= size * .62 || c.w >= size * 1.1
        val used = HashSet<Int>()
        val weak = L.filter { !solid(it) }
        for (l in L) for (c in l.cs) used.add(c.id)
        val pool = core.filter { !used.contains(it.id) } + marks.filter { !used.contains(it.id) } + weak.flatMap { it.cs }
        if (pool.size < 3) return L
        val tc = pool.map { c ->
            // letter height of a rotated label = its width on the page
            Part(c.id, c.area, c.y0, c.x0, c.y1, c.x1, c.cy, c.cx, c.cx, orig = c, core = c.w >= size * .62 || c.h >= size * 1.1)
        }
        val V = bands(tc.filter { it.core }, tc.filter { !it.core }, size, h, w, BandOpt(opt.maxGap, null)) ?: return L
        val acc = V.filter { l -> l.cs.count { it.core } >= 3 && (l.x1 - l.x0) >= size * 2.5 && (l.y1 - l.y0) <= size * 2.4 }
        if (acc.isEmpty()) return L
        val taken = HashSet<Int>()
        for (l in acc) for (c in l.cs) taken.add(c.id)
        val out = ArrayList<LineAcc>()
        for (l in L) {
            if (solid(l) || l.cs.none { taken.contains(it.id) }) { out.add(l); continue }
            val cs = l.cs.filter { !taken.contains(it.id) }
            if (cs.none { isCore(it) }) continue
            val nl = LineAcc(cs.minOf { it.x0 }, cs.minOf { it.y0 }, cs.maxOf { it.x1 }, cs.maxOf { it.y1 })
            nl.ids.addAll(cs.map { it.id }); nl.cs.addAll(cs); nl.n = cs.size; nl.col = l.col; nl.tilt = l.tilt
            out.add(nl)
        }
        for (l in acc) {
            val cx = (l.y0 + l.y1) / 2.0
            val nl = LineAcc(l.y0, l.x0, l.y1, l.x1)
            nl.ids.addAll(l.cs.map { it.id }); nl.cs.addAll(l.cs.map { it.origin() }); nl.n = l.n; nl.rot = 90
            nl.col = max(0, cols.indexOfFirst { cx >= it[0] && cx < it[1] })
            out.add(nl)
        }
        return out
    }

    fun rotate90(im: Raster, dir: Int): Raster {
        val W = im.width; val H = im.height
        val o = IntArray(W * H)
        for (y in 0 until H) for (x in 0 until W) {
            val nx = if (dir > 0) H - 1 - y else y
            val ny = if (dir > 0) x else W - 1 - x
            o[ny * H + nx] = im.px[y * W + x]
        }
        return Raster(H, W, o)
    }

    private fun finishSeg(L: List<LineAcc>, w: Int, h: Int, g: FloatArray, labels: IntArray, size: Double, t: Int, graphics: List<Part>, cols: List<IntArray>, bigHand: Boolean): Segmentation {
        val sorted = mergeSort(L) { a, b ->
            if (a.col != b.col) a.col - b.col
            else {
                val ov = min(a.y1, b.y1) - max(a.y0, b.y0)
                if (ov > min(a.y1 - a.y0, b.y1 - b.y0) * .5) a.x0 - b.x0 else (a.y0 + a.y1) - (b.y0 + b.y1)
            }
        }
        return Segmentation(w, h, g, labels, size, bigHand, t, cols,
            sorted.map { SegLine(it.x0, it.y0, it.x1, it.y1, it.ids.toSet(), it.n, it.rot, it.col, it.tilt) },
            graphics.size, graphics.map { it.id }.toHashSet())
    }

    /** Stable merge sort that, like JavaScript's Array.sort, accepts a comparator that is not a strict order. */
    fun <T> mergeSort(list: List<T>, cmp: (T, T) -> Int): List<T> {
        if (list.size < 2) return list.toList()
        val mid = list.size / 2
        val a = mergeSort(list.subList(0, mid), cmp)
        val b = mergeSort(list.subList(mid, list.size), cmp)
        val out = ArrayList<T>(list.size)
        var i = 0; var j = 0
        while (i < a.size && j < b.size) if (cmp(b[j], a[i]) < 0) out.add(b[j++]) else out.add(a[i++])
        while (i < a.size) out.add(a[i++])
        while (j < b.size) out.add(b[j++])
        return out
    }

    /**
     * Line bands from the row profile of the writing (graphics removed): every part goes to the band holding
     * its mean row, then a band is cut where its parts are far apart horizontally or a drawing stroke is between.
     */
    private fun bands(core: List<Part>, marks: List<Part>, size: Double, w: Int, h: Int, opt: BandOpt): List<LineAcc>? {
        if (core.isEmpty()) return null
        val all = core + marks
        val P = FloatArray(h)
        for (c in all) {
            val a = c.area.toFloat() / c.h
            for (y in c.y0..c.y1) if (y in 0 until h) P[y] += a
        }
        val r = max(1, (size * .22).roundToInt())
        val S = FloatArray(h)
        var acc = 0f
        for (y in 0 until h) {
            acc += P[y]
            if (y - 2 * r - 1 >= 0) acc -= P[y - 2 * r - 1]
            S[max(0, y - r)] = acc / (2 * r + 1)
        }
        // peaks: local maxima at least ~0.7 letter apart
        val peaks = ArrayList<Int>()
        val win = max(2, (size * .35).roundToInt())
        for (y in 0 until h) {
            if (S[y] <= 0) continue
            var m = true
            for (k in max(0, y - win)..min(h - 1, y + win)) if (S[k] > S[y] || (S[k] == S[y] && k < y)) { m = false; break }
            if (m) peaks.add(y)
        }
        if (peaks.isEmpty()) return null
        val top = peaks.maxOf { S[it] }
        val pk = peaks.filter { S[it] > top * .12 }
        if (pk.isEmpty()) return null
        // merge peaks whose valley is not deep (same line: x-height and accent rows)
        val keep = arrayListOf(pk[0])
        for (i in 1 until pk.size) {
            val a = keep[keep.size - 1]; val b = pk[i]
            var v = Float.POSITIVE_INFINITY
            for (y in a..b) v = min(v, S[y])
            if ((v > min(S[a], S[b]) * .45f && b - a < size * 1.15) || b - a < size * .75) { if (S[b] > S[a]) keep[keep.size - 1] = b }
            else keep.add(b)
        }
        val cuts = arrayListOf(0)
        for (i in 1 until keep.size) {
            var v = Float.POSITIVE_INFINITY
            var vy = keep[i - 1]
            for (y in keep[i - 1]..keep[i]) if (S[y] < v) { v = S[y]; vy = y }
            cuts.add(vy)
        }
        cuts.add(h)
        class B(var lo: Double, var hi: Double, var peak: Double) { val cs = ArrayList<Part>(); var last = 0.0 }
        val Bs = ArrayList<B>()
        keep.forEachIndexed { i, p -> Bs.add(B(cuts[i].toDouble(), cuts[i + 1].toDouble(), p.toDouble())) }
        fun bandOf(y: Double): B { for (b in Bs) if (y >= b.lo && y < b.hi) return b; return Bs[Bs.size - 1] }
        for (c in core) bandOf(c.my).cs.add(c)
        // parts far from their band's peak get bands of their own
        val extra = ArrayList<B>()
        for (b in Bs) {
            val far = b.cs.filter { abs(it.my - b.peak) > size * 1.5 }
            if (far.isEmpty()) continue
            b.cs.removeAll(far.toSet())
            var cur: B? = null
            for (c in far.sortedBy { it.my }) {
                if (cur == null || c.my - cur.last > size * .9) { cur = B(c.my, c.my, c.my).also { it.last = c.my }; extra.add(cur) }
                cur.cs.add(c)
                cur.last = c.my
                cur.peak = (cur.peak * (cur.cs.size - 1) + c.my) / cur.cs.size
            }
        }
        if (extra.isNotEmpty()) { Bs.addAll(extra); Bs.sortBy { it.peak } }
        // marks: small parts in the valley belong to the line below when close to it (accents), else nearest
        for (m in marks) {
            var b: B? = null
            var bd = Double.POSITIVE_INFINITY
            for (q in Bs) {
                if (q.cs.isEmpty()) continue
                val d = if (m.my < q.peak) (q.peak - m.my) * .77 else (m.my - q.peak)
                if (q.cs.none { it.x1 >= m.x0 - size * 1.5 && it.x0 <= m.x1 + size * 1.5 }) continue
                if (d < bd) { bd = d; b = q }
            }
            if (b != null && bd < size * 1.8) b.cs.add(m)
        }
        val L = ArrayList<LineAcc>()
        for (b in Bs) {
            if (b.cs.isEmpty()) continue
            val cs = b.cs.sortedBy { it.x0 }
            var cur: LineAcc? = null
            fun wall(a: LineAcc, c: Part): Boolean {
                val wa = opt.wallAt ?: return false
                val mid = (max(a.y0, c.y0) + min(a.y1, c.y1)) / 2.0
                return wa((a.x1 + 1).toDouble(), (c.x0 - 1).toDouble(), mid - size * .35, mid + size * .35)
            }
            for (c in cs) {
                val cu = cur
                if (cu != null && (c.x0 - cu.x1 > size * opt.maxGap || (c.x0 - cu.x1 > size * .3 && wall(cu, c)))) { L.add(cu); cur = null }
                val nc = cur ?: LineAcc(c.x0, c.y0, c.x1, c.y1).also { cur = it }
                nc.add(c)
            }
            cur?.let { L.add(it) }
        }
        return L.filter { l -> l.cs.any { it.h >= size * .62 || it.w >= size * 1.1 } && ((l.x1 - l.x0) > size * .8 || l.n > 1) }
    }

    class LineOpt(val target: Int = 34, val mask: Boolean = true, val clipTails: Boolean = true, val level: Boolean = true)

    /** Clean grey crop of one line (only its own ink), scaled so the median letter is `target` px tall. */
    fun lineImage(seg: Segmentation, line: SegLine, opt: LineOpt = LineOpt()): LineImage {
        val s = clamp(opt.target / seg.size, .5, 4.0)
        val pad = (seg.size * .6).roundToInt()
        val X0 = max(0, line.x0 - pad); val Y0 = max(0, line.y0 - pad)
        val X1 = min(seg.w - 1, line.x1 + pad); val Y1 = min(seg.h - 1, line.y1 + pad)
        val cw = X1 - X0 + 1; val ch = Y1 - Y0 + 1
        val keep = ByteArray(cw * ch)
        for (y in Y0..Y1) for (x in X0..X1) { val id = seg.labels[y * seg.w + x]; if (id != 0 && line.ids.contains(id)) keep[(y - Y0) * cw + (x - X0)] = 1 }
        // grow the kept ink by 1 px so anti-aliased edges stay
        val grow = ByteArray(cw * ch)
        for (y in 0 until ch) for (x in 0 until cw) {
            if (keep[y * cw + x].toInt() == 0) continue
            for (dy in -1..1) for (dx in -1..1) { val yy = y + dy; val xx = x + dx; if (yy in 0 until ch && xx in 0 until cw) grow[yy * cw + xx] = 1 }
        }
        // tall lines of big handwriting (long loops and tails): keep the rows holding the bulk of the ink
        var cy0 = 0; var cy1 = ch - 1
        if (opt.clipTails && seg.bigHand && line.y1 - line.y0 > seg.size * 2.4) {
            val P = IntArray(ch)
            var tot = 0
            for (y in 0 until ch) { var n = 0; for (x in 0 until cw) n += keep[y * cw + x]; P[y] = n; tot += n }
            if (tot > 0) {
                var a = 0; var acc = 0
                while (a < ch - 1 && acc + P[a] < tot * .1) acc += P[a++]
                var b = ch - 1; acc = 0
                while (b > 0 && acc + P[b] < tot * .1) acc += P[b--]
                val coreH = max(1, b - a)
                val mg = coreH * .35
                if (ch > coreH + 2 * mg + 2) { cy0 = max(0, (a - mg).roundToInt()); cy1 = min(ch - 1, (b + mg).roundToInt()) }
            }
        }
        val W = max(8, (cw * s).roundToInt()); val H = max(8, ((cy1 - cy0 + 1) * s).roundToInt())
        val out = IntArray(W * H)
        fun v(px: Int, py: Int): Float = if (!opt.mask || grow[py * cw + px].toInt() != 0) seg.gray[(py + Y0) * seg.w + px + X0] else 255f
        for (y in 0 until H) {
            val fy = clamp((y + .5) / s - .5 + cy0, cy0.toDouble(), cy1.toDouble())
            val y0 = floor(fy).toInt(); val y1 = min(cy1, y0 + 1); val ty = (fy - y0).toFloat()
            for (x in 0 until W) {
                val fx = clamp((x + .5) / s - .5, 0.0, (cw - 1).toDouble())
                val x0 = floor(fx).toInt(); val x1 = min(cw - 1, x0 + 1); val tx = (fx - x0).toFloat()
                val vv = (v(x0, y0) * (1 - tx) + v(x1, y0) * tx) * (1 - ty) + (v(x0, y1) * (1 - tx) + v(x1, y1) * tx) * ty
                val q = vn.t17.scan.core.c8(vv)
                out[y * W + x] = argb(q, q, q)
            }
        }
        val li = LineImage(Raster(W, H, out), s, X0, Y0 + cy0)
        return if (line.tilt != 0.0 && opt.level) level(li, line.tilt, (opt.target * .5).roundToInt()) else li
    }

    /** Levels a tilted line by a vertical shear, then trims blank rows keeping `pad` px above and below the ink. */
    private fun level(li: LineImage, t: Double, pad: Int): LineImage {
        val W = li.image.width; val H = li.image.height
        val d = li.image.px
        val o = IntArray(W * H)
        var top = H; var bot = -1
        for (x in 0 until W) {
            val sh = t * (x - W / 2.0)
            for (y in 0 until H) {
                val sy = y + sh
                val y0 = floor(sy).toInt()
                val f = (sy - y0).toFloat()
                val a = if (y0 in 0 until H) (d[y0 * W + x] shr 16 and 255).toFloat() else 255f
                val b = if (y0 + 1 in 0 until H) (d[(y0 + 1) * W + x] shr 16 and 255).toFloat() else 255f
                val vv = vn.t17.scan.core.c8(a * (1 - f) + b * f)
                o[y * W + x] = argb(vv, vv, vv)
                if (vv < 160) { if (y < top) top = y; if (y > bot) bot = y }
            }
        }
        if (bot < 0) return LineImage(Raster(W, H, o), li.scale, li.x0, li.y0)
        val y0 = max(0, top - pad); val y1 = min(H - 1, bot + pad)
        val hh = y1 - y0 + 1
        return LineImage(Raster(W, hh, o.copyOfRange(y0 * W, (y1 + 1) * W)), li.scale, li.x0, li.y0, leveled = t)
    }

    /** Whole page, normalised and rescaled for a recogniser's own page layout analysis (printed pages). */
    fun pageImage(seg: Segmentation, target: Int = 30, maxSide: Int = 5200, dropGraphics: Boolean = true): LineImage {
        val s = clamp(target / seg.size, .5, 3.0)
        val k = min(s, maxSide.toDouble() / max(seg.w, seg.h))
        var G = seg.gray
        if (dropGraphics && seg.graphicIds.isNotEmpty()) {
            G = G.copyOf()
            val L = seg.labels; val gi = seg.graphicIds; val w = seg.w
            for (i in G.indices) if (L[i] != 0 && gi.contains(L[i])) G[i] = 255f
            for (i in w + 1 until G.size - w - 1) {
                if (L[i] == 0 && G[i] < 255 && ((L[i - 1] != 0 && gi.contains(L[i - 1])) || (L[i + 1] != 0 && gi.contains(L[i + 1])) ||
                        (L[i - w] != 0 && gi.contains(L[i - w])) || (L[i + w] != 0 && gi.contains(L[i + w])))) G[i] = 255f
            }
        }
        val W = max(1, (seg.w * k).roundToInt()); val H = max(1, (seg.h * k).roundToInt())
        val out = IntArray(W * H)
        val w = seg.w
        for (y in 0 until H) {
            val fy = clamp((y + .5) / k - .5, 0.0, (seg.h - 1).toDouble())
            val y0 = floor(fy).toInt(); val y1 = min(seg.h - 1, y0 + 1); val ty = (fy - y0).toFloat()
            for (x in 0 until W) {
                val fx = clamp((x + .5) / k - .5, 0.0, (seg.w - 1).toDouble())
                val x0 = floor(fx).toInt(); val x1 = min(seg.w - 1, x0 + 1); val tx = (fx - x0).toFloat()
                val vv = (G[y0 * w + x0] * (1 - tx) + G[y0 * w + x1] * tx) * (1 - ty) + (G[y1 * w + x0] * (1 - tx) + G[y1 * w + x1] * tx) * ty
                val q = vn.t17.scan.core.c8(vv)
                out[y * W + x] = argb(q, q, q)
            }
        }
        return LineImage(Raster(W, H, out), k, 0, 0)
    }
}
