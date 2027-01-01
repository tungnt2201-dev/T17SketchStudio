package vn.t17.scan.core

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/** One paper ruling: centre c, extent a..b across the ruling, per-strip centres cs ([t, centre]). */
class Band(
    var c: Double, var a: Int, var b: Int, var peak: Double,
    var cs: MutableList<DoubleArray> = ArrayList(), var dark: Double = peak, var half: Double = 1.0,
    var cover: Double = 0.0, val filled: Boolean = false,
)

class Dots(val spacing: Double, val regular: Double, val count: Int, val ids: Set<Int>)

/** Detected paper pattern. type: none | ruled | squared | grid | dots. */
class PaperPattern(
    var type: String = "none", var label: String = "Giấy trơn",
    var h: List<Band> = emptyList(), var v: List<Band> = emptyList(), var dots: Dots? = null,
    var spacing: Double? = null, var colour: DoubleArray? = null, var confidence: Double = 0.0, var lines: Int = 0,
)

/**
 * Ruled / squared (ô ly) / grid / dot paper detection and removal that keeps pen strokes crossing the
 * lines. Port of scan-core.js "paper pattern" section, v1.0.0.
 */
object Pattern {
    fun darkness(im: Raster) = FloatArray(im.size) { 1 - luma(im.px[it]) / 255f }

    /** Median darkness of each line of the plane (rows when axis 0, columns when axis 1), in [from, to). */
    private fun lineMedians(d: FloatArray, w: Int, h: Int, axis: Int, from: Int, to: Int): FloatArray {
        val N = if (axis == 1) w else h
        val out = FloatArray(N)
        val B = 64
        val hist = IntArray(B)
        for (j in 0 until N) {
            hist.fill(0)
            var cnt = 0
            var i = from
            while (i < to) {
                val v = if (axis == 1) d[i * w + j] else d[j * w + i]
                hist[min(B - 1, ((if (v < 0) 0f else v) * B).toInt())]++
                cnt++
                i += 2
            }
            var acc = 0
            var m = 0f
            for (b in 0 until B) { acc += hist[b]; if (acc * 2 >= cnt) { m = (b + .5f) / B; break } }
            out[j] = m
        }
        return out
    }

    private fun findBands(prof: FloatArray, thr: Double, maxThick: Int): MutableList<Band> {
        val bands = ArrayList<Band>()
        var s = -1
        for (j in 0..prof.size) {
            val on = j < prof.size && prof[j] > thr
            if (on && s < 0) s = j
            else if (!on && s >= 0) {
                val e = j - 1
                if (e - s + 1 <= maxThick) {
                    var wsum = 0.0; var c = 0.0; var pk = 0.0
                    for (k in s..e) { wsum += prof[k]; c += k * prof[k].toDouble(); pk = max(pk, prof[k].toDouble()) }
                    bands.add(Band(c / wsum, s, e, pk))
                }
                s = -1
            }
        }
        return bands
    }

    private class Spacing(val spacing: Double?, val regular: Double)

    private fun spacingOf(bands: List<Band>): Spacing? {
        if (bands.size < 4) return null
        val ds = (1 until bands.size).map { bands[it].c - bands[it - 1].c }
        val med = ds.sorted()[ds.size shr 1]
        var ok = 0
        for (d in ds) { val k = (d / med).roundToInt(); if (k >= 1 && abs(d - k * med) < med * .18) ok++ }
        return Spacing(med, ok.toDouble() / ds.size)
    }

    private class Axis(val bands: List<Band>, val spacing: Double?, val regular: Double)

