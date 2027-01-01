package vn.t17.scan.core

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Second flattening pass that follows the page's content instead of its paper border: lines of text, staves
 * of music, table rules. After the border-based unrolling (PageCurve) a page can still bend, mostly near the
 * spine of a book, and the bend changes from top to bottom (the border only tells about the top and bottom).
 *
 * The page is cut into narrow vertical strips; in windows down the page, the row-darkness profile of each
 * strip is matched with its neighbour's, which says how far the content moves up or down from one strip to
 * the next. Summed from the middle strip outward that gives, per window, the height of the lines across the
 * page; a smooth polynomial across, interpolated down, becomes a vertical displacement field, and each column
 * is shifted so the lines run straight. Pages without enough lines, or already straight, are left untouched.
 */
object TextCurve {
    class Field(
        /** displacement (px of the full image) on a grid: [gy][gx], gx over the width, gy at [ys] */
        val grid: Array<DoubleArray>, val ys: DoubleArray, val w: Int, val h: Int,
        /** largest |displacement| as a fraction of the height */
        val amount: Double, val quality: Double,
    ) {
        fun at(x: Double, y: Double): Double {
            val gx = grid[0].size
            val fx = (x / (w - 1).coerceAtLeast(1)) * (gx - 1)
            val i0 = fx.toInt().coerceIn(0, gx - 2); val tx = (fx - i0).coerceIn(0.0, 1.0)
            fun row(r: Int) = grid[r][i0] * (1 - tx) + grid[r][i0 + 1] * tx
            if (y <= ys[0]) return row(0)
            if (y >= ys[ys.size - 1]) return row(ys.size - 1)
            var j = 0
            while (j < ys.size - 2 && ys[j + 1] < y) j++
            val ty = (y - ys[j]) / (ys[j + 1] - ys[j])
            return row(j) * (1 - ty) + row(j + 1) * ty
        }
    }

    /** test hook: why a page was left alone */
    @Volatile var log: ((String) -> Unit)? = null
    private const val K = 24      // strips across the page
    private const val M = 14      // windows down the page
    private const val GX = 48     // field grid across

