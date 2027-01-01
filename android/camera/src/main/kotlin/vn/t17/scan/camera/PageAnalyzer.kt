package vn.t17.scan.camera

import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import vn.t17.scan.core.PageDetector
import vn.t17.scan.core.Pt
import vn.t17.scan.core.Raster
import vn.t17.scan.core.Raster2
import vn.t17.scan.core.argb
import vn.t17.scan.core.pt
import kotlin.math.hypot
import kotlin.math.max

/** Live page outline in upright frame coordinates (0..1), with how long it has been steady. */
data class LiveQuad(val quad: List<Pt>, val confidence: Double, val steadyMs: Long, val frameAspect: Float)

/**
 * Finds the sheet of paper in camera frames (RGBA_8888 analysis output) with the Smart Scan page detector
 * on a small copy of the frame (~320 px), a few times per second. Rotation is applied so the quad matches
 * what the user sees and what ImageCapture saves.
 */
class PageAnalyzer(private val onQuad: (LiveQuad?) -> Unit) : ImageAnalysis.Analyzer {
    @Volatile var enabled = true
    private var last = 0L
    private var prev: List<Pt>? = null
    private var steadySince = 0L

    override fun analyze(image: ImageProxy) {
        try {
            val now = System.currentTimeMillis()
            if (!enabled || now - last < 220) return
            last = now
            val small = downscale(image, 320)
            val up = Raster2.rotate90(small, image.imageInfo.rotationDegrees / 90)
            val det = PageDetector.detect(up, workSize = 320, useModel = false)
            if (det.isFull || det.confidence < .45) { prev = null; onQuad(null); return }
            val p = prev
            val moved = if (p == null) 1.0 else (0 until 4).maxOf { hypot(det.quad[it][0] - p[it][0], det.quad[it][1] - p[it][1]) }
            if (moved > .025) steadySince = now
            prev = det.quad
            onQuad(LiveQuad(det.quad, det.confidence, now - steadySince, up.width.toFloat() / up.height))
        } catch (_: Throwable) {
            onQuad(null)
        } finally {
            image.close()
        }
    }

    /** Box-average downscale of the RGBA plane so the long side is about [side]. */
    private fun downscale(image: ImageProxy, side: Int): Raster {
        val plane = image.planes[0]
        val buf = plane.buffer
        val rs = plane.rowStride
        val ps = plane.pixelStride
        val W = image.width; val H = image.height
        val step = max(1, max(W, H) / side)
        val w = W / step; val h = H / step
        val px = IntArray(w * h)
        val row = ByteArray(rs)
        val acc = IntArray(w * 3)
        for (y in 0 until h) {
            acc.fill(0)
            for (dy in 0 until step) {
                val sy = y * step + dy
                buf.position(sy * rs)
                buf.get(row, 0, minOf(rs, buf.remaining()))
                for (x in 0 until w) {
                    var o = x * step * ps
                    for (dx in 0 until step) {
                        acc[x * 3] += row[o].toInt() and 255
                        acc[x * 3 + 1] += row[o + 1].toInt() and 255
                        acc[x * 3 + 2] += row[o + 2].toInt() and 255
                        o += ps
                    }
                }
            }
            val n = step * step
            for (x in 0 until w) px[y * w + x] = argb(acc[x * 3] / n, acc[x * 3 + 1] / n, acc[x * 3 + 2] / n)
        }
        buf.rewind()
        return Raster(w, h, px)
    }

    companion object {
        fun full() = listOf(pt(0.0, 0.0), pt(1.0, 0.0), pt(1.0, 1.0), pt(0.0, 1.0))
    }
}