    private fun axisLines(d: FloatArray, w: Int, h: Int, axis: Int): Axis {
        val len = if (axis == 1) h else w
        val N = if (axis == 1) w else h
        val S = 8
        // average of strip medians: a ruling drifting a few pixels across the page still gives a sharp peak
        val full = FloatArray(N)
        val K = 6
        for (k in 0 until K) {
            val a = (len * (.04 + .92 * k / K)).roundToInt()
            val b = (len * (.04 + .92 * (k + 1) / K)).roundToInt()
            val pr = lineMedians(d, w, h, axis, a, b)
            for (j in 0 until N) full[j] += pr[j] / K
        }
        // local paper floor (median of the profile) so tinted paper does not count as a line
        val floor = Planes.percentile(full, .5).toDouble()
        val thr = max(.035, floor + .03)
        val maxT = max(3, (N * .006).roundToInt())
        val edge = max(2.0, N * .012)
        val bands = findBands(full, thr, maxT).filter { it.c > edge && it.c < N - 1 - edge }
        if (bands.isEmpty()) return Axis(emptyList(), null, 0.0)
        val sp = spacingOf(bands) ?: Spacing(null, 0.0)
        // strip-wise centres (lines on a slightly curved page are not perfectly straight)
        val strips = (0 until S).map { s ->
            val a = (len.toDouble() * s / S).roundToInt()
            val b = (len.toDouble() * (s + 1) / S).roundToInt()
            Pair((a + b) / 2.0, lineMedians(d, w, h, axis, a, b))
        }
        for (bd in bands) {
            bd.cs = ArrayList()
            bd.dark = bd.peak
            for ((mid, prof) in strips) {
                var best = bd.c
                var bv = -1.0
                val R = max(2, ((sp.spacing ?: (N * .02)) * .3).roundToInt())
                val c0 = bd.c.roundToInt()
                for (j in max(0, c0 - R)..min(N - 1, c0 + R)) if (prof[j] > bv) { bv = prof[j].toDouble(); best = j.toDouble() }
                bd.cs.add(doubleArrayOf(mid, if (bv > thr * .7) best else bd.c))
                if (bv > thr * .7) bd.cover += 1.0 / S
            }
            bd.half = max(1.0, (bd.b - bd.a + 1) / 2.0 + .8)
        }
        // a paper ruling runs across the whole page (a line of text stops short of the edges)
        val long = bands.filter { it.cover >= .75 }
        val sp2 = spacingOf(long) ?: Spacing(null, 0.0)
        return Axis(long, sp2.spacing, sp2.regular)
    }

    /**
     * A ruling that carries a line of writing is widened and darkened by the letters, so it is dropped as
     * "not a faint paper line"; on a regular pattern the gap it leaves is a whole multiple of the spacing,
     * so it is put back where the neighbouring rulings say it must be.
     */
    private fun fillGaps(list0: List<Band>, sp: Double?): List<Band> {
        if (sp == null || list0.size < 4) return list0
        val list = list0.sortedBy { it.c }
        val add = ArrayList<Band>()
        for (i in 1 until list.size) {
            val A = list[i - 1]; val B = list[i]
            val gap = B.c - A.c
            val k = (gap / sp).roundToInt()
            if (k < 2 || k > 4 || abs(gap - k * sp) > sp * .3) continue
            for (j in 1 until k) {
                val u = j.toDouble() / k
                val c = A.c + gap * u
                val ha = min(A.half, B.half)
                val dk = min(A.dark, B.dark)
                val cs = A.cs.mapIndexed { s, p -> doubleArrayOf(p[0], p[1] + (B.cs[s][1] - p[1]) * u) }.toMutableList()
                add.add(Band(c, (c - ha + .8).roundToInt(), (c + ha - .8).roundToInt(), dk, cs, dk, ha, filled = true))
            }
        }
        return if (add.isNotEmpty()) (list + add).sortedBy { it.c } else list
    }

    fun bandCentre(bd: Band, t: Double): Double {
        val cs = bd.cs
        if (t <= cs[0][0]) return cs[0][1]
        for (i in 1 until cs.size) if (t <= cs[i][0]) {
            val a = cs[i - 1]; val b = cs[i]
            val u = (t - a[0]) / (b[0] - a[0])
            return a[1] + (b[1] - a[1]) * u
        }
        return cs[cs.size - 1][1]
    }

