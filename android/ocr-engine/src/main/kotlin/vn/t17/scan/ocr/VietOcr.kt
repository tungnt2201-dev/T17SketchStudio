package vn.t17.scan.ocr

import org.json.JSONObject
import vn.t17.scan.core.Raster
import vn.t17.scan.core.clamp
import vn.t17.scan.core.luma
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** vocab.json of a VietOCR pack (vgg_transformer exported to ONNX encoder + decoder). */
class VietOcrVocab(
    val chars: String, val height: Int = 32, val minW: Int = 32, val maxW: Int = 512,
    val sos: Int = 1, val eos: Int = 2, val offset: Int = 4, val maxSteps: Int = 128,
) {
    private val cps: IntArray = chars.codePoints().toArray()
    fun charAt(k: Int): String = if (k in cps.indices) String(Character.toChars(cps[k])) else ""

    companion object {
        fun parse(json: String): VietOcrVocab {
            val o = JSONObject(json)
            return VietOcrVocab(
                o.getString("chars"), o.optInt("height", 32), o.optInt("min_w", 32), o.optInt("max_w", 512),
                o.optInt("sos", 1), o.optInt("eos", 2), o.optInt("offset", 4), o.optInt("max_steps", 128),
            )
        }
    }
}

/** The two networks of a VietOCR model, behind an interface so tests can fake them. */
interface VietOcrSession : AutoCloseable {
    /** img: RGB 0..1, NCHW [1, 3, height, width] -> encoder memory (opaque, released with [release]). */
    fun encode(data: FloatArray, width: Int, height: Int): Any
    /** Probabilities (or logits) of the next token after [seq]. */
    fun step(seq: IntArray, memory: Any): FloatArray
    fun release(memory: Any) {}
}

/**
 * VietOCR line recogniser. Port of vision/vietocr.js 1.0.0 (T17 Sketch Studio): greedy decoding, one
 * decoder call per token; a line wider than the model's window is cut at blank columns into pieces whose
 * texts are joined, so long handwritten lines are not squeezed.
 */
class VietOcr(private val sess: VietOcrSession, private val v: VietOcrVocab) : OcrEngine {
    override val id = "vietocr"

    class Char1(val c: String, val p: Float, val x: Double)
    class LineResult(val text: String, val conf: Double, val chars: List<Char1>, val pieces: Int)

    private fun grayAt(img: Raster) = FloatArray(img.size) { luma(img.px[it]) }

    /** Area-average resample of a grey region [x0, x1) to W x H (box filter when shrinking, bilinear when growing). */
    private fun resample(g: FloatArray, w: Int, h: Int, x0: Int, x1: Int, W: Int, H: Int): FloatArray {
        val out = FloatArray(W * H)
        val sw = x1 - x0
        val sx = sw.toDouble() / W; val sy = h.toDouble() / H
        if (sx < 1 || sy < 1) {
            for (y in 0 until H) {
                val fy = clamp((y + .5) * sy - .5, 0.0, (h - 1).toDouble())
                val ya = floor(fy).toInt(); val yb = min(h - 1, ya + 1); val ty = (fy - ya).toFloat()
                for (x in 0 until W) {
                    val fx = clamp((x + .5) * sx - .5, 0.0, (sw - 1).toDouble())
                    val xa = floor(fx).toInt(); val xb = min(sw - 1, xa + 1); val tx = (fx - xa).toFloat()
                    out[y * W + x] = (g[ya * w + x0 + xa] * (1 - tx) + g[ya * w + x0 + xb] * tx) * (1 - ty) + (g[yb * w + x0 + xa] * (1 - tx) + g[yb * w + x0 + xb] * tx) * ty
                }
            }
            return out
        }
        for (y in 0 until H) {
            val ya = y * sy; val yb = ya + sy
            for (x in 0 until W) {
                val xa = x * sx; val xb = xa + sx
                var s = 0.0; var a = 0.0
                for (yy in floor(ya).toInt() until ceil(yb).toInt()) {
                    val wy = min(yb, yy + 1.0) - max(ya, yy.toDouble())
                    if (wy <= 0 || yy >= h) continue
                    for (xx in floor(xa).toInt() until ceil(xb).toInt()) {
                        val wx = min(xb, xx + 1.0) - max(xa, xx.toDouble())
                        if (wx <= 0) continue
                        val k = wx * wy
                        s += g[yy * w + x0 + min(xx, sw - 1)] * k
                        a += k
                    }
                }
                out[y * W + x] = if (a > 0) (s / a).toFloat() else 255f
            }
        }
        return out
    }

    /** Model input width for a source piece (VietOCR's own rule: keep aspect, round up to 10, clamp). */
    fun inputWidth(sw: Int, h: Int): Int {
        val H = v.height
        val W = ceil((H.toDouble() * sw / h).roundToInt() / 10.0).toInt() * 10
        return clamp(W, v.minW, v.maxW)
    }

