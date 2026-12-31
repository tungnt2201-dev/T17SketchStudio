package vn.t17.scan.core

import org.json.JSONArray
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import kotlin.math.hypot
import kotlin.math.max

/**
 * Page-corner benchmark on real photos: every folder in -Dt17.cornerBench (path list, ':'-separated) holds
 * index.json = [{file, bg, corners:[[x,y] x4] in pixels}] and the pictures. Prints, per background, the
 * mean overlap (IoU) of the found quad with the true one and the share of photos found within IoU .90 / .95.
 * Data is never committed (SmartDoc 2015 frames, the owner's photos): skipped when the property is unset.
 */
class CornerBench {
    data class Row(val set: String, val bg: String, val file: String, val iou: Double, val err: Double, val conf: Double, val method: String, val ms: Long, val quad: String = "")

    @Test fun bench() {
        val dirs = System.getProperty("t17.cornerBench")?.split(':')?.filter { it.isNotBlank() }?.map(::File) ?: emptyList()
        assumeTrue("no corner bench data", dirs.isNotEmpty())
        val limit = System.getProperty("t17.cornerBench.every")?.toIntOrNull() ?: 1
        // raw DocQuadNet outputs dumped next to the data (<model dir>/<set>/<file>.bin, 5 x 64 x 64 float32 LE)
        val model = System.getProperty("t17.cornerBench.model")?.let(::File)
        val rows = ArrayList<Row>()
        for (dir in dirs) {
            val idx = JSONArray(File(dir, "index.json").readText())
            for (k in 0 until idx.length()) {
                if (k % limit != 0) continue
                val o = idx.getJSONObject(k)
                val im = TestImages.load(File(dir, o.getString("file")))
                val c = o.getJSONArray("corners")
                val truth = (0 until 4).map { pt(c.getJSONArray(it).getDouble(0) / im.width, c.getJSONArray(it).getDouble(1) / im.height) }
                val t0 = System.currentTimeMillis()
                val hint = model?.let { m -> File(m, dir.name + "/" + o.getString("file") + ".bin").takeIf { it.isFile }?.let { readHint(it, im) } }
                val det = PageDetector.detect(im, hint = hint)
                val ms = System.currentTimeMillis() - t0
                val px = { q: List<Pt> -> q.map { pt(it[0] * im.width, it[1] * im.height) } }
                val iou = if (det.isFull) iou(px(PageDetector.FULL.quad), px(truth)) else iou(px(det.quad), px(truth))
                val err = cornerErr(px(det.quad), px(truth)) / hypot(im.width.toDouble(), im.height.toDouble())
                rows.add(Row(dir.name, o.optString("bg"), o.getString("file"), iou, err, det.confidence, det.method, ms, px(det.quad).joinToString(" ") { "%.0f;%.0f".format(it[0], it[1]) }))
            }
        }
        val out = File("build/corner-bench").apply { mkdirs() }
        File(out, "rows.csv").writeText("set,bg,file,iou,err,conf,method,ms,quad\n" + rows.joinToString("\n") { "${it.set},${it.bg},${it.file},${"%.4f".format(it.iou)},${"%.4f".format(it.err)},${it.conf},${it.method},${it.ms},${it.quad}" })
        val lines = ArrayList<String>()
        fun line(name: String, l: List<Row>) {
            if (l.isEmpty()) return
            val ms = l.map { it.ms }.sorted()[l.size / 2]
            lines.add("%-22s n=%4d  IoU %.3f  >=.90 %5.1f%%  >=.95 %5.1f%%  corner<2%% %5.1f%%  conf>=.45 %5.1f%%  %d ms".format(
                name, l.size, l.map { it.iou }.average(), 100.0 * l.count { it.iou >= .9 } / l.size, 100.0 * l.count { it.iou >= .95 } / l.size,
                100.0 * l.count { it.err < .02 } / l.size, 100.0 * l.count { it.conf >= .45 && it.method != "full" } / l.size, ms))
        }
        for ((key, l) in rows.groupBy { it.set + "/" + it.bg }.toSortedMap()) line(key, l)
        line("ALL", rows)
        val report = lines.joinToString("\n")
        println(report)
        File(out, "summary.txt").writeText(report + "\n")
    }

    private fun readHint(f: File, im: Raster): ModelQuad {
        val bb = java.nio.ByteBuffer.wrap(f.readBytes()).order(java.nio.ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
        val all = FloatArray(bb.remaining()).also { bb.get(it) }
        val n = DocQuad.OUT * DocQuad.OUT
        return DocQuad.decode(all.copyOfRange(0, 4 * n), all.copyOfRange(4 * n, 5 * n), DocQuad.box(im.width, im.height))
    }

    private fun cornerErr(a: List<Pt>, b: List<Pt>): Double {
        var best = Double.MAX_VALUE
        for (s in 0 until 4) best = minOf(best, (0 until 4).maxOf { Geometry.dist(a[(it + s) % 4], b[it]) })
        return best
    }

    companion object {
        /** Overlap of two convex quads: area of the intersection (Sutherland-Hodgman) over the union. */
        fun iou(a: List<Pt>, b: List<Pt>): Double {
            val aa = Geometry.polyArea(a); val ab = Geometry.polyArea(b)
            val i = Geometry.polyArea(clip(ccw(a), ccw(b)).ifEmpty { return 0.0 })
            return i / max(1e-9, aa + ab - i)
        }

        private fun ccw(p: List<Pt>): List<Pt> {
            var s = 0.0
            for (i in p.indices) { val q = p[i]; val r = p[(i + 1) % p.size]; s += q[0] * r[1] - r[0] * q[1] }
            return if (s < 0) p.reversed() else p
        }

        private fun clip(subject: List<Pt>, clipper: List<Pt>): List<Pt> {
            var out = subject
            for (i in clipper.indices) {
                if (out.isEmpty()) break
                val a = clipper[i]; val b = clipper[(i + 1) % clipper.size]
                fun inside(p: Pt) = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0
                fun cross(p: Pt, q: Pt): Pt {
                    val a1 = b[1] - a[1]; val b1 = a[0] - b[0]; val c1 = a1 * a[0] + b1 * a[1]
                    val a2 = q[1] - p[1]; val b2 = p[0] - q[0]; val c2 = a2 * p[0] + b2 * p[1]
                    val d = a1 * b2 - a2 * b1
                    return if (kotlin.math.abs(d) < 1e-12) p else pt((b2 * c1 - b1 * c2) / d, (a1 * c2 - a2 * c1) / d)
                }
                val inp = out
                val res = ArrayList<Pt>()
                for (j in inp.indices) {
                    val p = inp[j]; val q = inp[(j + 1) % inp.size]
                    val pi = inside(p); val qi = inside(q)
                    if (pi && qi) res.add(q)
                    else if (pi && !qi) res.add(cross(p, q))
                    else if (!pi && qi) { res.add(cross(p, q)); res.add(q) }
                }
                out = res
            }
            return out
        }
    }
}
