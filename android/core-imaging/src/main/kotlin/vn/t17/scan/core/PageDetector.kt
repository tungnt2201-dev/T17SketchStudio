package vn.t17.scan.core

import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Result of page detection. quad is normalised 0..1 (TL, TR, BR, BL). */
data class PageDetection(val quad: List<Pt>, val confidence: Double, val method: String) {
    val isFull get() = method == "full"
}

/**
 * Finds the sheet of paper in a photo: paper/table segmentation on two features (brightness minus
 * saturation; chromaticity distance from the table colour), convex hull, max-area quad, line fit on the
 * boundary, then sub-pixel snapping on the real edges at higher resolution.
 * Port of detectPage / snapEdges / refineQuad (scan-core.js v1.0.0).
 */
object PageDetector {
    val FULL = PageDetection(listOf(pt(0.0, 0.0), pt(1.0, 0.0), pt(1.0, 1.0), pt(0.0, 1.0)), .2, "full")

    private class Cand(val q: List<Pt>, val score: Double, val rect: Double, val a: Double, val tb: Int, val contrast: Double)

    /**
     * [hint] = the page found by the corner model (app's ml module), when it ran. The model knows which sheet
     * is the page (stacked white sheets, a laptop beside it); the edges place its corners exactly.
     */
    fun detect(im: Raster, workSize: Int = 420, hint: ModelQuad? = null, useModel: Boolean = true): PageDetection {
        val own = detectOwn(im, workSize)
        @Suppress("NAME_SHADOWING")
        val hint = hint ?: if (useModel) model?.let { m -> try { m(im) } catch (e: Throwable) { null } } else null
        if (hint == null || hint.confidence < HINT_MIN) return own
        // same page: keep the edge result (pixel exact), now sure of it
        if (!own.isFull && quadGap(own.quad, hint.quad) < .02) return own.copy(confidence = max(own.confidence, round2(.6 + .39 * hint.confidence)), method = own.method + "+model")
        val snapped = snapEdges(im, hint.quad, lenient = true)?.takeIf { quadGap(it, hint.quad) < .02 }
        val mq = snapped ?: hint.quad
        // near miss: the model's corners are a little coarse; when our own quad lies on four real edges and the
        // edges like it at least as much, it was right and the model off (a corner hidden, a 4K photo)
        if (!own.isFull && quadGap(own.quad, hint.quad) < .14) {
            val eq = try { EdgeQuad(im, 420) } catch (e: OutOfMemoryError) { null }
            if (eq != null) {
                val so = eq.score(own.quad.map { pt(it[0] * eq.w, it[1] * eq.h) })
                val sm = eq.score(mq.map { pt(it[0] * eq.w, it[1] * eq.h) })
                if (so.minSide >= .7 && so.score >= sm.score || so.minSide >= .4 && so.score >= sm.score * 1.5) return own.copy(method = own.method + "+checked")
            }
        }
        return PageDetection(mq.map { pt(clamp(it[0], 0.0, 1.0), clamp(it[1], 0.0, 1.0)) },
            round2(clamp(.35 + .6 * hint.confidence, .05, .95)), if (snapped != null) "model+snap" else "model")
    }

    /** The corner model, set by the app when it can run (null in JVM tests and on phones where it fails). */
    @Volatile var model: ((Raster) -> ModelQuad?)? = null

    /** Trust the model from this confidence on. */
    const val HINT_MIN = .35

    /** Largest corner distance between two normalised quads (same corner order). */
    fun quadGap(a: List<Pt>, b: List<Pt>): Double = (0 until 4).minOf { s -> (0 until 4).maxOf { hypot(a[(it + s) % 4][0] - b[it][0], a[(it + s) % 4][1] - b[it][1]) } }

    private fun round2(v: Double) = (v * 100).roundToInt() / 100.0