    /** The displacement field, or null when the page has too few lines or they are already straight. */
    fun estimate(im: Raster): Field? {
        // work copy about 900 px wide
        val s = min(1.0, 900.0 / im.width)
        val W = max(64, (im.width * s).roundToInt()); val H = max(64, (im.height * s).roundToInt())
        val g = Raster2.toGray(if (s < 1.0) Raster2.resize(im, W, H) else im)
        val paper = Planes.percentile(g, .6, 3).toDouble().coerceAtLeast(60.0)
        val d = FloatArray(W * H) { (1.0 - g[it] / paper).coerceIn(0.0, 1.0).toFloat() }
        // strip profiles: mean ink of each row, with the slow part (shading) taken away
        val x0 = (W * .03).roundToInt(); val x1 = W - x0
        val sw = (x1 - x0).toDouble() / K
        val prof = Array(K) { k ->
            val a = (x0 + k * sw).roundToInt(); val b = (x0 + (k + 1) * sw).roundToInt()
            val p = DoubleArray(H)
            for (y in 0 until H) { var t = 0.0; for (x in a until b) t += d[y * W + x]; p[y] = t / (b - a) }
            val r = max(4, (H * .012).roundToInt())
            val c = boxBlur(p, 1); val slow = boxBlur(p, r * 3)
            DoubleArray(H) { c[it] - slow[it] }
        }
        // shift between neighbouring strips: lines slope by at most ~1 in 12, the strips are ~W/24 wide
        val maxS = max(2, (sw * .15).roundToInt() + 1)
        val wh = H * 2.0 / (M + 1)
        val centres = DoubleArray(M)
        val disp = Array(M) { DoubleArray(K) }
        val wgt = Array(M) { DoubleArray(K) }
        val energy = DoubleArray(M)
        val kc = K / 2
        for (m in 0 until M) {
            val ya = (m * wh / 2).roundToInt(); val yb = min(H, (ya + wh).roundToInt())
            centres[m] = (ya + yb) / 2.0
            var e = 0.0
            for (k in 0 until K) for (y in ya until yb) e += prof[k][y] * prof[k][y]
            energy[m] = e / (K * (yb - ya))
            // periodic content (staff lines, dense text) must not be matched one line off:
            // keep the search under half the line period of this window
            val ms = min(maxS, max(1, (period(prof, ya, yb, maxS * 3) * .45).toInt()))
            // shifts between neighbours, then summed outward from the middle strip
            val sh = DoubleArray(K); val cw = DoubleArray(K)
            for (k in 1 until K) { val (v, c) = match(prof[k - 1], prof[k], ya + maxS, yb - maxS, ms); sh[k] = v; cw[k] = c }
            log?.invoke("w$m ms $ms corr " + cw.joinToString(" ") { "%.2f".format(it) })
            for (k in 1 until K) { disp[m][k] = sh[k]; wgt[m][k] = cw[k] }
        }
        // samples: the slope of the lines at each strip boundary (shift between neighbours), in windows
        // that have lines in them. Each is used on its own: one bad match does not spoil the rest of the row.
        val eMed = energy.sorted()[M / 2]
        val sx = ArrayList<Double>(); val sy = ArrayList<Double>(); val sv = ArrayList<Double>(); val sw2 = ArrayList<Double>()
        var windows = 0
        for (m in 0 until M) {
            if (energy[m] < max(1e-5, eMed * .25)) continue
            val good = (1 until K).filter { wgt[m][it] >= .5 }
            if (good.size < (K - 1) * .5) continue
            windows++
            for (k in good) { sx += (k - kc).toDouble() / K; sy += centres[m] / H - .5; sv += disp[m][k] * K; sw2 += wgt[m][k] }
        }
        log?.invoke("windows $windows samples ${sx.size}")
        if (windows < 5) return null
        // one smooth surface for the whole page: D = sum over (x^1..3) x (1, y, y^2), D = 0 on the middle strip,
        // fitted to its slope. Robust: samples far off (a figure, a title, a failed match) are dropped.
        val n = sx.size
        val keep = BooleanArray(n) { true }
        var coef: DoubleArray? = null
        var rms = 0.0
        repeat(4) {
            val c = fitSlope(sx, sy, sv, sw2, keep) ?: return null
            coef = c
            var e2 = 0.0; var wn = 0.0
            for (i in 0 until n) if (keep[i]) { val r = sv[i] - slope(c, sx[i], sy[i]); e2 += sw2[i] * r * r; wn += sw2[i] }
            rms = sqrt(e2 / max(wn, 1e-9))
            val lim = max(.5 * K * .3, 2.5 * rms)
            for (i in 0 until n) keep[i] = abs(sv[i] - slope(c, sx[i], sy[i])) <= lim
        }
        val c = coef ?: return null
        val c0 = c
        val inliers = keep.count { it }.toDouble() / n
        // share of the slope energy the surface explains (about 0 on a flat page, where slopes are noise)
        var ss0 = 0.0; var ssr = 0.0
        for (i in 0 until n) if (keep[i]) { ss0 += sw2[i] * sv[i] * sv[i]; val r = sv[i] - slope(c0, sx[i], sy[i]); ssr += sw2[i] * r * r }
        val explained = if (ss0 <= 0) 0.0 else 1 - ssr / ss0
        // amount over the page area covered by the samples
        val yLo = sy.minOrNull() ?: 0.0; val yHi = sy.maxOrNull() ?: 0.0
        var amountW = 0.0
        for (a in 0..10) for (b in 0..10) amountW = max(amountW, abs(surface(c, -.5 + a * .1, yLo + (yHi - yLo) * b / 10.0)))
        val quality = inliers
        // a real bend is gentle and explains most of the page; clutter on the page (a pen, a cable) does not
        log?.invoke("amount ${amountW / H} rms $rms inliers $inliers explained $explained span ${yHi - yLo} windows $windows")
        if (amountW < H * .007 || amountW > H * .04 || explained < .75 || inliers < .75 || yHi - yLo < .7 || windows < 10) return null
        // field grid (full-size pixels); outside the sampled rows the surface is held at its last value
        val GY = 16
        val ys = DoubleArray(GY) { (yLo + (yHi - yLo) * it / (GY - 1) + .5) * im.height }
        val grid = Array(GY) { r ->
            val v = yLo + (yHi - yLo) * r / (GY - 1)
            DoubleArray(GX) { i ->
                val x = (i.toDouble() / (GX - 1)) * W
                val u = ((x - x0) / sw - kc + .5) / K
                surface(c, u, v) / s
            }
        }
        for (row in grid) { val mid = row[GX / 2]; for (i in row.indices) row[i] -= mid }
        // lines never slope by more than about 1 in 5 after the border unrolling
        val step = im.width.toDouble() / (GX - 1)
        for (row in grid) for (i in 1 until GX) {
            val u = (((i - .5) / (GX - 1) * W - x0) / sw - kc) / K
            if (abs(u) < .45 && abs(row[i] - row[i - 1]) > step * .2) { log?.invoke("too steep at u=$u"); return null }
        }
        var amount = 0.0
        for (row in grid) for (v in row) amount = max(amount, abs(v))
        return Field(grid, ys, im.width, im.height, amount / im.height, quality)
    }

