package vn.t17.scan.core

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/** Cleaning parameters of a Smart Scan mode (same names and meaning as the desktop app). */
data class ScanParams(
    val flatten: Double, val crease: Double, val clean: Double, val denoise: Double, val despeckle: Double,
    val boost: Double, val sharpen: Double, val sat: Double,
    /** colour | gray | bw | blueprint */
    val colour: String,
    /** auto | on | off */
    val pattern: String,
    val patternStrength: Double, val threshold: Double,
    val blueprintColour: Int = argb(0x1d, 0x4f, 0x91),
)

data class ScanMode(val id: String, val label: String, val vi: String, val desc: String, val params: ScanParams)

/** A manual edit in normalised page coordinates (after crop): erase / restore / protect. */
data class ScanEdit(val op: String, val points: List<Pt> = emptyList(), val size: Double = .02, val rect: DoubleArray? = null)

/**
 * Everything needed to rebuild a page from its original photo. Geometry is kept apart from the
 * cleaning so a slider move never re-detects the page.
 */
data class ScanJob(
    val mode: String = "document",
    /** Page corners, normalised 0..1, TL TR BR BL. null = whole photo (or auto when autoCrop). */
    val quad: List<Pt>? = null,
    val autoCrop: Boolean = true,
    val deskew: Boolean = true,
    /** auto | free | a4 | letter | legal */
    val aspect: String = "auto",
    /** quarter turns clockwise */
    val rotate: Int = 0,
    /** extra fine rotation, degrees */
    val angle: Double = 0.0,
    /** measured skew (set after the first run so export uses the same) */
    val skew: Double? = null,
    val crop: DoubleArray? = null,
    /** curved pages (open book, bent sheet): auto = unroll when the top/bottom edges clearly bow | off */
    val curve: String = "auto",
    val edits: List<ScanEdit> = emptyList(),
    val params: ScanParams = ScanCore.MODE.getValue(mode).params,
)

class PatternSummary(val type: String, val label: String, val lines: Int, val spacing: Double?, val dots: Int, val confidence: Double)

class ScanMeta {
    var detected: PageDetection? = null
    var quad: List<Pt>? = null
    var paper: Double? = null
    /** bow of the curved page's edges that was unrolled (fraction of the edge length), null = flat */
    var curved: Double? = null
    /** content lines straightened afterwards (largest shift, fraction of the height), null = none */
    var lineCurve: Double? = null
    /** pixels of table painted out along the border */
    var wedges = 0
    var inverted = false
    var content = 0.0
    var skew = 0.0
    var pattern: PatternSummary? = null
    var patternRemoved = 0
    var specks = 0
    var width = 0
    var height = 0
    val ms = LinkedHashMap<String, Long>()
}

class ScanResult(val image: Raster, val meta: ScanMeta)

/** Cache of the slow geometry + illumination stages between slider moves of one page. */
class ScanCache {
    internal var keys: List<String> = emptyList()
    internal var flat: Raster? = null
    internal var meta1: ScanMeta? = null
    internal var k2: String? = null
    internal var pat: PaperPattern? = null
}

/**
 * T17 Smart Scan core for Android: turns a photo of a document / handwritten page / sketch into a clean
 * scan. Kotlin port of scan/scan-core.js 1.0.0 (pure JavaScript, offline) of T17 Sketch Studio.
 */
object ScanCore {
    const val VERSION = "1.0.0-android"
    const val AUTO_CONF = .6