    private fun lineColour(im: Raster, d: FloatArray, bands: List<Band>, axis: Int): DoubleArray? {
        val w = im.width; val h = im.height; val s = im.px
        var r = 0.0; var g = 0.0; var b = 0.0; var n = 0
        for (bd in bands) {
            val len = if (axis == 1) h else w
            var t = 0
            while (t < len) {
                val j = bandCentre(bd, t.toDouble()).roundToInt()
                if (j >= 0 && j < (if (axis == 1) w else h)) {
                    val i = if (axis == 1) t * w + j else j * w + t
                    if (!(d[i] < .03 || d[i] > .6)) { r += red(s[i]); g += green(s[i]); b += blue(s[i]); n++ }
                }
                t += 7
            }
        }
        return if (n > 0) doubleArrayOf(r / n, g / n, b / n) else null
    }

    private fun detectDots(d: FloatArray, w: Int, h: Int): Dots? {
        val n = w * h
        val m = ByteArray(n) { if (d[it] > .12f) 1 else 0 }
        val comps = components4(m, w, h, 200000).comps
        val S = max(w, h).toDouble()
        val maxA = (S * .0045).pow(2)
        val maxB = S * .007
        val minA = max(2.0, (S * .0007).pow(2))
        val dots = ArrayList<DoubleArray>()
        for (c in comps) {
            if (c.area > maxA || c.area < minA || c.x1 - c.x0 > maxB || c.y1 - c.y0 > maxB) continue
            dots.add(doubleArrayOf(c.sx / c.area, c.sy / c.area, c.id.toDouble()))
        }
        if (dots.size < 40) return null
        // nearest-neighbour spacing on a coarse grid
        val cell = max(4.0, S * .02)
        val grid = HashMap<Long, MutableList<DoubleArray>>()
        fun key(x: Int, y: Int) = (x.toLong() shl 32) xor (y.toLong() and 0xffffffffL)
        for (p in dots) grid.getOrPut(key((p[0] / cell).toInt(), (p[1] / cell).toInt())) { ArrayList() }.add(p)
        val nn = ArrayList<Double>()
        for (p in dots) {
            var best = Double.POSITIVE_INFINITY
            val gx = (p[0] / cell).toInt(); val gy = (p[1] / cell).toInt()
            for (a in -1..1) for (b in -1..1) {
                val L = grid[key(gx + a, gy + b)] ?: continue
                for (q in L) if (q !== p) { val dd = hypot(q[0] - p[0], q[1] - p[1]); if (dd < best) best = dd }
            }
            if (best < Double.POSITIVE_INFINITY) nn.add(best)
        }
        if (nn.size < 30) return null
        nn.sort()
        val med = nn[nn.size shr 1]
        val ok = nn.count { abs(it - med) < med * .2 }
        val regular = ok.toDouble() / nn.size
        val area = w.toDouble() * h / (med * med)
        if (regular < .55 || dots.size < area * .25 || med < S * .008) return null
        return Dots(med, regular, dots.size, dots.map { it[2].toInt() }.toSet())
    }

    /** true when the lines come in groups of about five with wide gaps between (music staves). */
    fun staves(bands: List<Band>, sp: Double?): Boolean {
        if (sp == null || bands.size < 8) return false
        val groups = ArrayList<Int>()
        var n = 1
        var wide = 0
        for (i in 1 until bands.size) {
            val gap = bands[i].c - bands[i - 1].c
            if (gap < sp * 1.5) n++ else { groups += n; n = 1; if (gap > sp * 2.5) wide++ }
        }
        groups += n
        val inFives = groups.filter { it in 4..6 }.sum()
        return groups.count { it in 4..6 } >= 2 && wide >= 1 && inFives >= bands.size * .7
    }

