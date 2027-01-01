package vn.t17.scan.core

import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Curved pages (an open book, a sheet that was rolled or bent): the top and bottom edges bulge between the
 * corners. Each bulge is measured on the photo as an offset from the straight edge (fraction of the edge
 * length, outwards positive, at [N] even steps from corner to corner, 0 at both corners). The page is then
 * unrolled as a ruled surface: every column of the output runs straight from the top curve to the bottom
 * curve, with the perspective of the four corners kept. Side edges stay straight, as on a cylinder.
 * Same idea as MakeACopy's dewarp (Apache-2.0); written anew here.
 */
object PageCurve {
    const val N = 33

    /** Bulge profiles, null = straight edge. */
    class Curve(val top: DoubleArray?, val bottom: DoubleArray?) {
        val isStraight get() = top == null && bottom == null
        fun sag() = max(top?.maxOf { abs(it) } ?: 0.0, bottom?.maxOf { abs(it) } ?: 0.0)
    }

    /**
     * Measures the top and bottom edges of the page [q] (pixels of [im], TL TR BR BL). An edge counts as curved
     * only when the paper's border clearly follows a smooth bow of at least ~1.2 % of its length.
     */
    fun estimate(im: Raster, q: List<Pt>): Curve {
        val (w, h) = Raster2.fitLimit(im.width, im.height, 1200)
        val sm = Raster2.resize(im, w, h)
        val sx = w.toDouble() / im.width; val sy = h.toDouble() / im.height
        val qs = q.map { pt(it[0] * sx, it[1] * sy) }
        val F = FloatArray(w * h)
        for (i in F.indices) {
            val p = sm.px[i]
            val r = red(p); val g = green(p); val b = blue(p)
            F[i] = .299f * r + .587f * g + .114f * b - .6f * (max(r, max(g, b)) - min(r, min(g, b)))
        }
        val G = Planes.gauss(F, w, h, 1.5)
        val cx = qs.sumOf { it[0] } / 4; val cy = qs.sumOf { it[1] } / 4
        val height = (Geometry.dist(qs[0], qs[3]) + Geometry.dist(qs[1], qs[2])) / 2
        fun edge(a: Pt, b: Pt): DoubleArray? {
            val L = Geometry.dist(a, b)
            if (L < 40) return null
            val ux = (b[0] - a[0]) / L; val uy = (b[1] - a[1]) / L
            var nx = uy; var ny = -ux
            val mx = (a[0] + b[0]) / 2; val my = (a[1] + b[1]) / 2
            if ((cx - mx) * nx + (cy - my) * ny > 0) { nx = -nx; ny = -ny }
            val R = min(L * .09, height * .12)
            // what lies just outside the page next to each corner: the table (reference for "outside")
            fun outside(t: Double) = at(G, w, h, a[0] + ux * L * t + nx * 6, a[1] + uy * L * t + ny * 6)
            fun inside(t: Double) = at(G, w, h, a[0] + ux * L * t - nx * 8, a[1] + uy * L * t - ny * 8)
            val tbl = listOf(outside(.03), outside(.97)).filter { !it.isNaN() }
            val ppr = listOf(inside(.03), inside(.97)).filter { !it.isNaN() }
            if (tbl.isEmpty() || ppr.isEmpty()) return null
            val tRef = tbl.average(); val pRef = ppr.average()
            if (pRef - tRef < 18) return null // white page on a white table: no edge to follow
            // the border is followed as one smooth path from corner to corner (dynamic programming), so a
            // printed frame or a dark header inside the page can't pull single points away
            val K = 41; val step = .5
            val M = (2 * R / step).toInt() + 1
            val ts = DoubleArray(K) { .03 + .94 * it / (K - 1) }
            val score = Array(K) { DoubleArray(M) }
            for (k in 0 until K) {
                val px = a[0] + ux * L * ts[k]; val py = a[1] + uy * L * ts[k]
                for (m in 0 until M) {
                    val o = -R + m * step
                    val vi = at(G, w, h, px + nx * (o - 2), py + ny * (o - 2))
                    val vo = at(G, w, h, px + nx * (o + 2), py + ny * (o + 2))
                    score[k][m] = if (vi.isNaN() || vo.isNaN()) -1.0 else {
                        // a step from paper-like to table-like
                        val st = vi - vo
                        val like = 1 - min(1.0, abs(vo - tRef) / (pRef - tRef)) * .8 - min(1.0, abs(vi - pRef) / (pRef - tRef)) * .5
                        max(-1.0, st / (pRef - tRef)) * max(0.0, like)
                    }
                }
            }
            val pen = .6 / (L * .01 / step) // cost of moving 1 % of the edge length between two samples
            val acc = Array(K) { DoubleArray(M) }; val from = Array(K) { IntArray(M) }
            val m0 = ((0.0 + R) / step).roundToInt()
            for (m in 0 until M) acc[0][m] = score[0][m] - abs(m - m0) * pen * 4
            val win = max(2, (L * .006 / step).toInt())
            for (k in 1 until K) for (m in 0 until M) {
                var best = Double.NEGATIVE_INFINITY; var bj = m
                for (j in max(0, m - win)..min(M - 1, m + win)) {
                    val v = acc[k - 1][j] - abs(m - j) * pen
                    if (v > best) { best = v; bj = j }
                }
                acc[k][m] = best + score[k][m]; from[k][m] = bj
            }
            var mEnd = 0; var bestEnd = Double.NEGATIVE_INFINITY
            for (m in 0 until M) { val v = acc[K - 1][m] - abs(m - m0) * pen * 4; if (v > bestEnd) { bestEnd = v; mEnd = m } }
            val path = IntArray(K); path[K - 1] = mEnd
            for (k in K - 1 downTo 1) path[k - 1] = from[k][path[k]]
            val tl = ArrayList<Double>(); val os = ArrayList<Double>()
            var strong = 0
            for (k in 0 until K) if (score[k][path[k]] > .35) { strong++; tl.add(ts[k]); os.add((-R + path[k] * step) / L) }
            if (strong < K * .6) return null
            val tsl: List<Double> = tl
            // o(t) = t (1 - t) (c0 + c1 t): zero at both corners; two robust passes
            var keep = tsl.indices.toList()
            var c = fit(tsl, os, keep) ?: return null
            repeat(2) {
                val res = tsl.indices.map { abs(os[it] - model(c, tsl[it])) }
                val med = res.sorted()[res.size / 2]
                keep = tsl.indices.filter { res[it] <= max(.002, med * 2.5) }
                if (keep.size < K / 2) return null
                c = fit(tsl, os, keep) ?: return null
            }
            val rms = sqrt(keep.sumOf { val d = os[it] - model(c, tsl[it]); d * d } / keep.size)
            val prof = DoubleArray(N) { model(c, it / (N - 1.0)) }
            val sag = prof.maxOf { abs(it) }
            return if (sag >= .012 && sag <= .2 && rms < max(.0035, sag * .25)) prof else null
        }
        return Curve(edge(qs[0], qs[1]), edge(qs[3], qs[2]))
    }