    val MODES = listOf(
        // Android adds magic / enhance / gray / noshadow / eco (after the scanner apps people know) and original
        ScanMode("document", "Document", "Tài liệu in / văn bản", "Nền trắng, chữ đen sắc, giữ màu con dấu và chữ ký",
            ScanParams(1.0, .5, .7, .35, .45, .35, .45, .75, "colour", "auto", .8, .5)),
        ScanMode("magic", "Magic Colour", "Màu rực (thần kỳ)", "Nền trắng tinh, chữ đậm, màu con dấu / bút / hình rực hơn",
            ScanParams(1.0, .6, .85, .35, .5, .55, .55, 1.35, "colour", "auto", .85, .5)),
        ScanMode("enhance", "Enhance", "Tăng cường nhẹ", "Sáng và nét hơn nhưng vẫn giống ảnh chụp: hợp với trang có ảnh, bìa, tờ rơi",
            ScanParams(.5, .2, .15, .15, .1, .3, .55, 1.15, "colour", "off", .6, .5)),
        ScanMode("handwriting", "Handwriting", "Chữ viết tay / vở / sổ tay", "Làm đậm nét bút, giữ màu mực, tự xóa dòng kẻ / ô ly",
            ScanParams(1.0, .6, .6, .3, .35, .6, .35, 1.15, "colour", "auto", .9, .5)),
        ScanMode("gray", "Grayscale", "Thang xám", "Tài liệu xám: nền trắng, chữ đen, giữ độ đậm nhạt của ảnh và hình minh họa",
            ScanParams(1.0, .5, .65, .3, .4, .35, .45, 0.0, "gray", "auto", .8, .5)),
        ScanMode("noshadow", "No Shadow", "Chỉ xóa bóng", "Xóa bóng tay, bóng điện thoại và vệt sáng; giữ nguyên màu giấy và mực",
            ScanParams(1.0, .6, .15, .15, 0.0, 0.0, .2, 1.0, "colour", "off", .6, .5)),
        ScanMode("bw", "Black & White", "Đen trắng (in, fax, lưu trữ)", "Nhị phân hóa thích nghi (Sauvola), gọn nhẹ, rõ khi in",
            ScanParams(1.0, .6, .6, .3, .55, .4, .3, 0.0, "bw", "auto", .9, .5)),
        ScanMode("eco", "Ink Saver", "Tiết kiệm mực", "Đen trắng nét mảnh, nền trắng tuyệt đối: in ra ít tốn mực",
            ScanParams(1.0, .6, .7, .35, .6, .2, .25, 0.0, "bw", "auto", .9, .35)),
        ScanMode("sketch", "Technical Sketch", "Bản vẽ kỹ thuật / phác thảo", "Giữ nét chì mảnh, đường dựng hình, kích thước; ảnh xám",
            ScanParams(1.0, .5, .4, .2, .2, .55, .55, 0.0, "gray", "auto", .75, .5)),
        ScanMode("blueprint", "Blueprint", "Bản vẽ xanh (blueprint)", "Nét trắng trên nền xanh; ảnh chụp blueprint thật cũng được làm sạch",
            ScanParams(1.0, .5, .55, .3, .35, .5, .4, 0.0, "blueprint", "auto", .8, .5)),
        ScanMode("preserve", "Preserve Original Ink", "Giữ nguyên mực gốc", "Chỉ nắn giấy và cân sáng; giữ màu mực, độ đậm nhạt, nét bút thật",
            ScanParams(.9, .3, .2, .1, 0.0, 0.0, 0.0, 1.0, "colour", "off", .6, .5)),
        ScanMode("original", "Original", "Ảnh gốc (chỉ cắt và nắn)", "Không làm sạch: giữ nguyên màu ảnh, chỉ cắt trang, nắn phối cảnh, xoay thẳng",
            ScanParams(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, "none", "off", 0.0, .5)),
    )
    val MODE: Map<String, ScanMode> = MODES.associateBy { it.id }

    fun defaultJob(mode: String) = ScanJob(mode = mode, params = (MODE[mode] ?: MODE.getValue("document")).params)

    private inline fun <T> lap(meta: ScanMeta, key: String, t: LongArray, block: () -> T): T {
        val r = block()
        val n = System.currentTimeMillis()
        meta.ms[key] = n - t[0]
        t[0] = n
        return r
    }

