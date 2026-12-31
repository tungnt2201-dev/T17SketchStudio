package vn.t17.scan.ocr

import vn.t17.scan.core.Raster
import vn.t17.scan.core.argb

/** Pixel box (x0, y0) - (x1, y1). */
data class Box(val x0: Double, val y0: Double, val x1: Double, val y1: Double)

/** Normalised box (0..1 of the page). */
data class NBox(val x: Double, val y: Double, val w: Double, val h: Double)

class EngineWord(val text: String, val conf: Double, val bbox: Box?)
class EngineLine(val text: String, val conf: Double, val bbox: Box?, val words: List<EngineWord>)

/** A recogniser: reads a grey line (psm "7") or a whole page (psm "3"). conf is 0..1. */
interface OcrEngine : AutoCloseable {
    val id: String
    fun recognize(img: Raster, psm: String, cancelled: () -> Boolean = { false }): List<EngineLine>
    override fun close() {}
}

data class OcrWord(val text: String, val conf: Double, val bbox: NBox, val raw: String? = null)

data class Detection(
    val text: String, val raw: String?, val changes: List<ViText.Change>, val words: List<OcrWord>,
    val confidence: Double, val bbox: NBox, val rot: Int = 0,
)

class PageReading(val detections: List<Detection>, val ms: Long, val lines: Int, val size: Double, val layout: String)

/**
 * Engine-agnostic OCR pipeline: page preparation -> line images -> recogniser -> Vietnamese clean-up.
 * Port of vision/ocr-pipeline.js 1.1.0 (T17 Sketch Studio).
 *  layout "lines": own line finder, one call per line (notes, handwriting, sketches mixed with text);
 *  layout "page": the recogniser's page layout on the normalised page (printed multi-column pages).
 */
object OcrPipeline {
    const val VERSION = "1.1.0-android"

    class Options(
        val layout: String = "lines", val minConfidence: Double = .2, val minLineConf: Double = 0.0,
        val vietnamese: Boolean = true, val correct: Boolean = true, val target: Int = 34, val strip: Boolean = true,
        val onLine: (Int, Int) -> Unit = { _, _ -> }, val cancelled: () -> Boolean = { false },
    )

    private val LETTER_OR_DIGIT = Regex("[\\p{L}\\p{N}]")
    private val SYMBOL = Regex("^[=+\\-–—:/()%.,;×#&*°<>\"']{1,3}$")
    internal fun keepWord(t: String, conf: Double) = t.isNotEmpty() && (LETTER_OR_DIGIT.containsMatchIn(t) || SYMBOL.matches(t) && conf >= .5)