    private fun model(c: DoubleArray, t: Double) = t * (1 - t) * (c[0] + c[1] * t)

    private fun fit(ts: List<Double>, os: List<Double>, keep: List<Int>): DoubleArray? {
        var a00 = 0.0; var a01 = 0.0; var a11 = 0.0; var b0 = 0.0; var b1 = 0.0
        for (i in keep) {
            val t = ts[i]; val f0 = t * (1 - t); val f1 = f0 * t
            a00 += f0 * f0; a01 += f0 * f1; a11 += f1 * f1; b0 += f0 * os[i]; b1 += f1 * os[i]
        }
        val det = a00 * a11 - a01 * a01
        if (abs(det) < 1e-12) return null
        return doubleArrayOf((b0 * a11 - b1 * a01) / det, (a00 * b1 - a01 * b0) / det)
    }

    private fun at(G: FloatArray, w: Int, h: Int, x: Double, y: Double): Double {
        if (x < 0 || y < 0 || x > w - 1.001 || y > h - 1.001) return Double.NaN
        val x0 = x.toInt(); val y0 = y.toInt(); val tx = x - x0; val ty = y - y0; val i = y0 * w + x0
        return (G[i] * (1 - tx) + G[i + 1] * tx) * (1 - ty) + (G[i + w] * (1 - tx) + G[i + w + 1] * tx) * ty
    }

    private fun prof(p: DoubleArray?, u: Double): Double {
        if (p == null) return 0.0
        val f = clamp(u, 0.0, 1.0) * (N - 1); val i = min(N - 2, f.toInt()); val t = f - i
        return p[i] * (1 - t) + p[i + 1] * t
    }

    /** The output gets wider by how much longer the curved edges are than the straight ones. */
    fun widthFactor(c: Curve): Double {
        fun len(p: DoubleArray?): Double {
            if (p == null) return 1.0
            var s = 0.0
            for (i in 1 until N) s += hypot(1.0 / (N - 1), p[i] - p[i - 1])
            return s
        }
        return (len(c.top) + len(c.bottom)) / 2
    }

