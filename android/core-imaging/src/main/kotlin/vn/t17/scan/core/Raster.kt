package vn.t17.scan.core

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * An RGB image held as packed ARGB ints (the same layout as android.graphics.Bitmap.getPixels),
 * alpha is always 255. Every step of the scan pipeline reads one image and writes a new one: the
 * original photo is never modified.
 *
 * Port of the buffer helpers of T17 Smart Scan core (scan/scan-core.js, v1.0.0).
 */
class Raster(val width: Int, val height: Int, val px: IntArray = IntArray(width * height) { WHITE }) {
    init {
        require(width > 0 && height > 0) { "empty image" }
        require(px.size == width * height) { "pixel buffer size" }
    }

    fun copy() = Raster(width, height, px.copyOf())
    val size get() = width * height

    companion object {
        const val WHITE = -0x1 // 0xFFFFFFFF
        fun filled(w: Int, h: Int, r: Int, g: Int, b: Int) = Raster(w, h, IntArray(w * h) { argb(r, g, b) })
    }
}

@Suppress("NOTHING_TO_INLINE")
inline fun argb(r: Int, g: Int, b: Int): Int = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
@Suppress("NOTHING_TO_INLINE")
inline fun red(p: Int) = (p shr 16) and 0xFF
@Suppress("NOTHING_TO_INLINE")
inline fun green(p: Int) = (p shr 8) and 0xFF
@Suppress("NOTHING_TO_INLINE")
inline fun blue(p: Int) = p and 0xFF
@Suppress("NOTHING_TO_INLINE")
inline fun luma(p: Int): Float = .299f * red(p) + .587f * green(p) + .114f * blue(p)

/** Same as writing to a Uint8ClampedArray: clamp to 0..255 and round. */
@Suppress("NOTHING_TO_INLINE")
inline fun c8(v: Float): Int = if (v <= 0f) 0 else if (v >= 255f) 255 else (v + .5f).toInt()
@Suppress("NOTHING_TO_INLINE")
inline fun c8(v: Double): Int = if (v <= 0.0) 0 else if (v >= 255.0) 255 else (v + .5).toInt()
@Suppress("NOTHING_TO_INLINE")
inline fun argbF(r: Float, g: Float, b: Float) = argb(c8(r), c8(g), c8(b))

fun clamp(v: Int, a: Int, b: Int) = if (v < a) a else if (v > b) b else v
fun clamp(v: Float, a: Float, b: Float) = if (v < a) a else if (v > b) b else v
fun clamp(v: Double, a: Double, b: Double) = if (v < a) a else if (v > b) b else v

object Raster2 {
    fun toGray(im: Raster): FloatArray = FloatArray(im.size) { luma(im.px[it]) }

    fun halve(im: Raster): Raster {
        val w = im.width shr 1
        val h = im.height shr 1
        val W = im.width
        val s = im.px
        val o = IntArray(w * h)
        for (y in 0 until h) for (x in 0 until w) {
            val a = (2 * y) * W + 2 * x
            val b = a + W
            val p0 = s[a]; val p1 = s[a + 1]; val p2 = s[b]; val p3 = s[b + 1]
            o[y * w + x] = argb(
                (red(p0) + red(p1) + red(p2) + red(p3) + 2) shr 2,
                (green(p0) + green(p1) + green(p2) + green(p3) + 2) shr 2,
                (blue(p0) + blue(p1) + blue(p2) + blue(p3) + 2) shr 2,
            )
        }
        return Raster(w, h, o)
    }

    fun bilinearResize(im: Raster, w: Int, h: Int): Raster {
        val W = im.width
        val H = im.height
        val s = im.px
        val o = IntArray(w * h)
        val sx = W.toFloat() / w
        val sy = H.toFloat() / h
        for (y in 0 until h) {
            var fy = (y + .5f) * sy - .5f
            if (fy < 0) fy = 0f
            val y0 = min(H - 1, fy.toInt())
            val y1 = min(H - 1, y0 + 1)
            val ty = fy - y0
            for (x in 0 until w) {
                var fx = (x + .5f) * sx - .5f
                if (fx < 0) fx = 0f
                val x0 = min(W - 1, fx.toInt())
                val x1 = min(W - 1, x0 + 1)
                val tx = fx - x0
                val a = s[y0 * W + x0]; val b = s[y0 * W + x1]; val c = s[y1 * W + x0]; val e = s[y1 * W + x1]
                o[y * w + x] = argbF(
                    lerp2(red(a), red(b), red(c), red(e), tx, ty),
                    lerp2(green(a), green(b), green(c), green(e), tx, ty),
                    lerp2(blue(a), blue(b), blue(c), blue(e), tx, ty),
                )
            }
        }
        return Raster(w, h, o)
    }

    @Suppress("NOTHING_TO_INLINE")
    inline fun lerp2(a: Int, b: Int, c: Int, e: Int, tx: Float, ty: Float): Float {
        val top = a + (b - a) * tx
        val bot = c + (e - c) * tx
        return top + (bot - top) * ty
    }

