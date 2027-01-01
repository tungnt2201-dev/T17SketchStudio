package vn.t17.scan.core

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/** Paper background map at low resolution: one plane per channel plus the mean paper colour. */
class Background(val w: Int, val h: Int, val ch: Array<FloatArray>, val paper: FloatArray, val content: Double)

/**
 * Illumination flattening and ink enhancement (port of scan-core.js "illumination", "enhancement",
 * "deskew" sections, v1.0.0).
 */
object Enhance {
    /**
     * Paper background: per-channel closing (removes ink thinner than the radius) + blur, at low resolution.
     * Areas far darker than the surrounding paper (photos, solid fills) are treated as content: their
     * background is interpolated from the paper around them instead of being flattened to white.
     */
    fun backgroundMap(im: Raster, size: Int = 560, radius: Double = .014, guard: Double = .6): Background {
        val (w, h) = Raster2.fitLimit(im.width, im.height, size)
        val sm = Raster2.resize(im, w, h)
        val n = w * h
        val r = max(2, (max(w, h) * radius).roundToInt())
        val ch = Array(3) { c ->
            val f = Raster2.channel(sm, c)
            Planes.min(Planes.max(f, w, h, r), w, h, r)
        }
        val Lb = FloatArray(n) { .299f * ch[0][it] + .587f * ch[1][it] + .114f * ch[2][it] }
        val er = max(r * 4, (max(w, h) * .1).roundToInt())
        val env = Planes.gauss(Planes.max(Lb, w, h, er), w, h, (r * 3).toDouble())
        val valid = FloatArray(n)
        var bad = 0
        for (i in 0 until n) {
            valid[i] = if (Lb[i] >= guard * env[i]) 1f else 0f
            if (valid[i] == 0f) bad++
        }
        if (bad > 0) {
            val R = r * 5
            val vb = Planes.boxBlur(valid, w, h, R)
            for (c in 0 until 3) {
                val f = ch[c]
                val m = FloatArray(n) { f[it] * valid[it] }
                val mb = Planes.boxBlur(m, w, h, R)
                var gs = 0.0; var gn = 0
                for (i in 0 until n) if (valid[i] != 0f) { gs += f[i]; gn++ }
                val g = if (gn > 0) (gs / gn).toFloat() else 255f
                for (i in 0 until n) if (valid[i] == 0f) f[i] = if (vb[i] > .02f) mb[i] / vb[i] else g
            }
        }
        for (c in 0 until 3) ch[c] = Planes.gauss(ch[c], w, h, r.toDouble())
        val paper = DoubleArray(3)
        var pn = 0
        var i = 0
        while (i < n) {
            if (valid[i] != 0f) { paper[0] += ch[0][i]; paper[1] += ch[1][i]; paper[2] += ch[2][i]; pn++ }
            i += 2
        }
        val pp = FloatArray(3) { if (pn > 0) (paper[it] / pn).toFloat() else 255f }
        return Background(w, h, ch, pp, bad.toDouble() / n)
    }

    /** Divides the image by its paper background. strength 0..1; keepTint keeps the mean paper colour. */
    fun flatten(im: Raster, bg: Background, strength: Double, keepTint: Boolean): Raster {
        val W = im.width; val H = im.height
        val s = im.px
        val o = IntArray(W * H)
        val bw = bg.w; val bh = bg.h
        val sx = bw.toFloat() / W; val sy = bh.toFloat() / H
        val st = clamp(strength, 0.0, 1.0).toFloat()
        val tgt = if (keepTint) bg.paper else floatArrayOf(255f, 255f, 255f)
        val v = FloatArray(3)
        for (y in 0 until H) {
            var fy = (y + .5f) * sy - .5f
            if (fy < 0) fy = 0f
            val y0 = min(bh - 1, fy.toInt()); val y1 = min(bh - 1, y0 + 1); val ty = fy - y0
            for (x in 0 until W) {
                var fx = (x + .5f) * sx - .5f
                if (fx < 0) fx = 0f
                val x0 = min(bw - 1, fx.toInt()); val x1 = min(bw - 1, x0 + 1); val tx = fx - x0
                val k = y * W + x
                val p = s[k]
                for (c in 0 until 3) {
                    val f = bg.ch[c]
                    val a = f[y0 * bw + x0]; val b = f[y0 * bw + x1]; val e = f[y1 * bw + x0]; val g = f[y1 * bw + x1]
                    val vv = (a + (b - a) * tx) * (1 - ty) + (e + (g - e) * tx) * ty
                    val bgv = max(8f, vv * st + bg.paper[c] * (1 - st))
                    val sv = when (c) { 0 -> red(p); 1 -> green(p); else -> blue(p) }
                    v[c] = sv / bgv * tgt[c]
                }
                o[k] = argbF(v[0], v[1], v[2])
            }
        }
        return Raster(W, H, o)
    }

