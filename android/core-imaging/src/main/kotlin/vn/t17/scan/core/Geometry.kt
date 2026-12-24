package vn.t17.scan.core

import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sign
import kotlin.math.sin
import kotlin.math.sqrt

/** A point (x, y). Quads are always ordered TL, TR, BR, BL. */
typealias Pt = DoubleArray

fun pt(x: Double, y: Double): Pt = doubleArrayOf(x, y)
fun pt(x: Int, y: Int): Pt = doubleArrayOf(x.toDouble(), y.toDouble())

class Line2(val p: Pt, val d: Pt)

object Geometry {
    val PAPER = linkedMapOf("a4" to sqrt(2.0), "letter" to 11 / 8.5, "legal" to 14 / 8.5)
    /** ID-1 card (CCCD, driving licence, bank card): 85.6 x 53.98 mm. Only when asked (aspect "card"), never guessed. */
    const val CARD_RATIO = 85.6 / 53.98

    fun cross(o: Pt, a: Pt, b: Pt) = (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    fun dist(a: Pt, b: Pt) = hypot(a[0] - b[0], a[1] - b[1])

    fun convexHull(pts: List<Pt>): List<Pt> {
        if (pts.size < 3) return pts.toList()
        val p = pts.sortedWith(compareBy<Pt>({ it[0] }, { it[1] }))
        val lo = ArrayList<Pt>()
        val up = ArrayList<Pt>()
        for (q in p) {
            while (lo.size >= 2 && cross(lo[lo.size - 2], lo[lo.size - 1], q) <= 0) lo.removeAt(lo.size - 1)
            lo.add(q)
        }
        for (i in p.indices.reversed()) {
            val q = p[i]
            while (up.size >= 2 && cross(up[up.size - 2], up[up.size - 1], q) <= 0) up.removeAt(up.size - 1)
            up.add(q)
        }
        lo.removeAt(lo.size - 1)
        up.removeAt(up.size - 1)
        return lo + up
    }

    fun polyArea(p: List<Pt>): Double {
        var a = 0.0
        for (i in p.indices) {
            val q = p[i]
            val r = p[(i + 1) % p.size]
            a += q[0] * r[1] - r[0] * q[1]
        }
        return abs(a) / 2
    }

    /** Visvalingam reduction of a closed polygon to at most n vertices. */
    fun reduceHull(h: List<Pt>, n: Int): List<Pt> {
        val p = h.toMutableList()
        while (p.size > n) {
            var bi = 0
            var ba = Double.POSITIVE_INFINITY
            for (i in p.indices) {
                val a = abs(cross(p[(i - 1 + p.size) % p.size], p[i], p[(i + 1) % p.size]))
                if (a < ba) { ba = a; bi = i }
            }
            p.removeAt(bi)
        }
        return p
    }

    fun maxAreaQuad(h: List<Pt>): List<Pt>? {
        val n = h.size
        if (n < 4) return null
        var best = -1.0
        var bq: IntArray? = null
        fun tri(a: Int, b: Int, c: Int) = abs(cross(h[a], h[b], h[c])) / 2
        for (i in 0 until n) for (k in i + 2 until n) {
            var bj = -1; var ba = -1.0
            for (j in i + 1 until k) { val a = tri(i, j, k); if (a > ba) { ba = a; bj = j } }
            var bl = -1; var bb = -1.0
            for (l in k + 1 until n + i) {
                val L = l % n
                if (L == i) continue
                val a = tri(k, L, i)
                if (a > bb) { bb = a; bl = L }
            }
            if (bj < 0 || bl < 0) continue
            if (ba + bb > best) { best = ba + bb; bq = intArrayOf(i, bj, k, bl) }
        }
        return bq?.map { h[it].copyOf() }
    }

    /** Orders 4 points as TL, TR, BR, BL. */
    fun orderQuad(q: List<Pt>): List<Pt> {
        val cx = q.sumOf { it[0] } / 4
        val cy = q.sumOf { it[1] } / 4
        val s = q.sortedBy { atan2(it[1] - cy, it[0] - cx) }
        var k = 0
        var m = Double.POSITIVE_INFINITY
        for (i in 0 until 4) { val v = s[i][0] + s[i][1]; if (v < m) { m = v; k = i } }
        return (0 until 4).map { s[(k + it) % 4] }
    }

    fun fitLine(pts: List<Pt>): Line2 {
        var mx = 0.0; var my = 0.0
        for (p in pts) { mx += p[0]; my += p[1] }
        mx /= pts.size; my /= pts.size
        var sxx = 0.0; var syy = 0.0; var sxy = 0.0
        for (p in pts) {
            val dx = p[0] - mx; val dy = p[1] - my
            sxx += dx * dx; syy += dy * dy; sxy += dx * dy
        }
        val th = .5 * atan2(2 * sxy, sxx - syy)
        return Line2(pt(mx, my), pt(cos(th), sin(th)))
    }

    fun intersect(a: Line2, b: Line2): Pt? {
        val det = a.d[0] * b.d[1] - a.d[1] * b.d[0]
        if (abs(det) < 1e-9) return null
        val t = ((b.p[0] - a.p[0]) * b.d[1] - (b.p[1] - a.p[1]) * b.d[0]) / det
        return pt(a.p[0] + a.d[0] * t, a.p[1] + a.d[1] * t)
    }

    fun isConvexQuad(q: List<Pt>): Boolean {
        var s = 0.0
        for (i in 0 until 4) {
            val c = cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4])
            if (abs(c) < 1e-9) return false
            val sg = sign(c)
            if (s == 0.0) s = sg else if (sg != s) return false
        }
        return true
    }

    private fun solve(A: Array<DoubleArray>, b: DoubleArray): DoubleArray? {
        val n = b.size
        for (i in 0 until n) {
            var p = i
            for (r in i + 1 until n) if (abs(A[r][i]) > abs(A[p][i])) p = r
            val tr = A[i]; A[i] = A[p]; A[p] = tr
            val tb = b[i]; b[i] = b[p]; b[p] = tb
            val d = A[i][i]
            if (abs(d) < 1e-12) return null
            for (r in i + 1 until n) {
                val f = A[r][i] / d
                for (c in i until n) A[r][c] -= f * A[i][c]
                b[r] -= f * b[i]
            }
        }
        val x = DoubleArray(n)
        for (i in n - 1 downTo 0) {
            var s = b[i]
            for (c in i + 1 until n) s -= A[i][c] * x[c]
            x[i] = s / A[i][i]
        }
        return x
    }

    /** Homography H (3x3 row-major, h33 = 1) mapping src points to dst points. */
    fun homography(src: List<Pt>, dst: List<Pt>): DoubleArray? {
        val A = ArrayList<DoubleArray>()
        val b = ArrayList<Double>()
        for (i in 0 until 4) {
            val x = src[i][0]; val y = src[i][1]; val u = dst[i][0]; val v = dst[i][1]
            A.add(doubleArrayOf(x, y, 1.0, 0.0, 0.0, 0.0, -u * x, -u * y)); b.add(u)
            A.add(doubleArrayOf(0.0, 0.0, 0.0, x, y, 1.0, -v * x, -v * y)); b.add(v)
        }
        val h = solve(A.toTypedArray(), b.toDoubleArray()) ?: return null
        return h + 1.0
    }

    fun applyH(H: DoubleArray, x: Double, y: Double): Pt {
        val z = H[6] * x + H[7] * y + H[8]
        return pt((H[0] * x + H[1] * y + H[2]) / z, (H[3] * x + H[4] * y + H[5]) / z)
    }

    /**
     * True width/height of a rectangle seen in perspective (pinhole camera, principal point at the image
     * centre, unknown focal length; Zhang & He, "Whiteboard scanning"). null when the view is nearly frontal.
     */
    fun rectAspect(q: List<Pt>, iw: Int, ih: Int): Double? {
        val c = pt(iw / 2.0, ih / 2.0)
        val m = listOf(q[0], q[1], q[3], q[2]).map { doubleArrayOf(it[0] - c[0], it[1] - c[1], 1.0) }
        fun X(a: DoubleArray, b: DoubleArray) = doubleArrayOf(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
        fun D(a: DoubleArray, b: DoubleArray) = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
        val k2 = D(X(m[0], m[3]), m[2]) / D(X(m[1], m[3]), m[2])
        val k3 = D(X(m[0], m[3]), m[1]) / D(X(m[2], m[3]), m[1])
        val n2 = doubleArrayOf(k2 * m[1][0] - m[0][0], k2 * m[1][1] - m[0][1], k2 - 1)
        val n3 = doubleArrayOf(k3 * m[2][0] - m[0][0], k3 * m[2][1] - m[0][1], k3 - 1)
        if (abs(n2[2]) < 1e-4 || abs(n3[2]) < 1e-4) return null
        val f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2])
        val diag = hypot(iw.toDouble(), ih.toDouble())
        if (!(f2 > diag * diag * .09 && f2 < diag * diag * 25)) return null
        val r = sqrt((n2[0] * n2[0] + n2[1] * n2[1] + f2 * n2[2] * n2[2]) / (n3[0] * n3[0] + n3[1] * n3[1] + f2 * n3[2] * n3[2]))
        return if (r.isFinite() && r > .1 && r < 10) r else null
    }

    class OutSize(val w: Int, val h: Int, val paper: Double?)

    /** Output size (long side <= limit) for a quad in pixel coordinates. aspect: auto | free | a4 | letter | legal. */
    fun quadSize(q: List<Pt>, aspect: String, limit: Int, iw: Int, ih: Int): OutSize {
        var W = max(dist(q[0], q[1]), dist(q[3], q[2]))
        var H = max(dist(q[0], q[3]), dist(q[1], q[2]))
        if (iw > 0 && ih > 0) {
            val wr = rectAspect(q, iw, ih)
            if (wr != null) { val area = W * H; W = sqrt(area * wr); H = W / wr }
        }
        val r = H / W
        val land = r < 1
        val rr = if (land) 1 / r else r
        var target: Double? = null
        if (PAPER.containsKey(aspect)) target = PAPER[aspect]
        else if (aspect == "card") target = CARD_RATIO
        else if (aspect != "free") {
            for (v in PAPER.values) if (abs(rr - v) / v < .045) { target = v; break }
        }
        if (target != null) {
            val area = W * H
            if (land) { H = sqrt(area / target); W = H * target } else { W = sqrt(area / target); H = W * target }
        }
        val (w, h) = Raster2.fitLimit(W, H, limit)
        return OutSize(w, h, target)
    }

    /** Perspective rectification of the quad q (pixel coordinates, TL TR BR BL) to a W x H image. */
    fun warpPerspective(im: Raster, q: List<Pt>, W: Int, H: Int): Raster {
        val qa = polyArea(q)
        val ratio = sqrt(qa / (W.toDouble() * H))
        var src = im
        var sc = 1.0
        if (ratio > 1.8) {
            sc = 1.3 / ratio
            src = Raster2.resize(im, im.width * sc, im.height * sc)
            sc = src.width.toDouble() / im.width
        }
        val qs = q.map { pt(it[0] * sc, it[1] * sc) }
        val Hm = homography(listOf(pt(0.0, 0.0), pt(W.toDouble(), 0.0), pt(W.toDouble(), H.toDouble()), pt(0.0, H.toDouble())), qs)
            ?: throw IllegalArgumentException("Khung giấy không hợp lệ")
        val sw = src.width
        val sh = src.height
        val s = src.px
        val o = IntArray(W * H)
        for (y in 0 until H) {
            val yy = y + .5
            for (x in 0 until W) {
                val xx = x + .5
                val z = Hm[6] * xx + Hm[7] * yy + Hm[8]
                var fx = ((Hm[0] * xx + Hm[1] * yy + Hm[2]) / z - .5).toFloat()
                var fy = ((Hm[3] * xx + Hm[4] * yy + Hm[5]) / z - .5).toFloat()
                val k = y * W + x
                if (fx < -1 || fy < -1 || fx > sw || fy > sh) { o[k] = Raster.WHITE; continue }
                fx = clamp(fx, 0f, (sw - 1).toFloat()); fy = clamp(fy, 0f, (sh - 1).toFloat())
                val x0 = fx.toInt(); val y0 = fy.toInt()
                val x1 = min(sw - 1, x0 + 1); val y1 = min(sh - 1, y0 + 1)
                val tx = fx - x0; val ty = fy - y0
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
}