    private fun detectOwn(im: Raster, workSize: Int): PageDetection {
        val (w, h) = Raster2.fitLimit(im.width, im.height, workSize)
        val sm = Raster2.resize(im, w, h)
        val d = sm.px
        val n = w * h
        val L = FloatArray(n)
        val P = FloatArray(n)
        for (i in 0 until n) {
            val p = d[i]
            val r = red(p); val g = green(p); val b = blue(p)
            val mx = max(r, max(g, b)); val mn = min(r, min(g, b))
            L[i] = .299f * r + .587f * g + .114f * b
            P[i] = L[i] - 1.1f * (mx - mn)
        }
        // feature 2: colour distance from the table (median colour of a thin image border)
        val bw = max(2, (min(w, h) * .02).roundToInt())
        val bs = Array(3) { ArrayList<Int>() }
        for (y in 0 until h) for (x in 0 until w) {
            if (x >= bw && y >= bw && x < w - bw && y < h - bw) continue
            val p = d[y * w + x]
            bs[0].add(red(p)); bs[1].add(green(p)); bs[2].add(blue(p))
        }
        val med = bs.map { a -> a.sort(); a[a.size shr 1] }
        val ms = (med[0] + med[1] + med[2] + 1).toDouble()
        val mc0 = med[0] / ms; val mc1 = med[1] / ms
        val mL = .299 * med[0] + .587 * med[1] + .114 * med[2]
        val D = FloatArray(n)
        for (i in 0 until n) {
            val p = d[i]
            val r = red(p); val g = green(p); val b = blue(p)
            val sm2 = (r + g + b + 1).toDouble()
            D[i] = (520 * hypot(r / sm2 - mc0, g / sm2 - mc1) * min(1.0, sm2 / 60) + .25 * abs(L[i] - mL)).toFloat()
        }
        val cands = ArrayList<Cand>()
        for ((F0, pols) in listOf(P to intArrayOf(1, -1), D to intArrayOf(1))) {
            val Pb = Planes.gauss(F0, w, h, max(2, (max(w, h) * .008).roundToInt()).toDouble())
            var lo = Float.POSITIVE_INFINITY; var hi = Float.NEGATIVE_INFINITY
            for (v in Pb) { if (v < lo) lo = v; if (v > hi) hi = v }
            if (hi - lo < 18) continue
            val th = Planes.otsu(Pb, lo, hi)
            for (pol in pols) {
                val m = ByteArray(n)
                for (i in 0 until n) m[i] = if (if (pol > 0) Pb[i] > th else Pb[i] < th) 1 else 0
                // open then close (removes small specks, fills text holes)
                val r = max(2, (max(w, h) * .01).roundToInt())
                var f = FloatArray(n) { m[it].toFloat() }
                f = Planes.max(Planes.min(f, w, h, r), w, h, r)
                f = Planes.min(Planes.max(f, w, h, r * 2), w, h, r * 2)
                for (i in 0 until n) m[i] = if (f[i] > .5f) 1 else 0
                val cc = components4(m, w, h, 4000)
                val labels = cc.labels
                for (c in cc.comps) {
                    val a = c.area.toDouble() / n
                    if (a < .06) continue
                    val tb = (if (c.x0 <= 1) 1 else 0) + (if (c.y0 <= 1) 1 else 0) + (if (c.x1 >= w - 2) 1 else 0) + (if (c.y1 >= h - 2) 1 else 0)
                    // per-row extremes are enough for the convex hull; boundary pixels for the line fit
                    val ext = ArrayList<Pt>()
                    val bnd = ArrayList<Pt>()
                    for (y in c.y0..c.y1) {
                        var a0 = -1; var a1 = -1
                        for (x in c.x0..c.x1) if (labels[y * w + x] == c.id) { if (a0 < 0) a0 = x; a1 = x }
                        if (a0 >= 0) { ext.add(pt(a0, y)); ext.add(pt(a1 + 1, y)) }
                    }
                    for (x in c.x0..c.x1) {
                        var b0 = -1; var b1 = -1
                        for (y in c.y0..c.y1) if (labels[y * w + x] == c.id) { if (b0 < 0) b0 = y; b1 = y }
                        if (b0 >= 0) { bnd.add(pt(x, b0)); bnd.add(pt(x, b1 + 1)) }
                    }
                    val hull = Geometry.reduceHull(Geometry.convexHull(ext), 60)
                    var q = Geometry.maxAreaQuad(hull) ?: continue
                    q = Geometry.orderQuad(q)
                    q = refineQuad(q, ext + bnd, w, h) ?: q
                    val qa = Geometry.polyArea(q)
                    val rect = min(1.0, c.area / qa)
                    val cx = c.sx / c.area / w - .5
                    val cy = c.sy / c.area / h - .5
                    val central = 1 - min(.6, hypot(cx, cy))
                    // inside vs outside contrast
                    var si = 0.0; var ni = 0; var so = 0.0; var no = 0
                    var i = 0
                    while (i < n) {
                        if (labels[i] == c.id) { si += Pb[i]; ni++ } else { so += Pb[i]; no++ }
                        i += 3
                    }
                    val contrast = if (ni > 0 && no > 0) abs(si / ni - so / no) / (hi - lo) else 0.0
                    var score = min(a, .92) * rect * rect * central * (.5 + contrast)
                    if (tb >= 3) score *= .35
                    if (tb == 4) score *= .3
                    cands.add(Cand(q, score, rect, a, tb, contrast))
                }
            }
        }
        // straight-edge check: the segmentation candidates and the quads made of the picture's lines compete
        // on how much of their four sides lies on real edges (glare, white-on-white, clutter fool the colours)
        // small heaps (old low-RAM phones: 16-32 MB per app) get a smaller edge picture; out of memory -> colours only
        val roomy = Runtime.getRuntime().maxMemory() >= 96L shl 20
        val eq = try { EdgeQuad(im, if (roomy) (workSize * 4 / 3).coerceIn(320, 560) else min(workSize, 320)) } catch (e: OutOfMemoryError) { null }
        if (eq == null) {
            if (cands.isEmpty()) return FULL
            val b = cands.sortedByDescending { it.score }[0]
            if (b.tb == 4 || b.a > .97) return FULL
            val conf = clamp(b.rect * 1.1 - .1, 0.0, 1.0) * clamp(b.contrast * 2.2, 0.0, 1.0) * (if (b.tb >= 2) .7 else 1.0)
            val q0 = b.q.map { pt(it[0] / w, it[1] / h) }
            val sn = snapEdges(im, q0)
            return PageDetection((sn ?: q0).map { pt(clamp(it[0], 0.0, 1.0), clamp(it[1], 0.0, 1.0)) },
                (clamp(conf, .05, .99) * 100).roundToInt() / 100.0, if (sn != null) "segment+snap" else "segment")
        }
        val segTop = cands.sortedByDescending { it.score }.take(3).filter { it.tb < 4 && it.a <= .97 }
        val scored = segTop.map { c -> c to eq.score(c.q.map { pt(it[0] / w * eq.w, it[1] / h * eq.h) }) }
        val edgeAll = eq.candidates(keep = 12)
        val edgeBest = edgeAll.firstOrNull()
        // a clearly different quad that scores almost as well: two sheets, a stack, a table edge. Less sure.
        val rival = edgeBest?.let { e -> edgeAll.drop(1).firstOrNull { o -> (0 until 4).maxOf { Geometry.dist(o.q[it], e.q[it]) } > min(eq.w, eq.h) * .06 } }
        val doubt = if (edgeBest == null || rival == null) 1.0 else clamp(1.6 - rival.score / edgeBest.score, .55, 1.0)
        // keep the colours' first choice unless another of their top three is clearly better on the edges
        val segBest = scored.firstOrNull()?.let { f -> scored.maxByOrNull { it.second.score }!!.takeIf { it.second.score > f.second.score * 1.15 } ?: f }
        var quad: List<Pt>
        var conf: Double
        var method: String
        // both found the same page: start from the colour shape (same as the desktop core)
        val same = segBest != null && edgeBest != null && (0 until 4).maxOf { i -> (0 until 4).minOf { j ->
            hypot(segBest.first.q[j][0] / w - edgeBest.q[i][0] / eq.w, segBest.first.q[j][1] / h - edgeBest.q[i][1] / eq.h) } } < .02
        if (edgeBest != null && !same && (segBest == null || edgeBest.score > segBest.second.score * 1.08) && edgeBest.minSide >= .45) {
            quad = edgeBest.q.map { pt(it[0] / eq.w, it[1] / eq.h) }
            conf = edgeConf(edgeBest) * doubt
            method = "edges"
        } else {
            // nothing convincing from the colours: the best straight-edge quad is still a better start for the
            // corner frame than the whole picture (low confidence, so the frame opens)
            val weak = { e: EdgeQuad.Cand -> PageDetection(e.q.map { pt(clamp(it[0] / eq.w, 0.0, 1.0), clamp(it[1] / eq.h, 0.0, 1.0)) }, (min(.5, edgeConf(e)) * 100).roundToInt() / 100.0, "edges-weak") }
            if (cands.isEmpty() || segBest == null) return if (edgeBest != null && edgeBest.minSide >= .25) weak(edgeBest) else FULL
            val b = segBest.first
            val e = segBest.second
            conf = clamp(b.rect * 1.1 - .1, 0.0, 1.0) * clamp(b.contrast * 2.2, 0.0, 1.0) * (if (b.tb >= 2) .7 else 1.0)
            // the colours found a shape, but its sides are not on edges: less sure
            // ... and when all four sides do lie on edges, the edges vouch for it (dark or coloured paper)
            conf = if (e.minSide >= .6) max(conf, edgeConf(e) * doubt) else min(conf, max(edgeConf(e), conf * .6))
            quad = b.q.map { pt(it[0] / w, it[1] / h) }
            method = "segment"
        }
        val snapped = snapEdges(im, quad)
        if (snapped != null) quad = snapped
        return PageDetection(
            quad.map { pt(clamp(it[0], 0.0, 1.0), clamp(it[1], 0.0, 1.0)) },
            (clamp(conf, .05, .99) * 100).roundToInt() / 100.0,
            if (snapped != null) "$method+snap" else method,
        )
    }