    private fun surface(c: DoubleArray, u: Double, v: Double): Double {
        var t = 0.0
        var up = u
        for (p in 0 until 3) { t += up * (c[p * 3] + v * (c[p * 3 + 1] + v * c[p * 3 + 2])); up *= u }
        return t
    }

    /** d(surface)/du */
    private fun slope(c: DoubleArray, u: Double, v: Double): Double {
        var t = 0.0
        var up = 1.0
        for (p in 0 until 3) { t += (p + 1) * up * (c[p * 3] + v * (c[p * 3 + 1] + v * c[p * 3 + 2])); up *= u }
        return t
    }

    private fun fitSlope(x: List<Double>, y: List<Double>, z: List<Double>, w: List<Double>, keep: BooleanArray): DoubleArray? {
        val n = 9
        val a = Array(n) { DoubleArray(n + 1) }
        val f = DoubleArray(n)
        for (i in x.indices) {
            if (!keep[i]) continue
            var up = 1.0
            for (p in 0 until 3) { val g = (p + 1) * up; f[p * 3] = g; f[p * 3 + 1] = g * y[i]; f[p * 3 + 2] = g * y[i] * y[i]; up *= x[i] }
            for (r in 0 until n) { for (cc in 0 until n) a[r][cc] += w[i] * f[r] * f[cc]; a[r][n] += w[i] * f[r] * z[i] }
        }
        return solve(a)
    }

    private fun fitSurface(x: List<Double>, y: List<Double>, z: List<Double>, w: List<Double>, keep: BooleanArray): DoubleArray? {
        val n = 9
        val a = Array(n) { DoubleArray(n + 1) }
        val f = DoubleArray(n)
        for (i in x.indices) {
            if (!keep[i]) continue
            var up = x[i]
            for (p in 0 until 3) { f[p * 3] = up; f[p * 3 + 1] = up * y[i]; f[p * 3 + 2] = up * y[i] * y[i]; up *= x[i] }
            for (r in 0 until n) { for (cc in 0 until n) a[r][cc] += w[i] * f[r] * f[cc]; a[r][n] += w[i] * f[r] * z[i] }
        }
        return solve(a)
    }

    private fun solve(a: Array<DoubleArray>): DoubleArray? {
        val n = a.size
        for (r in 0 until n) a[r][r] += 1e-6
        for (c in 0 until n) {
            var p = c
            for (r in c + 1 until n) if (abs(a[r][c]) > abs(a[p][c])) p = r
            if (abs(a[p][c]) < 1e-12) return null
            val t = a[c]; a[c] = a[p]; a[p] = t
            for (r in 0 until n) if (r != c) { val f = a[r][c] / a[c][c]; for (k in c..n) a[r][k] -= f * a[c][k] }
        }
        return DoubleArray(n) { a[it][n] / a[it][it] }
    }

