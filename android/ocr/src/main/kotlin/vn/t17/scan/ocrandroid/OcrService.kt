package vn.t17.scan.ocrandroid

import android.content.Context
import android.graphics.Bitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import vn.t17.scan.core.Raster
import vn.t17.scan.core.Raster2
import vn.t17.scan.enhance.Bitmaps
import vn.t17.scan.ocr.InstalledPack
import vn.t17.scan.ocr.ModelPacks
import vn.t17.scan.ocr.OcrEngine
import vn.t17.scan.ocr.OcrPage
import vn.t17.scan.ocr.OcrPipeline
import vn.t17.scan.ocr.TableReader
import java.io.File
import kotlin.math.max

/** An OCR engine the user can pick. */
data class EngineChoice(val id: String, val label: String, val detail: String, val personal: Boolean = false)

/**
 * Offline OCR on Android: Tesseract (printed text, vie + eng, inside the APK) and VietOCR model packs
 * (Vietnamese handwriting and print, installed separately). One engine is kept loaded; engines are
 * closed when memory is short.
 */
class OcrService(private val context: Context) {
    val packs = ModelPacks(File(context.filesDir, "models"))
    private val lock = Mutex()
    private var loaded: Pair<String, OcrEngine>? = null

    fun choices(): List<EngineChoice> {
        val list = arrayListOf(
            EngineChoice(AUTO, "Tự động", "Chữ in: Tesseract. Chữ viết tay: VietOCR nếu đã cài"),
            EngineChoice(TESSERACT, "Chữ in · Tesseract", "Tiếng Việt + tiếng Anh, có sẵn trong app"),
        )
        for (p in packs.installed()) list.add(EngineChoice("pack:" + p.id, p.name, "Mô hình VietOCR ${p.version}" + if (p.personal) " · chỉ dùng cá nhân" else "", p.personal))
        return list
    }

    private fun defaultPack(): InstalledPack? = packs.installed().firstOrNull { it.id == "t17.handwriting-vi" } ?: packs.installed().firstOrNull { !it.personal }

    /** Engine actually used for [choice] and a page cleaned with Smart Scan [mode]. */
    fun resolve(choice: String, mode: String?): String = when {
        choice == AUTO && (mode == "handwriting" || mode == "preserve") && defaultPack() != null -> "pack:" + defaultPack()!!.id
        choice == AUTO -> TESSERACT
        choice.startsWith("pack:") && packs.installed().none { "pack:" + it.id == choice } -> TESSERACT
        else -> choice
    }

    private fun open(id: String): OcrEngine {
        loaded?.let { if (it.first == id) return it.second; it.second.close(); loaded = null }
        val e: OcrEngine = if (id == TESSERACT) TesseractEngine(context) else {
            val p = packs.installed().first { "pack:" + it.id == id }
            packs.open(p, threads = max(1, minOf(4, Runtime.getRuntime().availableProcessors() - 1)))
        }
        loaded = id to e
        return e
    }

    fun label(id: String) = choices().firstOrNull { it.id == id }?.label ?: id

    /**
     * Reads one page. [onProgress] (line, lines). Runs on a background thread; cancel the coroutine to stop.
     */
    suspend fun read(page: File, choice: String, mode: String?, layout: String = LAYOUT_AUTO, onProgress: (Int, Int) -> Unit = { _, _ -> }): OcrPage = withContext(Dispatchers.Default) {
        var engineId = resolve(choice, mode)
        val img0: Raster = Bitmaps.decodeRaster(page, 2600)
        lock.withLock {
            val ctx = currentCoroutineContext()
            val cancelled = { !ctx.isActive }
            // printed pages: turned upright first (a page photographed sideways), then a ruled table is read
            // cell by cell into Markdown (Tesseract: tables are printed)
            val printed = engineId == TESSERACT || layout == LAYOUT_TABLE
            var turn = 0
            var img = img0
            if (printed && layout != LAYOUT_TEXT) {
                val tess = try { open(TESSERACT) } catch (e: OutOfMemoryError) { close(); System.gc(); open(TESSERACT) }
                turn = TableReader.upright(img0, tess, cancelled)
                if (turn != 0) img = Raster2.rotate90(img0, turn)
                val t = TableReader.read(img, tess, OcrPipeline.Options(minConfidence = .2, onLine = onProgress, cancelled = cancelled))
                if (t != null) return@withContext OcrPage.fromReading(TableReader.turnBack(t, turn), TESSERACT, label(TESSERACT), .6)
                if (layout == LAYOUT_TABLE) engineId = TESSERACT
            }
            val eng = try { open(engineId) } catch (e: OutOfMemoryError) { close(); System.gc(); open(engineId) }
            val tess = engineId == TESSERACT
            val opts = OcrPipeline.Options(
                layout = if (tess) "page" else "lines",
                minConfidence = if (tess) .2 else .05,
                minLineConf = if (tess) 0.0 else .4,
                onLine = onProgress, cancelled = cancelled,
            )
            val r = TableReader.turnBack(OcrPipeline.recognizePage(img, eng, opts), turn)
            OcrPage.fromReading(r, engineId, label(engineId), if (tess) .6 else .8)
        }
    }

    /** Reads an in-memory bitmap (used by tests and the quick OCR of an image). */
    suspend fun read(bitmap: Bitmap, choice: String): OcrPage {
        val f = File.createTempFile("ocr", ".png", context.cacheDir)
        try { Bitmaps.savePng(bitmap, f); return read(f, choice, null) } finally { f.delete() }
    }

    fun close() { loaded?.second?.close(); loaded = null }

    companion object {
        const val AUTO = "auto"
        const val TESSERACT = "tesseract"
        /** layout: find a table when there is one / plain lines of text / always look for a table */
        const val LAYOUT_AUTO = "auto"
        const val LAYOUT_TEXT = "text"
        const val LAYOUT_TABLE = "table"
        @Suppress("unused") fun rotate(r: Raster, k: Int) = Raster2.rotate90(r, k)
    }
}