    /** Confidence from the edge check: every side on an edge, paper brighter inside. */
    private fun edgeConf(c: EdgeQuad.Cand): Double =
        clamp((c.minSide - .25) / .5, 0.0, 1.0) * .6 + clamp(c.meanSide, 0.0, 1.0) * .25 + clamp(abs(c.contrast) * 2, 0.0, 1.0) * .15

    /**
     * Sub-pixel refinement at higher resolution: along each side, find the strongest step of the
     * paper/table contrast on the normal, then fit a robust line through those points.
     */
    fun snapEdges(im: Raster, quadN: List<Pt>, lenient: Boolean = false): List<Pt>? {
        val (w, h) = Raster2.fitLimit(im.width, im.height, 1100)
        val sm = Raster2.resize(im, w, h)
        val d = sm.px
        val n = w * h
        val F = FloatArray(n)
        for (i in 0 until n) {
            val p = d[i]
            val r = red(p); val g = green(p); val b = blue(p)
            F[i] = .299f * r + .587f * g + .114f * b - .6f * (max(r, max(g, b)) - min(r, min(g, b)))
        }
        val G = Planes.gauss(F, w, h, 1.2)
        val q = quadN.map { pt(it[0] * w, it[1] * h) }
        val diag = hypot(w.toDouble(), h.toDouble())
        val R = max(6, (diag * .018).roundToInt())
        val lines = ArrayList<Line2>()
        fun at(x: Double, y: Double): Double {
            if (x < 0 || y < 0 || x > w - 1.001 || y > h - 1.001) return Double.NaN
            val x0 = x.toInt(); val y0 = y.toInt()
            val tx = x - x0; val ty = y - y0
            val i = y0 * w + x0
            return (G[i] * (1 - tx) + G[i + 1] * tx) * (1 - ty) + (G[i + w] * (1 - tx) + G[i + w + 1] * tx) * ty
        }
        val cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4
        val cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4
        for (s in 0 until 4) {
            val a = q[s]; val b = q[(s + 1) % 4]
            val L = Geometry.dist(a, b)
            val ux = (b[0] - a[0]) / L; val uy = (b[1] - a[1]) / L
            var nx = uy; var ny = -ux
            val mx = (a[0] + b[0]) / 2; val my = (a[1] + b[1]) / 2
            if ((cx - mx) * nx + (cy - my) * ny > 0) { nx = -nx; ny = -ny } // normal points outwards
            val pts = ArrayList<Pt>()
            for (k in 0..48) {
                val t = .08 + .84 * k / 48
                val px = a[0] + ux * L * t; val py = a[1] + uy * L * t
                var best = 0.0
                var bo = Double.NaN
                var o = -R.toDouble()
                while (o <= R) {
                    val v1 = at(px + nx * (o - 1.5), py + ny * (o - 1.5))
                    val v2 = at(px + nx * (o + 1.5), py + ny * (o + 1.5))
                    if (!v1.isNaN() && !v2.isNaN()) {
                        val gr = abs(v1 - v2)
                        if (gr > best) { best = gr; bo = o }
                    }
                    o += .5
                }
                if (!bo.isNaN() && best > 6) pts.add(pt(px + nx * bo, py + ny * bo))
            }
            if (pts.size < 12) {
                // lenient (model corners): a side without a clear edge keeps its own line
                if (!lenient) return null
                lines.add(Geometry.fitLine(listOf(a, b)))
                continue
            }
            var ln = Geometry.fitLine(pts)
            for (iter in 0 until 2) {
                val res = pts.map { abs((it[0] - ln.p[0]) * ln.d[1] - (it[1] - ln.p[1]) * ln.d[0]) }
                val srt = res.sorted()
                val thr = max(1.0, srt[srt.size shr 1] * 2.5)
                val keep = pts.filterIndexed { i, _ -> res[i] <= thr }
                if (keep.size < 8) break
                ln = Geometry.fitLine(keep)
            }
            lines.add(ln)
        }
        val r = ArrayList<Pt>()
        for (i in 0 until 4) {
            val p = Geometry.intersect(lines[(i + 3) % 4], lines[i]) ?: return null
            if (Geometry.dist(p, q[i]) > diag * .04) return null
            r.add(p)
        }
        if (!Geometry.isConvexQuad(r)) return null
        return r.map { pt(it[0] / w, it[1] / h) }
    }