    fun edgeAwareSmooth(im: Raster, amount: Double): Raster {
        if (amount <= 0) return im
        val w = im.width; val h = im.height; val s = im.px; val n = w * h
        val L = Raster2.toGray(im)
        val Lb = Planes.boxBlur(L, w, h, 1)
        val planes = Array(3) { Planes.boxBlur(Raster2.channel(im, it), w, h, 1) }
        val o = s.copyOf()
        for (i in 0 until n) {
            val e = abs(L[i] - Lb[i])
            val k = (amount * clamp(1 - e / 18.0, 0.0, 1.0)).toFloat()
            if (k <= 0) continue
            val p = s[i]
            val r = red(p); val g = green(p); val b = blue(p)
            o[i] = argbF(r + (planes[0][i] - r) * k, g + (planes[1][i] - g) * k, b + (planes[2][i] - b) * k)
        }
        return Raster(w, h, o)
    }

    fun unsharp(im: Raster, amount: Double, radius: Double = 1.5): Raster {
        if (amount <= 0) return im
        val w = im.width; val h = im.height; val s = im.px; val n = w * h
        val L = Raster2.toGray(im)
        val Lb = Planes.gauss(L, w, h, radius)
        val o = s.copyOf()
        val a = (amount * 1.6).toFloat()
        for (i in 0 until n) {
            val dl = (L[i] - Lb[i]) * a
            if (dl == 0f) continue
            val p = s[i]
            o[i] = argbF(red(p) + dl, green(p) + dl, blue(p) + dl)
        }
        return Raster(w, h, o)
    }

    class Levels(val image: Raster, val ink: FloatArray)

    /** Paper whitening + ink strengthening on a flattened image. Keeps hue (each channel's distance from white is scaled). */
    fun inkLevels(im: Raster, clean: Double, boost: Double, sat: Double): Levels {
        val w = im.width; val h = im.height; val s = im.px; val n = w * h
        val o = IntArray(n)
        val tW = .02 + .2 * clamp(clean, 0.0, 1.0)
        val bp = .18 * clamp(boost, 0.0, 1.0)
        val gam = 1 / (1 + 1.6 * clamp(boost, 0.0, 1.0))
        val ink = FloatArray(n)
        val den = max(.05, 1 - tW - bp)
        for (i in 0 until n) {
            val p = s[i]
            val r = red(p).toDouble(); val g = green(p).toDouble(); val b = blue(p).toDouble()
            val L = .299 * r + .587 * g + .114 * b
            val dk = 1 - L / 255
            var dn = (dk - tW) / den
            dn = if (dn <= 0) 0.0 else if (dn >= 1) 1.0 else dn.pow(gam)
            ink[i] = dn.toFloat()
            if (dk <= .002) { o[i] = Raster.WHITE; continue }
            val k = dn / dk
            val Ln = 255 * (1 - dn)
            var R = 255 - (255 - r) * k; var G = 255 - (255 - g) * k; var B = 255 - (255 - b) * k
            val Lm = .299 * R + .587 * G + .114 * B
            R = Ln + (R - Lm) * sat; G = Ln + (G - Lm) * sat; B = Ln + (B - Lm) * sat
            o[i] = argb(c8(R), c8(G), c8(B))
        }
        return Levels(Raster(w, h, o), ink)
    }

