package vn.t17.scan.core

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Page outline from straight edges: gradient edges (brightness and "paperness"), a Hough transform voted
 * along each edge's own direction, then the best quadrilateral made of two pairs of lines, scored by how
 * much of each of its four sides lies on a real edge. Works where colour segmentation fails: glare that
 * joins the page to the table, a white page on light wood, a page lying on other white paper, clutter.
 * Also scores any other quad on the same edges (the segmentation candidates), so both can compete.
 */
class EdgeQuad(src: Raster, workSize: Int = 560) {
    val w: Int
    val h: Int
    private val mag: FloatArray
    private val gx: FloatArray
    private val gy: FloatArray
    private val P: FloatArray
    val thr: Float
    /** faint edges (white page on a white table) still count for the side check and the line votes */
    val thrLo: Float
    private val pMed: Float

    class Cand(val q: List<Pt>, val score: Double, val sides: DoubleArray, val contrast: Double, val area: Double) {
        val minSide get() = sides.min()
        val meanSide get() = sides.average()
    }

    init {
        val (ww, hh) = Raster2.fitLimit(src.width, src.height, workSize)
        w = ww; h = hh
        val sm = Raster2.resize(src, w, h)
        val n = w * h
        val L = FloatArray(n)
        P = FloatArray(n)
        for (i in 0 until n) {
            val p = sm.px[i]
            val r = red(p); val g = green(p); val b = blue(p)
            L[i] = .299f * r + .587f * g + .114f * b
            P[i] = L[i] - .9f * (max(r, max(g, b)) - min(r, min(g, b)))
        }
        val Ls = Planes.gauss(L, w, h, 1.1)
        val Ps = Planes.gauss(P, w, h, 1.1)
        mag = FloatArray(n); gx = FloatArray(n); gy = FloatArray(n)
        for (y in 1 until h - 1) for (x in 1 until w - 1) {
            val i = y * w + x
            var bx = 0f; var by = 0f; var bm = -1f
            for (F in arrayOf(Ls, Ps)) {
                val ax = (F[i - w + 1] + 2 * F[i + 1] + F[i + w + 1]) - (F[i - w - 1] + 2 * F[i - 1] + F[i + w - 1])
                val ay = (F[i + w - 1] + 2 * F[i + w] + F[i + w + 1]) - (F[i - w - 1] + 2 * F[i - w] + F[i - w + 1])
                val m = hypot(ax, ay) / 4
                if (m > bm) { bm = m; bx = ax; by = ay }
            }
            mag[i] = bm; gx[i] = bx; gy[i] = by
        }
        // edge threshold from the picture itself: strong edges only, but never below a fixed floor
        val p90 = Planes.percentile(mag, .9, 3)
        thr = max(4f, p90 * .7f)
        thrLo = max(2f, p90 * .2f)
        pMed = Planes.percentile(P, .5, 5)
    }

    /** Fraction of each side of [q] (work pixels, TL TR BR BL) that lies on an edge running along it. */
    fun sideSupport(q: List<Pt>): DoubleArray {
        val out = DoubleArray(4)
        for (s in 0 until 4) {
            val a = q[s]; val b = q[(s + 1) % 4]
            val L = Geometry.dist(a, b)
            if (L < 4) return DoubleArray(4)
            val ux = (b[0] - a[0]) / L; val uy = (b[1] - a[1]) / L
            val nx = -uy; val ny = ux
            val N = 40
            var hit = 0; var tot = 0
            var lead = -1; var last = -1
            for (k in 0 until N) {
                val t = .05 + .9 * k / (N - 1)
                val px = a[0] + (b[0] - a[0]) * t; val py = a[1] + (b[1] - a[1]) * t
                if (px < 1 || py < 1 || px > w - 2 || py > h - 2) continue
                tot++
                var ok = false
                var o = -2.0
                while (o <= 2.0 && !ok) {
                    val xi = (px + nx * o).roundToInt(); val yi = (py + ny * o).roundToInt()
                    if (xi in 1 until w - 1 && yi in 1 until h - 1) {
                        val i = yi * w + xi
                        val m = mag[i]
                        if (m >= thrLo) {
                            val c = abs(gx[i] * nx + gy[i] * ny) / (hypot(gx[i], gy[i]) + 1e-6f)
                            if (c > .94) ok = true
                        }
                    }
                    o += 1.0
                }
                if (ok) { hit++; if (lead < 0) lead = tot - 1; last = tot - 1 }
            }
            // a side mostly outside the picture (page cut by the frame) counts as half supported
            // a long stretch without edge (the line runs on past the page corner) counts against the side
            // no edge over a long stretch at one end: the line runs on past the page corner
            val gap = if (lead < 0) tot else max(lead, tot - 1 - last)
            out[s] = if (tot < N / 3) .3 else hit.toDouble() / tot * (1 - .8 * max(0, gap - 3) / tot)
        }
        return out
    }