    fun detect(im: Raster): PaperPattern {
        val w = im.width; val h = im.height
        val d = darkness(im)
        val H = axisLines(d, w, h, 0)
        val V = axisLines(d, w, h, 1)
        // staves of printed music: groups of five lines, far apart. They are content, not paper rulings.
        val okH = H.bands.size >= 4 && H.regular >= .5 && !staves(H.bands, H.spacing)
        val okV = V.bands.size >= 4 && V.regular >= .5
        // printed tables and borders are dark; paper rulings are faint and thin compared with their spacing
        fun faint(b: List<Band>, sp: Double?) = b.filter { it.dark < .5 && (it.b - it.a + 1) <= max(4.0, (sp ?: 0.0) * .35) }
        var hb = if (okH) faint(H.bands, H.spacing) else emptyList()
        var vb = if (okV) faint(V.bands, V.spacing) else emptyList()
        if (hb.size < 4) hb = emptyList()
        if (vb.size < 4) vb = emptyList()
        hb = fillGaps(hb, H.spacing)
        vb = fillGaps(vb, V.spacing)
        // a single vertical margin line on ruled paper
        if (hb.isNotEmpty() && vb.isEmpty()) {
            val m = V.bands.filter { it.dark < .5 && it.b - it.a < 6 }
            if (m.isNotEmpty() && m.size <= 2) vb = m
        }
        val out = PaperPattern(h = hb, v = vb)
        if (hb.isNotEmpty() && vb.size >= 4) {
            val r = (V.spacing ?: 0.0) / (H.spacing ?: 1.0)
            out.type = if (r > 3.4 && r < 4.6) "squared" else "grid"
            out.label = if (out.type == "squared") "Giấy ô ly (4 dòng kẻ trong mỗi ô)" else "Giấy kẻ ô vuông (grid)"
            out.spacing = H.spacing
            out.confidence = min(H.regular, V.regular)
        } else if (hb.isNotEmpty()) {
            out.type = "ruled"
            out.label = "Giấy kẻ ngang" + if (vb.isNotEmpty()) " có lề" else ""
            out.spacing = H.spacing
            out.confidence = H.regular
        } else {
            val dots = detectDots(d, w, h)
            if (dots != null) {
                out.type = "dots"; out.label = "Giấy chấm (dot grid)"; out.dots = dots; out.spacing = dots.spacing
                out.confidence = dots.regular; out.v = emptyList(); vb = emptyList()
            } else if (vb.size >= 4) {
                out.type = "ruled"; out.label = "Giấy kẻ dọc"; out.spacing = V.spacing; out.confidence = V.regular
            }
        }
        if (out.type != "none") {
            out.colour = lineColour(im, d, if (hb.isNotEmpty()) hb else vb, if (hb.isNotEmpty()) 0 else 1)
            out.lines = hb.size + vb.size
            out.label += (if (out.lines > 0) " · ${out.lines} đường" else "") + (out.dots?.let { " · ${it.count} chấm" } ?: "")
        }
        return out
    }