    /** Sauvola adaptive binarisation: 1 = ink. */
    fun sauvola(L: FloatArray, w: Int, h: Int, win: Int, k: Double): ByteArray {
        val W = w + 1
        val I = DoubleArray(W * (h + 1))
        val I2 = DoubleArray(W * (h + 1))
        val o = ByteArray(w * h)
        for (y in 0 until h) {
            var s = 0.0; var s2 = 0.0
            for (x in 0 until w) {
                val v = L[y * w + x].toDouble()
                s += v; s2 += v * v
                I[(y + 1) * W + x + 1] = I[y * W + x + 1] + s
                I2[(y + 1) * W + x + 1] = I2[y * W + x + 1] + s2
            }
        }
        val r = win shr 1
        for (y in 0 until h) {
            val y0 = max(0, y - r); val y1 = min(h, y + r + 1)
            for (x in 0 until w) {
                val x0 = max(0, x - r); val x1 = min(w, x + r + 1)
                val N = ((x1 - x0) * (y1 - y0)).toDouble()
                val S = I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]
                val S2 = I2[y1 * W + x1] - I2[y0 * W + x1] - I2[y1 * W + x0] + I2[y0 * W + x0]
                val m = S / N
                val sd = sqrt(max(0.0, S2 / N - m * m))
                o[y * w + x] = if (L[y * w + x] < m * (1 + k * (sd / 128 - 1))) 1 else 0
            }
        }
        return o
    }

    /**
     * Removes small isolated ink specks (dust, noise, paper fibres) but keeps i/j dots, periods and
     * Vietnamese diacritics, which sit right next to a letter. Modifies [im] in place; returns the count.
     */
    fun despeckle(im: Raster, ink: FloatArray, amount: Double, protect: ByteArray?): Int {
        if (amount <= 0) return 0
        val w = im.width; val h = im.height; val n = w * h
        val m = ByteArray(n) { if (ink[it] > .22f) 1 else 0 }
        val cc = components4(m, w, h)
        val labels = cc.labels
        val base = max(w, h) * .0032
        val amin = base * base * (.4 + 1.6 * amount)
        val s = im.px
        var removed = 0
        val kill = BooleanArray(cc.comps.size + 1)
        val big = FloatArray(n)
        var anyBig = false
        for (c in cc.comps) if (c.area > amin * 1.5) {
            anyBig = true
            for (y in c.y0..c.y1) for (x in c.x0..c.x1) { val i = y * w + x; if (labels[i] == c.id) big[i] = 1f }
        }
        val near = if (anyBig) Planes.max(big, w, h, max(3, (max(w, h) * .011).roundToInt())) else big
        for (c in cc.comps) {
            if (c.area > amin) continue
            val cx = jsRound(c.sx / c.area); val cy = jsRound(c.sy / c.area)
            if (near[cy * w + cx] > 0) continue
            var sum = 0.0
            for (y in c.y0..c.y1) for (x in c.x0..c.x1) { val i = y * w + x; if (labels[i] == c.id) sum += ink[i] }
            val mean = sum / c.area
            val tiny = c.area < amin * .25
            if (tiny || mean < .45 + .25 * (1 - amount)) { kill[c.id] = true; removed++ }
        }
        if (removed == 0) return 0
        for (i in 0 until n) {
            val l = labels[i]
            if (l != 0 && kill[l] && !(protect != null && protect[i].toInt() != 0)) { s[i] = Raster.WHITE; ink[i] = 0f }
        }
        return removed
    }

    /**
     * Projection-profile search: the rotation that makes text lines / ruled lines most horizontal gives the
     * most "peaky" row histogram. Returns degrees to rotate (clockwise positive in image coordinates).
     */
    fun estimateSkew(im: Raster, range: Double = 8.0): Double {
        val (w, h) = Raster2.fitLimit(im.width, im.height, 900)
        val sm = Raster2.resize(im, w, h)
        val L = Raster2.toGray(sm)
        val bg = Planes.gauss(Planes.max(L, w, h, 6), w, h, 6.0)
        var cnt = 0
        for (y in 2 until h - 2) for (x in 2 until w - 2) { val i = y * w + x; if (L[i] < bg[i] * .78f) cnt++ }
        if (cnt < 100) return 0.0
        val pts = FloatArray(cnt * 2)
        var k = 0
        for (y in 2 until h - 2) for (x in 2 until w - 2) {
            val i = y * w + x
            if (L[i] < bg[i] * .78f) { pts[k++] = x - w / 2f; pts[k++] = y - h / 2f }
        }
        val step = max(1, pts.size / 2 / 60000) * 2
        val H2 = ceil(hypot(w.toDouble(), h.toDouble())).toInt() + 4
        val hist = FloatArray(H2)
        fun score(a: Double): Double {
            val r = a * Math.PI / 180
            val c = cos(r).toFloat(); val s = sin(r).toFloat()
            hist.fill(0f)
            var i = 0
            while (i < pts.size) {
                val yy = -s * pts[i] + c * pts[i + 1] + H2 / 2f
                hist[yy.toInt()]++
                i += step
            }
            var e = 0.0
            for (j in 1 until H2) { val d = (hist[j] - hist[j - 1]).toDouble(); e += d * d }
            return e
        }
        var best = 0.0; var bs = -1.0
        var a = -range
        while (a <= range + 1e-9) { val v = score(a); if (v > bs) { bs = v; best = a }; a += .5 }
        a = best - .5
        while (a <= best + .5 + 1e-9) { val v = score(a); if (v > bs) { bs = v; best = a }; a += .1 }
        val flat = score(0.0)
        if (bs < flat * 1.04) return 0.0
        return jsRound(-best * 10) / 10.0
    }
}

/** Math.round of JavaScript (halves go up, also for negative numbers). */
fun jsRound(v: Double): Int = kotlin.math.floor(v + .5).toInt()