    /** Cuts a line into pieces the model can take, at blank columns; nearly empty pieces are skipped. */
    fun pieces(g: FloatArray, w: Int, h: Int): List<IntArray> {
        val H = v.height
        val maxSrc = floor(v.maxW.toDouble() * h / H * .96).toInt()
        val ink = FloatArray(w)
        for (x in 0 until w) { var s = 0f; for (y in 0 until h) s += 255 - g[y * w + x]; ink[x] = s }
        fun blank(x: Int) = ink[x] < h * 6
        var L = 0; var R = w
        while (L < w && blank(L)) L++
        while (R > L && blank(R - 1)) R--
        if (R <= L) return emptyList()
        val pad = (h * .25).roundToInt()
        L = max(0, L - pad); R = min(w, R + pad)
        if (R - L <= maxSrc) return listOf(intArrayOf(L, R))
        val out = ArrayList<IntArray>()
        var a = L
        while (R - a > maxSrc) {
            val want = a + min(maxSrc, ceil((R - a).toDouble() / ceil((R - a).toDouble() / maxSrc)).toInt())
            var best = -1
            var bd = 1e9
            for (x in a + floor(maxSrc * .35).toInt() until min(R, a + maxSrc)) {
                if (!blank(x)) continue
                val d = kotlin.math.abs(x - want) - (if (x > 0 && x < w - 1 && blank(x - 1) && blank(x + 1)) h * .2 else 0.0)
                if (d < bd) { bd = d; best = x }
            }
            if (best < 0) {
                var mi = 1e18
                for (x in a + floor(maxSrc * .5).toInt() until min(R, a + maxSrc)) if (ink[x] < mi) { mi = ink[x].toDouble(); best = x }
            }
            if (best <= a) best = min(R, a + maxSrc)
            out.add(intArrayOf(a, best))
            a = best
        }
        out.add(intArrayOf(a, R))
        return out.filter { (pa, pb) -> var n = 0; for (x in pa until pb) if (!blank(x)) n++; n >= max(2.0, h * .15) }
    }

    private fun tensorOf(g: FloatArray, w: Int, h: Int, x0: Int, x1: Int): Pair<FloatArray, Int> {
        val H = v.height
        val W = inputWidth(x1 - x0, h)
        val r = resample(g, w, h, x0, x1, W, H)
        val n = W * H
        val t = FloatArray(3 * n)
        for (i in 0 until n) { val p = r[i] / 255f; t[i] = p; t[n + i] = p; t[2 * n + i] = p }
        return t to W
    }

    private fun decode(mem: Any, cancelled: () -> Boolean): Pair<List<String>, List<Float>> {
        val seq = ArrayList<Int>()
        seq.add(v.sos)
        val chars = ArrayList<String>(); val probs = ArrayList<Float>()
        for (s in 0 until v.maxSteps) {
            if (cancelled()) break
            val p = sess.step(seq.toIntArray(), mem)
            var k = 0; var b = Float.NEGATIVE_INFINITY
            for (i in p.indices) if (p[i] > b) { b = p[i]; k = i }
            if (k == v.eos) break
            seq.add(k)
            if (k >= v.offset) { chars.add(v.charAt(k - v.offset)); probs.add(b) }
            // runaway repetition guard: the same 4-gram three times in a row
            val L = chars.size
            if (L >= 12) {
                val t = chars.subList(L - 4, L).joinToString("")
                if (chars.subList(L - 8, L - 4).joinToString("") == t && chars.subList(L - 12, L - 8).joinToString("") == t) {
                    repeat(8) { chars.removeAt(chars.size - 1); probs.removeAt(probs.size - 1) }
                    break
                }
            }
        }
        return chars to probs
    }

    /** Recognises one line image -> text, mean character confidence and character positions (0..1 along the line). */
    fun recognizeLine(img: Raster, cancelled: () -> Boolean = { false }): LineResult {
        val w = img.width; val h = img.height
        val g = grayAt(img)
        val parts = pieces(g, w, h)
        val all = ArrayList<Char1>()
        for (pc in parts) {
            if (cancelled()) break
            val x0 = pc[0]; val x1 = pc[1]
            val (t, W) = tensorOf(g, w, h, x0, x1)
            val mem = sess.encode(t, W, v.height)
            val (chars, probs) = try { decode(mem, cancelled) } finally { sess.release(mem) }
            if (all.isNotEmpty() && chars.isNotEmpty() && all.last().c != " " && chars[0] != " ") all.add(Char1(" ", 1f, x0.toDouble() / w))
            chars.forEachIndexed { i, c -> all.add(Char1(c, probs[i], (x0 + (x1 - x0) * (i + .5) / max(1, chars.size)) / w)) }
        }
        val text = all.joinToString("") { it.c }.replace(Regex("\\s+"), " ").trim()
        val ps = all.filter { it.c != " " }.map { it.p.toDouble() }
        return LineResult(text, if (ps.isNotEmpty()) ps.average() else 0.0, all, parts.size)
    }

    /** Word boxes: VietOCR gives no geometry, so a word spans the positions of its characters. */
    private fun wordsOf(r: LineResult, w: Int, h: Int): List<EngineWord> {
        class Acc(var text: String, val ps: ArrayList<Float>, val x0: Double, var x1: Double)
        val out = ArrayList<Acc>()
        var cur: Acc? = null
        for (a in r.chars) {
            if (a.c == " ") { cur?.let { out.add(it) }; cur = null; continue }
            val c = cur ?: Acc("", ArrayList(), a.x, a.x).also { cur = it }
            c.text += a.c; c.ps.add(a.p); c.x1 = a.x
        }
        cur?.let { out.add(it) }
        val half = .5 / max(1, r.chars.size)
        return out.map { o ->
            val x0 = max(0.0, o.x0 - half) * w; val x1 = min(1.0, o.x1 + half) * w
            EngineWord(o.text, o.ps.average(), Box(x0, 0.0, x1, h.toDouble()))
        }
    }

    override fun recognize(img: Raster, psm: String, cancelled: () -> Boolean): List<EngineLine> {
        val r = recognizeLine(img, cancelled)
        if (r.text.isEmpty()) return emptyList()
        return listOf(EngineLine(r.text, r.conf, Box(0.0, 0.0, img.width.toDouble(), img.height.toDouble()), wordsOf(r, img.width, img.height)))
    }

    override fun close() = sess.close()
}