    /**
     * src: the original photo (any resolution). limit: long side of the output (0 = keep).
     * check: called between stages; throw from it to cancel (e.g. kotlinx coroutines ensureActive).
     */
    fun processPage(src: Raster, job: ScanJob, limit: Int, cache: ScanCache? = null, check: () -> Unit = {}): ScanResult {
        val p = job.params
        var meta = ScanMeta()
        val t = longArrayOf(System.currentTimeMillis())
        val t0 = t[0]
        fun key1(q: Any?, sk: Double?): String = listOf(limit, q?.let { qs(it) }, job.aspect, job.curve, job.rotate, if (job.deskew) sk else 0, job.angle,
            p.flatten, p.crease, p.colour == "blueprint", p.colour == "colour" && p.clean < .25).joinToString("|")
        val k1 = key1(job.quad ?: if (job.autoCrop) "auto" else null, job.skew)
        var flat: Raster
        if (cache != null && cache.keys.contains(k1) && cache.flat != null) {
            flat = cache.flat!!
            meta = copyMeta(cache.meta1!!)
            meta.ms["cached"] = 1
        } else {
            // 1. page geometry
            var quad = job.quad
            if (quad == null && job.autoCrop) {
                val det = PageDetector.detect(src)
                quad = if (det.isFull || det.confidence < AUTO_CONF) null else det.quad
                meta.detected = det
            }
            check()
            meta.quad = quad
            var img = lap(meta, "geometry", t) {
                if (quad != null) {
                    val q = quad.map { pt(it[0] * src.width, it[1] * src.height) }
                    val os = Geometry.quadSize(q, job.aspect, limit, src.width, src.height)
                    meta.paper = os.paper
                    val curve = if (job.curve == "off") null else try { PageCurve.estimate(src, q) } catch (e: OutOfMemoryError) { null }
                    if (curve != null && !curve.isStraight) {
                        meta.curved = (curve.sag() * 1000).roundToInt() / 1000.0
                        val (cw, ch) = PageCurve.size(os, curve)
                        PageCurve.warp(src, q, curve, cw, ch)
                    } else Geometry.warpPerspective(src, q, os.w, os.h)
                } else {
                    val (W, H) = Raster2.fitLimit(src.width, src.height, limit)
                    Raster2.resize(src, W, H)
                }
            }
            img = Raster2.rotate90(img, job.rotate)
            check()
            // 2. illumination: inverted (blueprint photo) pages are turned positive first
            var inverted = false
            if (p.colour == "blueprint") {
                val L = Raster2.toGray(img)
                val med = Planes.percentile(L, .5, 7)
                var b = 0L; var r = 0L
                var i = 0
                while (i < img.size) { b += blue(img.px[i]); r += red(img.px[i]); i += 7 }
                if (med < 120 && b > r * 1.15) {
                    inverted = true
                    img = Raster(img.width, img.height, IntArray(img.size) { val q = img.px[it]; argb(255 - red(q), 255 - green(q), 255 - blue(q)) })
                }
            }
            meta.inverted = inverted
            flat = img
            lap(meta, "illumination", t) {
                if (p.flatten > 0) {
                    val bg = Enhance.backgroundMap(img, guard = .42 + .2 * (1 - p.flatten))
                    flat = Enhance.flatten(img, bg, p.flatten, p.colour == "colour" && p.clean < .25)
                    meta.content = (bg.content * 100).roundToInt() / 100.0
                    check()
                    if (p.crease > 0) {
                        val bg2 = Enhance.backgroundMap(flat, size = min(2200, max(flat.width, flat.height)), radius = .0034, guard = .7)
                        flat = Enhance.flatten(flat, bg2, p.crease, false)
                    }
                }
            }
            check()
            // 3. deskew (measured once on the preview, reused at export)
            var skew = job.skew
            if (job.deskew && skew == null) skew = Enhance.estimateSkew(flat)
            if (!job.deskew) skew = 0.0
            meta.skew = skew ?: 0.0
            val ang = (skew ?: 0.0) + job.angle
            if (abs(ang) > .05) flat = Raster2.rotateSmall(flat, ang)
            lap(meta, "deskew", t) {}
            // 3b. content lines (text, staves, rules) still bending after the border-based unrolling
            if (quad != null && job.curve != "off" && p.colour != "blueprint" && !inverted) lap(meta, "lines", t) {
                val f = try { TextCurve.estimate(flat) } catch (e: OutOfMemoryError) { null }
                if (f != null) {
                    flat = TextCurve.warp(flat, f)
                    meta.lineCurve = (f.amount * 1000).roundToInt() / 1000.0
                }
            }
            if (cache != null) {
                cache.keys = listOf(k1, key1(quad, meta.skew))
                cache.flat = flat
                cache.meta1 = copyMeta(meta)
                cache.k2 = null
            }
        }
        check()
        val quad = meta.quad
        // 4. crop
        val crop = job.crop
        if (crop != null) flat = Raster2.crop(flat, crop)
        val w = flat.width; val h = flat.height
        val edits = if (crop != null) mapEdits(job.edits) { q -> pt((q[0] - crop[0]) / (crop[2] - crop[0]), (q[1] - crop[1]) / (crop[3] - crop[1])) } else job.edits
        val em = editMask(edits, w, h)
        val prot = em?.let { m -> ByteArray(m.size) { if (m[it].toInt() == 3) 1 else 0 } }
        if (p.colour == "none") {
            // "Original": geometry only (+ manual erase in white)
            val out = flat.copy()
            if (em != null) for (i in 0 until w * h) if (em[i].toInt() == 1) out.px[i] = Raster.WHITE
            meta.width = w; meta.height = h; meta.ms["total"] = System.currentTimeMillis() - t0
            return ScanResult(out, meta)
        }
        val keep = flat // flattened, geometry-corrected: used by Restore and Protect (never modified below)
        // 5. paper pattern
        var work = flat.copy()
        lap(meta, "pattern", t) {
            if (p.pattern != "off") {
                val k2 = (if (cache != null && cache.keys.isNotEmpty()) cache.keys[1] else k1) + crop?.joinToString(",")
                val pat: PaperPattern
                if (cache != null && cache.k2 == k2 && cache.pat != null) pat = cache.pat!!
                else { pat = Pattern.detect(work); if (cache != null) { cache.k2 = k2; cache.pat = pat } }
                meta.pattern = PatternSummary(pat.type, pat.label, pat.lines, pat.spacing?.let { (it * 10).roundToInt() / 10.0 }, pat.dots?.count ?: 0,
                    (pat.confidence * 100).roundToInt() / 100.0)
                if (pat.type != "none" && (p.pattern == "on" || pat.confidence >= .5)) meta.patternRemoved = Pattern.remove(work, pat, p.patternStrength, prot)
            }
        }
        check()
        // 6. denoise / sharpen / levels / colour mode
        val out: Raster = lap(meta, "render", t) {
            work = Enhance.edgeAwareSmooth(work, p.denoise * .8)
            work = Enhance.unsharp(work, p.sharpen, max(1.0, max(w, h) / 1400.0))
            val lv = Enhance.inkLevels(work, p.clean, p.boost, if (p.colour == "colour") p.sat else 0.0)
            val o = lv.image
            if (p.colour != "bw") meta.specks = Enhance.despeckle(o, lv.ink, p.despeckle, prot)
            when (p.colour) {
                "bw" -> {
                    val L = Raster2.toGray(work)
                    val win = max(15, (max(w, h) * .025).roundToInt()) or 1
                    val k = .08 + .3 * (1 - clamp(p.threshold, 0.0, 1.0))
                    val bin = Enhance.sauvola(L, w, h, win, k)
                    val ink = FloatArray(w * h)
                    for (i in 0 until w * h) {
                        val on = bin[i].toInt() != 0 && lv.ink[i] > .04f
                        ink[i] = if (on) max(.23f, lv.ink[i]) else 0f
                        o.px[i] = if (on) argb(0, 0, 0) else Raster.WHITE
                    }
                    meta.specks = Enhance.despeckle(o, ink, p.despeckle, prot)
                }
                "gray" -> for (i in 0 until o.size) { val v = c8(luma(o.px[i])); o.px[i] = argb(v, v, v) }
                "blueprint" -> {
                    val bc = p.blueprintColour
                    val bcr = red(bc); val bcg = green(bc); val bcb = blue(bc)
                    for (i in 0 until o.size) {
                        val a = 1 - luma(o.px[i]) / 255.0
                        val k = a.pow(.8)
                        o.px[i] = argb(c8(bcr + (250 - bcr) * k), c8(bcg + (250 - bcg) * k), c8(bcb + (250 - bcb) * k))
                    }
                }
            }
            o
        }
        // 7. manual edits
        if (em != null) {
            val d = out.px; val kd = keep.px
            val pc = if (p.colour == "blueprint") p.blueprintColour else Raster.WHITE
            for (i in 0 until w * h) {
                val v = em[i].toInt()
                if (v == 0) continue
                if (v == 1) d[i] = pc
                else if (v == 2 || v == 3) {
                    if (p.colour == "blueprint") {
                        val a = 1 - luma(kd[i]) / 255.0
                        d[i] = argb(c8(red(pc) + (250 - red(pc)) * a), c8(green(pc) + (250 - green(pc)) * a), c8(blue(pc) + (250 - blue(pc)) * a))
                    } else if (p.colour == "colour" || v == 3) d[i] = kd[i]
                    else {
                        val L = c8(luma(kd[i]))
                        val g = if (p.colour == "bw" && v == 2) (if (L < 150) 0 else 255) else L
                        d[i] = argb(g, g, g)
                    }
                }
            }
        }
        // 8. page border: a pixel or two of table can survive at the very edge of a cut-out page,
        // and a wedge of table where a page edge bends away from the straight cut
        if (quad != null && crop == null) {
            val bw2 = max(2, (max(w, h) * .004).roundToInt())
            val pc = if (p.colour == "blueprint") p.blueprintColour else Raster.WHITE
            if (p.colour != "blueprint") meta.wedges = clearWedges(out, pc)
            for (y in 0 until h) for (x in 0 until w) {
                if (x >= bw2 && y >= bw2 && x < w - bw2 && y < h - bw2) continue
                out.px[y * w + x] = pc
            }
        }
        meta.width = w; meta.height = h
        meta.ms["total"] = System.currentTimeMillis() - t0
        return ScanResult(out, meta)
    }