    /**
     * Removes the detected pattern without touching the writing (in place). Only inside a zone that follows
     * each ruling; a pixel belongs to the ruling if a long straight opening along the ruling keeps it and the
     * opening is faint; ink on top of the ruling is darker (top-hat residual) and is kept; where a stroke
     * crosses the ruling the gap is bridged by interpolation.
     */
    fun remove(im: Raster, pat: PaperPattern?, strength: Double, protect: ByteArray?): Int {
        if (pat == null || pat.type == "none") return 0
        val w = im.width; val h = im.height; val s = im.px
        val d = darkness(im)
        val st = clamp(strength, 0.0, 1.0)
        var removed = 0
        val darks = (pat.h + pat.v).map { it.dark }.sorted()
        val ld = if (darks.isNotEmpty()) max(.05, darks[darks.size shr 1]) else .2
        val lineMax = min(.75, ld * 1.7 + .12 * st + .05)
        val inkRes = .1 + .12 * (1 - st)
        val inkThr = max(.18, ld * 1.3 + .06)
        val S = max(w, h)
        val rL = max(5, (S * .009).roundToInt())
        // both directions are measured on the untouched page
        val rm = ByteArray(w * h)
        fun mark(bands: List<Band>, axis: Int) {
            if (bands.isEmpty()) return
            val len = if (axis == 1) h else w
            val N = if (axis == 1) w else h
            val zone = ByteArray(w * h)
            val sp = pat.spacing ?: (N * .03)
            for (bd in bands) {
                val ext = bd.half + max(2.0, min(sp * .22, S * .006))
                for (t in 0 until len) {
                    val c = bandCentre(bd, t.toDouble())
                    val j0 = max(0, floor(c - ext).toInt()); val j1 = min(N - 1, ceil(c + ext).toInt())
                    for (j in j0..j1) zone[if (axis == 1) t * w + j else j * w + t] = 1
                }
            }
            val open = Planes.ext1(Planes.ext1(d, w, h, rL, false, axis), w, h, rL, true, axis)
            val bit = if (axis == 1) 2 else 1
            for (i in 0 until w * h) {
                if (zone[i].toInt() == 0 || d[i] < .025f || (protect != null && protect[i].toInt() != 0)) continue
                val o = open[i]
                if (o < .03f || o > lineMax) continue
                if (d[i] - o > inkRes) continue
                rm[i] = (rm[i].toInt() or bit).toByte()
            }
        }
        mark(pat.h, 0)
        mark(pat.v, 1)
        val out = s.copyOf()
        for (i in 0 until w * h) {
            val r = rm[i].toInt()
            if (r == 0) continue
            val x = i % w; val y = i / w
            var done = false
            for (axis in 0..1) {
                if (r and (if (axis == 1) 2 else 1) == 0) continue
                val st2 = if (axis == 1) 1 else w
                val pos = if (axis == 1) x else y
                val lim = if (axis == 1) w else h
                var a = -1; var b = -1
                var k = 1
                while (k <= 8 && pos - k >= 0) { val q = i - k * st2; if (rm[q].toInt() == 0) { a = q; break }; k++ }
                k = 1
                while (k <= 8 && pos + k < lim) { val q = i + k * st2; if (rm[q].toInt() == 0) { b = q; break }; k++ }
                if (a >= 0 && b >= 0 && d[a] > inkThr && d[b] > inkThr) {
                    val da = (i - a).toFloat() / st2; val db = (b - i).toFloat() / st2
                    val u = da / (da + db)
                    val pa = s[a]; val pb = s[b]
                    out[i] = argbF(red(pa) + (red(pb) - red(pa)) * u, green(pa) + (green(pb) - green(pa)) * u, blue(pa) + (blue(pb) - blue(pa)) * u)
                    done = true
                    break
                }
            }
            if (!done) out[i] = Raster.WHITE
            removed++
        }
        System.arraycopy(out, 0, s, 0, s.size)
        for (i in 0 until w * h) if (rm[i].toInt() != 0) d[i] = 1 - luma(s[i]) / 255f
        val dots = pat.dots
        if (dots != null) {
            val m = ByteArray(w * h) { if (d[it] > .07f) 1 else 0 }
            val cc = components4(m, w, h)
            val labels = cc.labels
            val maxA = (S * .0045).pow(2)
            val maxB = S * .007
            val kill = BooleanArray(cc.comps.size + 1)
            for (c in cc.comps) if (c.area <= maxA && c.x1 - c.x0 <= maxB && c.y1 - c.y0 <= maxB) {
                // dark compact blobs are punctuation, not printed dots
                var sum = 0.0
                for (y in c.y0..c.y1) for (x in c.x0..c.x1) { val i = y * w + x; if (labels[i] == c.id) sum += d[i] }
                if (sum / c.area < .55) kill[c.id] = true
            }
            for (i in 0 until w * h) {
                val l = labels[i]
                if (l != 0 && kill[l] && !(protect != null && protect[i].toInt() != 0)) { s[i] = Raster.WHITE; removed++ }
            }
        }
        return removed
    }
}
