package vn.t17.scan.core

import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * The page found by a corner model (DocQuadNet-256, see the app's ml module): corners normalised 0..1
 * (TL, TR, BR, BL), how sure the model is (0..1) and how well its corners agree with its own page mask.
 */
data class ModelQuad(val quad: List<Pt>, val peak: Double, val maskIou: Double) {
    /** One number for "trust the model": both heads have to agree. */
    val confidence get() = clamp(min(peak / .5, 1.0) * clamp((maskIou - .5) / .4, 0.0, 1.0), 0.0, 1.0)
}

/**
 * Input and output handling of DocQuadNet-256 (pure Kotlin, so it runs in JVM tests): the photo is fitted
 * into a black 256x256 square, the network gives 4 corner heatmaps and a page mask, 64x64 logits each.
 */
object DocQuad {
    const val IN = 256
    const val OUT = 64

    /** Where the photo sits in the 256 square. */
    data class Box(val srcW: Int, val srcH: Int, val w: Int, val h: Int, val ox: Int, val oy: Int)

    fun box(srcW: Int, srcH: Int): Box {
        val s = IN.toDouble() / max(srcW, srcH)
        val w = (srcW * s).roundToInt().coerceIn(1, IN)
        val h = (srcH * s).roundToInt().coerceIn(1, IN)
        return Box(srcW, srcH, w, h, (IN - w) / 2, (IN - h) / 2)
    }

    /** The network input: RGB 0..1, planar (CHW), black padding. */
    fun input(im: Raster): Pair<FloatArray, Box> {
        val b = box(im.width, im.height)
        val sm = Raster2.resize(im, b.w, b.h)
        val hw = IN * IN
        val out = FloatArray(3 * hw)
        for (y in 0 until b.h) for (x in 0 until b.w) {
            val p = sm.px[y * b.w + x]
            val i = (y + b.oy) * IN + x + b.ox
            out[i] = red(p) / 255f; out[hw + i] = green(p) / 255f; out[2 * hw + i] = blue(p) / 255f
        }
        return out to b
    }

    /**
     * heat = 4 x 64 x 64 corner logits (TL, TR, BR, BL), mask = 64 x 64 page logits. Each corner = the peak,
     * refined by a soft-argmax over its 3x3 neighbourhood.
     */
    fun decode(heat: FloatArray, mask: FloatArray, b: Box): ModelQuad {
        val n = OUT * OUT
        val q256 = ArrayList<Pt>(4)
        var peak = 1.0
        for (c in 0 until 4) {
            var best = Float.NEGATIVE_INFINITY; var bi = 0
            for (i in 0 until n) { val v = heat[c * n + i]; if (v > best) { best = v; bi = i } }
            peak = min(peak, sigmoid(best.toDouble()))
            val bx = bi % OUT; val by = bi / OUT
            var sw = 0.0; var sx = 0.0; var sy = 0.0
            for (y in max(0, by - 1)..min(OUT - 1, by + 1)) for (x in max(0, bx - 1)..min(OUT - 1, bx + 1)) {
                val wgt = exp((heat[c * n + y * OUT + x] - best).toDouble())
                sw += wgt; sx += wgt * x; sy += wgt * y
            }
            q256.add(pt((sx / sw + .5) * IN / OUT, (sy / sw + .5) * IN / OUT))
        }
        val iou = maskIou(q256, mask)
        val quad = q256.map { pt(clamp((it[0] - b.ox) / b.w, 0.0, 1.0), clamp((it[1] - b.oy) / b.h, 0.0, 1.0)) }
        return ModelQuad(quad, peak, iou)
    }

    /** Agreement between the corner quad and the mask head (sigmoid > .5) on the 64 grid. */
    fun maskIou(q256: List<Pt>, mask: FloatArray): Double {
        val q = q256.map { pt(it[0] * OUT / IN, it[1] * OUT / IN) }
        var inter = 0; var uni = 0
        for (y in 0 until OUT) for (x in 0 until OUT) {
            val m = mask[y * OUT + x] > 0f
            val p = inside(q, x + .5, y + .5)
            if (m && p) inter++
            if (m || p) uni++
        }
        return if (uni == 0) 0.0 else inter.toDouble() / uni
    }

    private fun inside(q: List<Pt>, x: Double, y: Double): Boolean {
        var c = false
        var j = q.size - 1
        for (i in q.indices) {
            val yi = q[i][1]; val yj = q[j][1]
            if ((yi > y) != (yj > y) && x < (q[j][0] - q[i][0]) * (y - yi) / (yj - yi) + q[i][0]) c = !c
            j = i
        }
        return c
    }

    private fun sigmoid(x: Double) = 1 / (1 + exp(-x))
}