    /**
     * Solid dark areas joined to the page border (table showing past a bent page edge) painted as paper.
     * Only inside a band along the border, and only regions that are joined to the border along a long
     * stretch: letters or notes that touch the border there are thin and kept. Returns the pixels painted.
     */
    fun clearWedges(out: Raster, paper: Int): Int {
        val w = out.width; val h = out.height
        val band = max(4, (min(w, h) * .07).roundToInt())
        fun dark(i: Int) = luma(out.px[i]) < 110f
        fun inBand(x: Int, y: Int) = x < band || y < band || x >= w - band || y >= h - band
        val seen = ByteArray(w * h)
        val stack = IntArray(w * h / 4 + 16)
        val minTouch = max(8, (min(w, h) * .02).roundToInt())
        val minArea = (w.toLong() * h * .0004).toInt()
        var painted = 0
        val border = ArrayList<Int>()
        for (x in 0 until w) { border += x; border += (h - 1) * w + x }
        for (y in 1 until h - 1) { border += y * w; border += y * w + w - 1 }
        val comp = ArrayList<Int>()
        for (start in border) {
            if (seen[start].toInt() != 0 || !dark(start)) continue
            comp.clear(); var sp = 0; var touch = 0
            stack[sp++] = start; seen[start] = 1
            while (sp > 0) {
                val i = stack[--sp]; comp += i
                val x = i % w; val y = i / w
                if (x == 0 || y == 0 || x == w - 1 || y == h - 1) touch++
                if (x > 0) { val j = i - 1; if (seen[j].toInt() == 0 && inBand(x - 1, y) && dark(j)) { seen[j] = 1; if (sp < stack.size) stack[sp++] = j } }
                if (x < w - 1) { val j = i + 1; if (seen[j].toInt() == 0 && inBand(x + 1, y) && dark(j)) { seen[j] = 1; if (sp < stack.size) stack[sp++] = j } }
                if (y > 0) { val j = i - w; if (seen[j].toInt() == 0 && inBand(x, y - 1) && dark(j)) { seen[j] = 1; if (sp < stack.size) stack[sp++] = j } }
                if (y < h - 1) { val j = i + w; if (seen[j].toInt() == 0 && inBand(x, y + 1) && dark(j)) { seen[j] = 1; if (sp < stack.size) stack[sp++] = j } }
            }
            if (touch >= minTouch && comp.size >= minArea) { for (i in comp) out.px[i] = paper; painted += comp.size }
        }
        return painted
    }