    /**
     * Fit a straight line to the boundary points of each side (ignoring the corners) and intersect them:
     * accurate corners even when a corner is curled, torn or covered by a finger.
     */
    fun refineQuad(q: List<Pt>, pts: List<Pt>, w: Int, h: Int): List<Pt>? {
        val diag = hypot(w.toDouble(), h.toDouble())
        val tol = diag * .03
        val lines = ArrayList<Line2>()
        for (i in 0 until 4) {
            val a = q[i]; val b = q[(i + 1) % 4]
            val L = Geometry.dist(a, b)
            if (L < 5) return null
            val ux = (b[0] - a[0]) / L; val uy = (b[1] - a[1]) / L
            val sel = ArrayList<Pt>()
            for (p in pts) {
                val t = ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / L
                if (t < .12 || t > .88) continue
                val dd = abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux)
                if (dd < tol) sel.add(p)
            }
            if (sel.size < 6) return null
            lines.add(Geometry.fitLine(sel))
        }
        val r = ArrayList<Pt>()
        for (i in 0 until 4) {
            val p = Geometry.intersect(lines[(i + 3) % 4], lines[i]) ?: return null
            if (Geometry.dist(p, q[i]) > diag * .08) return null
            r.add(p)
        }
        return if (Geometry.isConvexQuad(r)) r else null
    }
}