    /** Each column shifted by the field so the content lines run straight (bilinear, edges in white). */
    fun warp(im: Raster, f: Field): Raster {
        val w = im.width; val h = im.height
        val out = IntArray(w * h)
        val col = DoubleArray(w)
        for (y in 0 until h) {
            for (x in 0 until w) col[x] = f.at(x.toDouble(), y.toDouble())
            for (x in 0 until w) {
                val sy = y + col[x]
                val y0 = kotlin.math.floor(sy).toInt(); val t = sy - y0
                out[y * w + x] = when {
                    y0 < 0 || y0 >= h - 1 -> im.px[(y0.coerceIn(0, h - 1)) * w + x]
                    else -> mix(im.px[y0 * w + x], im.px[(y0 + 1) * w + x], t)
                }
            }
        }
        return Raster(w, h, out)
    }

    private fun mix(a: Int, b: Int, t: Double): Int {
        fun ch(s: Int) = (((a shr s) and 255) * (1 - t) + ((b shr s) and 255) * t).roundToInt()
        return argb(ch(16), ch(8), ch(0))
    }

    /** Best shift of [b] against [a] (b[y+s] ~ a[y]) over rows ya..yb, with its normalised correlation. */
    private fun match(a: DoubleArray, b: DoubleArray, ya: Int, yb: Int, maxS: Int): Pair<Double, Double> {
        if (yb - ya < 8) return Pair(0.0, 0.0)
        var aa = 0.0
        for (y in ya until yb) aa += a[y] * a[y]
        val cs = DoubleArray(2 * maxS + 1)
        for (si in -maxS..maxS) {
            var ab = 0.0; var bb = 0.0
            for (y in ya until yb) { val v = b[y + si]; ab += a[y] * v; bb += v * v }
            cs[si + maxS] = if (aa <= 0 || bb <= 0) 0.0 else ab / sqrt(aa * bb)
        }
        var bi = maxS
        for (i in cs.indices) if (cs[i] > cs[bi]) bi = i
        var off = 0.0
        if (bi > 0 && bi < cs.size - 1) {
            val den = cs[bi - 1] - 2 * cs[bi] + cs[bi + 1]
            if (den < 0) off = (.5 * (cs[bi - 1] - cs[bi + 1]) / den).coerceIn(-.5, .5)
        }
        // a peak at the end of the search range is not trusted
        val c = if (bi == 0 || bi == cs.size - 1) 0.0 else cs[bi]
        return Pair(bi - maxS + off, c)
    }

    /** Smallest repeat distance of the summed profile in ya..yb (first autocorrelation peak), or a large value. */
    private fun period(prof: Array<DoubleArray>, ya: Int, yb: Int, maxLag: Int): Double {
        val n = yb - ya
        if (n < 16) return 1e9
        val p = DoubleArray(n) { i -> prof.sumOf { it[ya + i] } }
        var e = 0.0
        for (v in p) e += v * v
        if (e <= 0) return 1e9
        val ac = DoubleArray(maxLag + 2)
        for (lag in 1..min(maxLag + 1, n - 1)) { var t = 0.0; for (i in 0 until n - lag) t += p[i] * p[i + lag]; ac[lag] = t / e }
        for (lag in 2..min(maxLag, n - 2)) if (ac[lag] > .25 && ac[lag] >= ac[lag - 1] && ac[lag] >= ac[lag + 1]) return lag.toDouble()
        return 1e9
    }

    private fun boxBlur(p: DoubleArray, r: Int): DoubleArray {
        val n = p.size
        val pre = DoubleArray(n + 1)
        for (i in 0 until n) pre[i + 1] = pre[i] + p[i]
        return DoubleArray(n) { val a = max(0, it - r); val b = min(n, it + r + 1); (pre[b] - pre[a]) / (b - a) }
    }
}