    /** The perspective-corrected page with no cleaning (for the before/after view). */
    fun geometryOnly(src: Raster, job: ScanJob, limit: Int): Raster {
        val quad = job.quad
        var img = if (quad != null) {
            val q = quad.map { pt(it[0] * src.width, it[1] * src.height) }
            val os = Geometry.quadSize(q, job.aspect, limit, src.width, src.height)
            Geometry.warpPerspective(src, q, os.w, os.h)
        } else {
            val (W, H) = Raster2.fitLimit(src.width, src.height, limit)
            Raster2.resize(src, W, H)
        }
        img = Raster2.rotate90(img, job.rotate)
        val ang = (if (job.deskew) job.skew ?: 0.0 else 0.0) + job.angle
        if (abs(ang) > .05) img = Raster2.rotateSmall(img, ang, argb(128, 128, 128))
        if (job.crop != null) img = Raster2.crop(img, job.crop)
        return img
    }

    private fun qs(q: Any): String = if (q is List<*>) q.joinToString(";") { (it as DoubleArray).joinToString(",") } else q.toString()

    private fun copyMeta(m: ScanMeta) = ScanMeta().also {
        it.detected = m.detected; it.quad = m.quad; it.paper = m.paper; it.inverted = m.inverted; it.content = m.content; it.skew = m.skew
        it.curved = m.curved; it.lineCurve = m.lineCurve
    }