    fun recognizePage(img: Raster, engine: OcrEngine, opt: Options = Options()): PageReading {
        val t0 = System.currentTimeMillis()
        val correct = opt.correct && opt.vietnamese
        val minConf = opt.minConfidence
        // an image that is already one line of writing: the whole cleaned image goes to the recogniser as one line
        if (opt.layout != "page" && opt.strip && img.width >= img.height * 6 && img.height <= 400) {
            val N = OcrPrep.normalise(img)
            val W = N.w; val H = N.h
            val d = IntArray(W * H) { val q = vn.t17.scan.core.c8(N.gray[it]); argb(q, q, q) }
            opt.onLine(0, 1)
            val r = engine.recognize(Raster(W, H, d), "7", opt.cancelled)
            fun nb(b: Box?) = if (b != null) NBox(b.x0 / W, b.y0 / H, (b.x1 - b.x0) / W, (b.y1 - b.y0) / H) else NBox(0.0, 0.0, 1.0, 1.0)
            val out = ArrayList<Detection>()
            for (ln in r) {
                val words = ln.words.filter { keepWord(it.text, it.conf) && it.conf >= minConf }.map { OcrWord(ViText.nfc(it.text), it.conf, nb(it.bbox)) }
                if (words.isEmpty()) continue
                val dd = finish(words, nb(ln.bbox), correct)
                if (dd.confidence >= opt.minLineConf) out.add(dd)
            }
            return PageReading(out, System.currentTimeMillis() - t0, 1, H.toDouble(), "strip")
        }
        val seg = OcrPrep.segment(img)
        val W = seg.w.toDouble(); val H = seg.h.toDouble()
        val out = ArrayList<Detection>()
        fun nb(b: Box, s: Double, ox: Int, oy: Int) = NBox((b.x0 / s + ox) / W, (b.y0 / s + oy) / H, (b.x1 - b.x0) / s / W, (b.y1 - b.y0) / s / H)
        val pageLayout = opt.layout == "page" || seg.lines.isEmpty()
        if (pageLayout) {
            val pim = OcrPrep.pageImage(seg, target = 30)
            opt.onLine(0, 1)
            val r = engine.recognize(pim.image, "3", opt.cancelled)
            for (ln in r) {
                val words = ln.words.filter { it.conf >= minConf && keepWord(it.text, it.conf) }
                    .map { OcrWord(ViText.nfc(it.text), it.conf, it.bbox?.let { b -> nb(b, pim.scale, 0, 0) } ?: NBox(0.0, 0.0, 1.0, 1.0)) }
                if (words.isEmpty()) continue
                out.add(finish(words, ln.bbox?.let { nb(it, pim.scale, 0, 0) } ?: unionOf(words), correct))
            }
        } else {
            for ((i, line) in seg.lines.withIndex()) {
                if (opt.cancelled()) break
                opt.onLine(i, seg.lines.size)
                val li = OcrPrep.lineImage(seg, line, OcrPrep.LineOpt(target = opt.target))
                val lb = NBox(line.x0 / W, line.y0 / H, (line.x1 - line.x0 + 1) / W, (line.y1 - line.y0 + 1) / H)
                var r: List<EngineLine>
                var noBoxes = false
                if (line.rot != 0) { // vertical label: read both ways, keep the more confident
                    val a = engine.recognize(OcrPrep.rotate90(li.image, -1), "7", opt.cancelled)
                    val b = engine.recognize(OcrPrep.rotate90(li.image, 1), "7", opt.cancelled)
                    fun cf(x: List<EngineLine>) = x.firstOrNull()?.conf ?: 0.0
                    r = if (cf(a) >= cf(b)) a else b
                    if (cf(r) < .6) continue
                    noBoxes = true
                } else r = engine.recognize(li.image, "7", opt.cancelled)
                val words = ArrayList<OcrWord>()
                for (ln in r) for (w in ln.words) if (keepWord(w.text, w.conf) && w.conf >= minConf) {
                    val bb = w.bbox
                    val box = when {
                        noBoxes || bb == null -> lb
                        li.leveled == 0.0 -> nb(bb, li.scale, li.x0, li.y0)
                        else -> NBox((bb.x0 / li.scale + li.x0) / W, lb.y, (bb.x1 - bb.x0) / li.scale / W, lb.h)
                    }
                    words.add(OcrWord(ViText.nfc(w.text), w.conf, box))
                }
                if (words.isEmpty()) continue
                // a whole line read with low confidence is almost always a drawing read as words
                val d = finish(words, lb, correct)
                if (d.confidence < opt.minLineConf) continue
                out.add(if (line.rot != 0) d.copy(rot = 90) else d)
            }
        }
        return PageReading(out, System.currentTimeMillis() - t0, seg.lines.size, seg.size, if (pageLayout) "page" else "lines")
    }

    private fun unionOf(words: List<OcrWord>): NBox {
        val x0 = words.minOf { it.bbox.x }; val y0 = words.minOf { it.bbox.y }
        val x1 = words.maxOf { it.bbox.x + it.bbox.w }; val y1 = words.maxOf { it.bbox.y + it.bbox.h }
        return NBox(x0, y0, x1 - x0, y1 - y0)
    }

    private fun finish(words0: List<OcrWord>, bbox: NBox, correct: Boolean): Detection {
        var words = words0
        val raw = words.joinToString(" ") { it.text }
        var text = raw
        var changes: List<ViText.Change> = emptyList()
        if (correct) {
            val r = ViText.correctLine(raw)
            text = r.text; changes = r.changes
            val toks = text.split(" ")
            if (toks.size == words.size) words = words.mapIndexed { i, w -> if (w.text != toks[i]) w.copy(text = toks[i], raw = w.text) else w }
        }
        val conf = words.sumOf { it.conf } / words.size
        return Detection(text, if (raw != text) raw else null, changes, words, conf, bbox)
    }
}