    /** Paper (P) inside the quad minus just outside it, 0..1 (brighter, less coloured inside = positive). */
    fun contrast(q: List<Pt>): Double {
        val cx = q.sumOf { it[0] } / 4; val cy = q.sumOf { it[1] } / 4
        var si = 0.0; var ni = 0; var so = 0.0; var no = 0
        for (s in 0 until 4) {
            val a = q[s]; val b = q[(s + 1) % 4]
            for (k in 1..15) {
                val t = k / 16.0
                val px = a[0] + (b[0] - a[0]) * t; val py = a[1] + (b[1] - a[1]) * t
                val dx = cx - px; val dy = cy - py
                val d = hypot(dx, dy) + 1e-9
                val off = max(3.0, min(w, h) * .025)
                val ix = (px + dx / d * off).roundToInt(); val iy = (py + dy / d * off).roundToInt()
                val ox = (px - dx / d * off).roundToInt(); val oy = (py - dy / d * off).roundToInt()
                if (ix in 0 until w && iy in 0 until h) { si += P[iy * w + ix]; ni++ }
                if (ox in 0 until w && oy in 0 until h) { so += P[oy * w + ox]; no++ }
            }
        }
        if (ni == 0 || no == 0) return .5
        return clamp((si / ni - so / no) / 40.0, -1.0, 1.0)
    }

    /** Mean "paperness" inside the quad (bright, not coloured). */
    fun inside(q: List<Pt>): Double {
        var s = 0.0; var n = 0
        for (i in 1..9) for (j in 1..9) {
            val u = i / 10.0; val v = j / 10.0
            val x = (q[0][0] * (1 - u) + q[1][0] * u) * (1 - v) + (q[3][0] * (1 - u) + q[2][0] * u) * v
            val y = (q[0][1] * (1 - u) + q[1][1] * u) * (1 - v) + (q[3][1] * (1 - u) + q[2][1] * u) * v
            val xi = x.roundToInt(); val yi = y.roundToInt()
            if (xi in 0 until w && yi in 0 until h) { s += P[yi * w + xi]; n++ }
        }
        return if (n == 0) pMed.toDouble() else s / n
    }

    private fun at(q: List<Pt>, u: Double, t: Double): Float? {
        val x = (q[0][0] * (1 - u) + q[1][0] * u) * (1 - t) + (q[3][0] * (1 - u) + q[2][0] * u) * t
        val y = (q[0][1] * (1 - u) + q[1][1] * u) * (1 - t) + (q[3][1] * (1 - u) + q[2][1] * u) * t
        val xi = x.roundToInt(); val yi = y.roundToInt()
        return if (xi in 0 until w && yi in 0 until h) P[yi * w + xi] else null
    }

    /**
     * Sides whose inner margin does not look like the page's own paper: the quad took in a strip of table or a
     * laptop edge (the margin of a real page is paper, whatever is printed in the middle).
     */
    fun foreignSides(q: List<Pt>): Int {
        val mid = ArrayList<Float>()
        for (i in 0 until 7) for (j in 0 until 7) at(q, .2 + .6 * i / 6, .2 + .6 * j / 6)?.let { mid.add(it) }
        if (mid.size < 10) return 0
        val m = mid.sorted()[mid.size * 3 / 4]
        val d = max(25f, m * .15f)
        var bad = 0
        for (s in 0 until 4) {
            val v = ArrayList<Float>()
            for (k in 0 until 24) {
                val a = .1 + .8 * k / 23
                for (depth in doubleArrayOf(.03, .06)) {
                    val (u, t) = when (s) { 0 -> a to depth; 1 -> (1 - depth) to a; 2 -> a to (1 - depth); else -> depth to a }
                    at(q, u, t)?.let { v.add(it) }
                }
            }
            if (v.size < 12) continue
            if (v.sorted()[v.size / 2] < m - d) bad++
        }
        return bad
    }

    private var lineCache: List<Ln>? = null

    fun score(q: List<Pt>): Cand {
        val sides = sideSupport(q)
        val c = contrast(q)
        val area = Geometry.polyArea(q) / (w.toDouble() * h)
        val mn = sides.min(); val mean = sides.average()
        val paper = clamp((inside(q) - pMed) / 50.0 + .6, .3, 1.0)
        var s = mean * mn * min(area, .9).pow(.7) * (.55 + .45 * clamp(abs(c), 0.0, 1.0)) * paper
        s *= when (foreignSides(q)) { 0 -> 1.0; 1 -> .6; else -> .4 }
        return Cand(q, s, sides, c, area)
    }

    private class Ln(val th: Double, val rho: Double, val votes: Double) {
        val c = cos(th); val s = sin(th)
    }

    /** Straight lines of the picture (strongest first). */
    /** For debugging: the lines as (theta, rho, votes). */
    fun lineList(): List<DoubleArray> = (lineCache ?: lines().also { lineCache = it }).map { doubleArrayOf(it.th, it.rho, it.votes) }