    /* ---------------- manual edits (vector, normalised page coordinates) ---------------- */
    fun mapEdits(edits: List<ScanEdit>, fn: (Pt) -> Pt): List<ScanEdit> = edits.map { e ->
        e.copy(points = e.points.map(fn), rect = e.rect?.let { r ->
            val a = fn(pt(r[0], r[1])); val b = fn(pt(r[2], r[3]))
            doubleArrayOf(min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1]))
        })
    }

    /** Later edits win. Codes: 0 none, 1 erase, 2 restore, 3 protect. */
    fun editMask(edits: List<ScanEdit>, w: Int, h: Int): ByteArray? {
        if (edits.isEmpty()) return null
        val m = ByteArray(w * h)
        var any = false
        for (e in edits) {
            val v: Byte = when (e.op) { "erase" -> 1; "restore" -> 2; "protect" -> 3; else -> 0 }
            if (v.toInt() == 0) continue
            any = true
            val r = e.rect
            if (r != null) rasterPoly(listOf(pt(r[0], r[1]), pt(r[2], r[1]), pt(r[2], r[3]), pt(r[0], r[3])), w, h, m, v)
            else if (e.points.isNotEmpty()) rasterStroke(e.points, e.size, w, h, m, v)
        }
        return if (any) m else null
    }

    fun rasterPoly(poly: List<Pt>, w: Int, h: Int, m: ByteArray, v: Byte) {
        if (poly.size < 3) return
        val P = poly.map { pt(it[0] * w, it[1] * h) }
        var y0 = h.toDouble(); var y1 = 0.0
        for (p in P) { y0 = min(y0, p[1]); y1 = max(y1, p[1]) }
        for (y in max(0, floor(y0).toInt())..min(h - 1, ceil(y1).toInt())) {
            val yc = y + .5
            val xs = ArrayList<Double>()
            var j = P.size - 1
            for (i in P.indices) {
                val a = P[i]; val b = P[j]
                if ((a[1] > yc) != (b[1] > yc)) xs.add(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]))
                j = i
            }
            xs.sort()
            var k = 0
            while (k + 1 < xs.size) {
                val xa = max(0, ceil(xs[k] - .5).toInt()); val xb = min(w - 1, floor(xs[k + 1] - .5).toInt())
                for (x in xa..xb) m[y * w + x] = v
                k += 2
            }
        }
    }

    fun rasterStroke(pts: List<Pt>, size: Double, w: Int, h: Int, m: ByteArray, v: Byte) {
        val r = max(.5, size * max(w, h) / 2)
        val P = pts.map { pt(it[0] * w, it[1] * h) }
        fun seg(a: Pt, b: Pt) {
            val x0 = max(0, floor(min(a[0], b[0]) - r).toInt()); val x1 = min(w - 1, ceil(max(a[0], b[0]) + r).toInt())
            val y0 = max(0, floor(min(a[1], b[1]) - r).toInt()); val y1 = min(h - 1, ceil(max(a[1], b[1]) + r).toInt())
            val dx = b[0] - a[0]; val dy = b[1] - a[1]; val L2 = dx * dx + dy * dy
            for (y in y0..y1) for (x in x0..x1) {
                val px = x + .5 - a[0]; val py = y + .5 - a[1]
                val tt = if (L2 > 0) clamp((px * dx + py * dy) / L2, 0.0, 1.0) else 0.0
                if (kotlin.math.hypot(px - tt * dx, py - tt * dy) <= r) m[y * w + x] = v
            }
        }
        if (P.size == 1) seg(P[0], P[0])
        for (i in 1 until P.size) seg(P[i - 1], P[i])
    }
}