    /** Downscale by repeated 2x averaging (no aliasing) then bilinear for the remainder. */
    fun resize(im: Raster, w0: Number, h0: Number): Raster {
        val w = max(1, w0.toDouble().roundToInt())
        val h = max(1, h0.toDouble().roundToInt())
        if (w == im.width && h == im.height) return im.copy()
        var cur = im
        while (cur.width >= w * 2 && cur.height >= h * 2 && cur.width > 1 && cur.height > 1) cur = halve(cur)
        return bilinearResize(cur, w, h)
    }

    /** [w, h] with the long side at most [limit] (0 = no limit), and the scale used. */
    fun fitLimit(w: Int, h: Int, limit: Int): Triple<Int, Int, Double> {
        val s = if (limit > 0) min(1.0, limit.toDouble() / max(w, h)) else 1.0
        return Triple(max(1, (w * s).roundToInt()), max(1, (h * s).roundToInt()), s)
    }

    fun fitLimit(w: Double, h: Double, limit: Int): Triple<Int, Int, Double> {
        val s = if (limit > 0) min(1.0, limit / max(w, h)) else 1.0
        return Triple(max(1, (w * s).roundToInt()), max(1, (h * s).roundToInt()), s)
    }

    fun rotate90(im: Raster, k0: Int): Raster {
        val k = ((k0 % 4) + 4) % 4
        if (k == 0) return im
        val w = im.width
        val h = im.height
        val W = if (k == 2) w else h
        val H = if (k == 2) h else w
        val s = im.px
        val o = IntArray(w * h)
        for (y in 0 until h) for (x in 0 until w) {
            val X: Int
            val Y: Int
            when (k) {
                1 -> { X = h - 1 - y; Y = x }
                2 -> { X = w - 1 - x; Y = h - 1 - y }
                else -> { X = y; Y = w - 1 - x }
            }
            o[Y * W + X] = s[y * w + x]
        }
        return Raster(W, H, o)
    }

    /** Rotation by a small angle around the centre (degrees, clockwise positive in image coordinates). */
    fun rotateSmall(im: Raster, deg: Double, fill: Int = Raster.WHITE): Raster {
        if (abs(deg) < .01) return im
        val w = im.width
        val h = im.height
        val s = im.px
        val o = IntArray(w * h)
        val a = deg * Math.PI / 180
        val c = Math.cos(a).toFloat()
        val sn = Math.sin(a).toFloat()
        val cx = w / 2f
        val cy = h / 2f
        for (y in 0 until h) {
            val dy = y + .5f - cy
            for (x in 0 until w) {
                val dx = x + .5f - cx
                var fx = c * dx + sn * dy + cx - .5f
                var fy = -sn * dx + c * dy + cy - .5f
                val k = y * w + x
                if (fx < -.5f || fy < -.5f || fx > w - .5f || fy > h - .5f) { o[k] = fill; continue }
                fx = clamp(fx, 0f, (w - 1).toFloat()); fy = clamp(fy, 0f, (h - 1).toFloat())
                val x0 = fx.toInt(); val y0 = fy.toInt()
                val x1 = min(w - 1, x0 + 1); val y1 = min(h - 1, y0 + 1)
                val tx = fx - x0; val ty = fy - y0
                val p = s[y0 * w + x0]; val q = s[y0 * w + x1]; val r = s[y1 * w + x0]; val t = s[y1 * w + x1]
                o[k] = argbF(
                    lerp2(red(p), red(q), red(r), red(t), tx, ty),
                    lerp2(green(p), green(q), green(r), green(t), tx, ty),
                    lerp2(blue(p), blue(q), blue(r), blue(t), tx, ty),
                )
            }
        }
        return Raster(w, h, o)
    }

    /** Crop by a normalised rectangle [x0, y0, x1, y1] (0..1). */
    fun crop(im: Raster, r: DoubleArray): Raster {
        val x0 = clamp((r[0] * im.width).roundToInt(), 0, im.width - 1)
        val y0 = clamp((r[1] * im.height).roundToInt(), 0, im.height - 1)
        val x1 = clamp((r[2] * im.width).roundToInt(), x0 + 1, im.width)
        val y1 = clamp((r[3] * im.height).roundToInt(), y0 + 1, im.height)
        val w = x1 - x0
        val h = y1 - y0
        val o = IntArray(w * h)
        for (y in 0 until h) System.arraycopy(im.px, (y0 + y) * im.width + x0, o, y * w, w)
        return Raster(w, h, o)
    }

    fun channel(im: Raster, c: Int): FloatArray {
        val sh = when (c) { 0 -> 16; 1 -> 8; else -> 0 }
        return FloatArray(im.size) { ((im.px[it] shr sh) and 0xFF).toFloat() }
    }
}