    private fun lines(maxLines: Int = 60): List<Ln> {
        val nT = 180
        val diag = hypot(w.toDouble(), h.toDouble())
        val nR = (2 * diag).toInt() + 3
        val acc = FloatArray(nT * nR)
        val cs = DoubleArray(nT) { cos(it * PI / nT) }; val sn = DoubleArray(nT) { sin(it * PI / nT) }
        val cap = thr * 4
        for (y in 2 until h - 2) for (x in 2 until w - 2) {
            val i = y * w + x
            val m = mag[i]
            if (m < thrLo) continue
            // thin edges: keep the local maximum across the edge
            val ax = gx[i] / (m * 4 + 1e-6f); val ay = gy[i] / (m * 4 + 1e-6f)
            val sx = if (ax > .38f) 1 else if (ax < -.38f) -1 else 0
            val sy = if (ay > .38f) 1 else if (ay < -.38f) -1 else 0
            if (mag[i + sy * w + sx] > m || mag[i - sy * w - sx] > m) continue
            var a = atan2(gy[i].toDouble(), gx[i].toDouble())
            if (a < 0) a += PI
            val t0 = (a / PI * nT).roundToInt()
            // every edge pixel counts about the same: a long faint edge (white on white) beats short strong ones
            val wgt = min(1.6f, sqrt(m / thrLo))
            for (dt in -2..2) {
                val t = ((t0 + dt) % nT + nT) % nT
                val r = (x * cs[t] + y * sn[t] + diag).roundToInt()
                acc[t * nR + r] += wgt
            }
        }
        // peaks with non-maximum suppression
        val peaks = ArrayList<Ln>()
        val idx = (acc.indices).filter { acc[it] > 0 }.sortedByDescending { acc[it] }
        val minVotes = min(w, h) * .07
        for (k in idx) {
            if (acc[k] < minVotes || peaks.size >= maxLines) break
            val t = k / nR; val r = k % nR
            val th = t * PI / nT; val rho = r - diag
            val near = peaks.any { p ->
                val dth = abs(p.th - th)
                val wrap = dth > PI / 2
                val dt = if (wrap) PI - dth else dth
                val dr = if (wrap) abs(p.rho + rho) else abs(p.rho - rho)
                dt < 5 * PI / 180 && dr < max(6.0, diag * .02)
            }
            if (!near) peaks.add(Ln(th, rho, acc[k].toDouble()))
        }
        return peaks
    }

    private fun meet(a: Ln, b: Ln): Pt? {
        val d = a.c * b.s - a.s * b.c
        if (abs(d) < 1e-6) return null
        return pt((a.rho * b.s - b.rho * a.s) / d, (a.c * b.rho - b.c * a.rho) / d)
    }

    /** Best quads made of the picture's lines, best first. */
    fun candidates(keep: Int = 5, all: Boolean = false): List<Cand> {
        val ls = lineCache ?: lines().also { lineCache = it }
        val minD = min(w, h) * .15
        // pairs of nearly parallel lines (perspective allows up to ~35 degrees) far enough apart
        class Pair2(val a: Ln, val b: Ln, val dir: Double)
        val pairs = ArrayList<Pair2>()
        for (i in ls.indices) for (j in i + 1 until ls.size) {
            val a = ls[i]; val b = ls[j]
            var dth = abs(a.th - b.th)
            val wrap = dth > PI / 2
            if (wrap) dth = PI - dth
            if (dth > 35 * PI / 180) continue
            val dist = if (wrap) abs(a.rho + b.rho) else abs(a.rho - b.rho)
            if (dist < minD) continue
            val dir = if (wrap) ((a.th + b.th + PI) / 2) % PI else (a.th + b.th) / 2
            pairs.add(Pair2(a, b, dir))
        }
        pairs.sortByDescending { min(it.a.votes, it.b.votes) }
        if (pairs.size > 220) pairs.subList(220, pairs.size).clear()
        val out = ArrayList<Cand>()
        val mx = w * .04; val my = h * .04
        for (i in pairs.indices) for (j in i + 1 until pairs.size) {
            val p = pairs[i]; val q = pairs[j]
            var dd = abs(p.dir - q.dir); if (dd > PI / 2) dd = PI - dd
            if (dd < 45 * PI / 180) continue
            val c = listOf(meet(p.a, q.a), meet(p.a, q.b), meet(p.b, q.b), meet(p.b, q.a))
            if (c.any { it == null }) continue
            val pts = c.map { it!! }
            if (pts.any { it[0] < -mx || it[1] < -my || it[0] > w + mx || it[1] > h + my }) continue
            val quad = Geometry.orderQuad(pts)
            if (!Geometry.isConvexQuad(quad)) continue
            val area = Geometry.polyArea(quad) / (w.toDouble() * h)
            if (area < .06) continue
            if ((0 until 4).any { Geometry.dist(quad[it], quad[(it + 1) % 4]) < minD }) continue
            out.add(score(quad))
        }
        return out.sortedByDescending { it.score }.let { if (all) it else it.take(keep) }
    }
}
