package vn.t17.scan.ocrandroid

import android.content.Context
import android.graphics.Rect
import com.googlecode.tesseract.android.TessBaseAPI
import vn.t17.scan.core.Raster
import vn.t17.scan.enhance.Bitmaps
import vn.t17.scan.ocr.Box
import vn.t17.scan.ocr.EngineLine
import vn.t17.scan.ocr.EngineWord
import vn.t17.scan.ocr.OcrEngine
import java.io.File

/**
 * Tesseract 5 (LSTM, tessdata_fast vie + eng shipped in the APK) through Tesseract4Android.
 * psm "3": automatic page layout (printed pages); "6": one block (a table column); "7": one text line.
 */
class TesseractEngine(context: Context, val languages: String = "vie+eng") : OcrEngine {
    override val id = "tesseract"
    private val api = TessBaseAPI()

    init {
        val dir = installData(context)
        if (!api.init(dir.absolutePath, languages, TessBaseAPI.OEM_LSTM_ONLY)) {
            api.recycle()
            throw IllegalStateException("Không khởi động được Tesseract ($languages)")
        }
        api.setVariable("preserve_interword_spaces", "1")
    }

    override fun recognize(img: Raster, psm: String, cancelled: () -> Boolean): List<EngineLine> {
        if (cancelled()) return emptyList()
        api.pageSegMode = when (psm) {
            "7" -> TessBaseAPI.PageSegMode.PSM_SINGLE_LINE
            "6" -> TessBaseAPI.PageSegMode.PSM_SINGLE_BLOCK
            "4" -> TessBaseAPI.PageSegMode.PSM_SINGLE_COLUMN
            else -> TessBaseAPI.PageSegMode.PSM_AUTO
        }
        val bmp = Bitmaps.toBitmap(img)
        try {
            api.setImage(bmp)
            api.getUTF8Text() // runs recognition
            if (cancelled()) return emptyList()
            val lines = ArrayList<Pair<Rect, Double>>()
            val texts = ArrayList<String>()
            api.resultIterator?.let { it ->
                try {
                    it.begin()
                    do {
                        val r = it.getBoundingRect(TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE) ?: continue
                        val t = it.getUTF8Text(TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE) ?: ""
                        lines.add(r to it.confidence(TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE) / 100.0)
                        texts.add(t.trim())
                    } while (it.next(TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE))
                } finally { it.delete() }
            }
            val words = ArrayList<Pair<Rect, EngineWord>>()
            api.resultIterator?.let { it ->
                try {
                    it.begin()
                    do {
                        val r = it.getBoundingRect(TessBaseAPI.PageIteratorLevel.RIL_WORD) ?: continue
                        val t = it.getUTF8Text(TessBaseAPI.PageIteratorLevel.RIL_WORD)?.trim() ?: continue
                        if (t.isEmpty()) continue
                        words.add(r to EngineWord(t, it.confidence(TessBaseAPI.PageIteratorLevel.RIL_WORD) / 100.0, Box(r.left.toDouble(), r.top.toDouble(), r.right.toDouble(), r.bottom.toDouble())))
                    } while (it.next(TessBaseAPI.PageIteratorLevel.RIL_WORD))
                } finally { it.delete() }
            }
            // each word goes to the line box holding its centre
            val buckets = lines.indices.map { ArrayList<EngineWord>() }
            val loose = ArrayList<EngineWord>()
            for ((r, w) in words) {
                val k = lines.indexOfFirst { (lr, _) -> lr.contains(r.centerX(), r.centerY()) }
                if (k >= 0) buckets[k].add(w) else loose.add(w)
            }
            val out = ArrayList<EngineLine>()
            lines.forEachIndexed { i, (r, conf) ->
                val ws = buckets[i]
                if (ws.isEmpty()) return@forEachIndexed
                out.add(EngineLine(ws.joinToString(" ") { it.text }.ifEmpty { texts[i] }, conf, Box(r.left.toDouble(), r.top.toDouble(), r.right.toDouble(), r.bottom.toDouble()), ws))
            }
            for (w in loose) out.add(EngineLine(w.text, w.conf, w.bbox, listOf(w)))
            return out
        } finally {
            api.clear()
            bmp.recycle()
        }
    }

    override fun close() { runCatching { api.recycle() } }

    companion object {
        /** Copies tessdata from the APK assets to app storage once (Tesseract reads files). */
        fun installData(context: Context): File {
            val root = File(context.filesDir, "tesseract")
            val dir = File(root, "tessdata").apply { mkdirs() }
            for (name in context.assets.list("tessdata") ?: emptyArray()) {
                val f = File(dir, name)
                if (f.isFile && f.length() > 0) continue
                val tmp = File(dir, "$name.tmp")
                context.assets.open("tessdata/$name").use { i -> tmp.outputStream().use { i.copyTo(it) } }
                tmp.renameTo(f)
            }
            return root
        }
    }
}