    /** Unrolls the page [q] (pixels, TL TR BR BL) with its [curve] into W x H. */
    fun warp(im: Raster, q: List<Pt>, curve: Curve, W: Int, H: Int): Raster {
        if (curve.isStraight) return Geometry.warpPerspective(im, q, W, H)
        val ratio = sqrt(Geometry.polyArea(q) / (W.toDouble() * H))
        var src = im; var sc = 1.0
        if (ratio > 1.8) { sc = 1.3 / ratio; src = Raster2.resize(im, im.width * sc, im.height * sc); sc = src.width.toDouble() / im.width }
        val qs = q.map { pt(it[0] * sc, it[1] * sc) }
        val Hm = Geometry.homography(listOf(pt(0.0, 0.0), pt(1.0, 0.0), pt(1.0, 1.0), pt(0.0, 1.0)), qs)
            ?: throw IllegalArgumentException("Khung giấy không hợp lệ")
        // outward normals and lengths of the straight top and bottom edges
        val cx = qs.sumOf { it[0] } / 4; val cy = qs.sumOf { it[1] } / 4
        fun normal(a: Pt, b: Pt): DoubleArray {
            val L = Geometry.dist(a, b); var nx = (b[1] - a[1]) / L; var ny = -(b[0] - a[0]) / L
            if ((cx - (a[0] + b[0]) / 2) * nx + (cy - (a[1] + b[1]) / 2) * ny > 0) { nx = -nx; ny = -ny }
            return doubleArrayOf(nx * L, ny * L)
        }
        val nT = normal(qs[0], qs[1]); val nB = normal(qs[3], qs[2])
        // even steps along the curved edges (arc length), not along the chord
        val U = DoubleArray(W + 1)
        run {
            val k = 400
            val cum = DoubleArray(k + 1)
            for (i in 1..k) {
                val u0 = (i - 1.0) / k; val u1 = i.toDouble() / k
                val d = (hypot(1.0 / k, prof(curve.top, u1) - prof(curve.top, u0)) + hypot(1.0 / k, prof(curve.bottom, u1) - prof(curve.bottom, u0))) / 2
                cum[i] = cum[i - 1] + d
            }
            var j = 0
            for (x in 0..W) {
                val target = cum[k] * x / W
                while (j < k - 1 && cum[j + 1] < target) j++
                val t = if (cum[j + 1] > cum[j]) (target - cum[j]) / (cum[j + 1] - cum[j]) else 0.0
                U[x] = (j + clamp(t, 0.0, 1.0)) / k
            }
        }
        val sw = src.width; val sh = src.height; val s = src.px
        val o = IntArray(W * H)
        for (x in 0 until W) {
            val u = (U[x] + U[x + 1]) / 2
            val ft = prof(curve.top, u); val fb = prof(curve.bottom, u)
            for (y in 0 until H) {
                val v = (y + .5) / H
                val p = Geometry.applyH(Hm, u, v)
                val fx = (p[0] + (1 - v) * ft * nT[0] + v * fb * nB[0] - .5).toFloat()
                val fy = (p[1] + (1 - v) * ft * nT[1] + v * fb * nB[1] - .5).toFloat()
                val k = y * W + x
                if (fx < -1 || fy < -1 || fx > sw || fy > sh) { o[k] = Raster.WHITE; continue }
                val cxf = clamp(fx, 0f, (sw - 1).toFloat()); val cyf = clamp(fy, 0f, (sh - 1).toFloat())
                val x0 = cxf.toInt(); val y0 = cyf.toInt()
                val x1 = min(sw - 1, x0 + 1); val y1 = min(sh - 1, y0 + 1)
                val tx = cxf - x0; val ty = cyf - y0
                val a = s[y0 * sw + x0]; val b = s[y0 * sw + x1]; val c = s[y1 * sw + x0]; val e = s[y1 * sw + x1]
                o[k] = argbF(
                    Raster2.lerp2(red(a), red(b), red(c), red(e), tx, ty),
                    Raster2.lerp2(green(a), green(b), green(c), green(e), tx, ty),
                    Raster2.lerp2(blue(a), blue(b), blue(c), blue(e), tx, ty),
                )
            }
        }
        return Raster(W, H, o)
    }

    /** Output size for a curved page: as the straight quad, wider by the arc length. */
    fun size(base: Geometry.OutSize, curve: Curve): Pair<Int, Int> =
        (base.w * widthFactor(curve)).roundToInt() to base.h
}
