package vn.t17.scan.pdf

import android.content.Context
import android.graphics.BitmapFactory
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.io.MemoryUsageSetting
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.graphics.image.JPEGFactory
import vn.t17.scan.enhance.Bitmaps
import java.io.File
import java.io.OutputStream
import java.util.concurrent.atomic.AtomicLong

/** One page of an edited PDF: page [index] of [file], or a picture page when [image] is set. */
data class PageRef(
    val file: File?, val index: Int, val rotate: Int = 0, val image: File? = null,
    val key: Long = SEQ.incrementAndGet(),
) {
    fun rotated(deg: Int) = copy(rotate = ((rotate + deg) % 360 + 360) % 360)
    companion object { private val SEQ = AtomicLong() }
}

/**
 * Lossless PDF page editing with PdfBox-Android: pages are copied from their source files (text, vectors
 * and images kept as they are), never re-rendered. Big files are read through a temp file, not into RAM.
 */
object PdfEditor {
    @Volatile private var ready = false

    fun init(context: Context) {
        if (ready) return
        synchronized(this) { if (!ready) { PDFBoxResourceLoader.init(context.applicationContext); ready = true } }
    }

    fun pagesOf(file: File): List<PageRef> = PdfRender(file).use { r -> (0 until r.pageCount).map { PageRef(file, it) } }

    private fun load(f: File, tmp: File): PDDocument = try {
        PDDocument.load(f, MemoryUsageSetting.setupTempFileOnly().setTempDir(tmp))
    } catch (e: com.tom_roush.pdfbox.pdmodel.encryption.InvalidPasswordException) {
        throw IllegalArgumentException("PDF ${f.name} có mật khẩu: chưa hỗ trợ mở", e)
    }

    /**
     * Writes [pages] (in order) as a new PDF. [progress] is called per page. Sources stay open until the
     * document is saved, because copied pages share their resources.
     */
    fun write(pages: List<PageRef>, out: OutputStream, tmpDir: File, progress: (Int, Int) -> Unit = { _, _ -> }) {
        require(pages.isNotEmpty()) { "Không có trang nào để lưu" }
        tmpDir.mkdirs()
        val sources = LinkedHashMap<File, PDDocument>()
        val dest = PDDocument(MemoryUsageSetting.setupTempFileOnly().setTempDir(tmpDir))
        try {
            pages.forEachIndexed { k, ref ->
                if (ref.image != null) addImagePage(dest, ref.image, ref.rotate)
                else {
                    val src = sources.getOrPut(ref.file!!) { load(ref.file, tmpDir) }
                    val page = src.getPage(ref.index)
                    val copy = dest.importPage(page)
                    copy.rotation = ((page.rotation + ref.rotate) % 360 + 360) % 360
                }
                progress(k + 1, pages.size)
            }
            dest.save(out)
        } finally {
            runCatching { dest.close() }
            sources.values.forEach { runCatching { it.close() } }
        }
    }

    fun write(pages: List<PageRef>, file: File, tmpDir: File, progress: (Int, Int) -> Unit = { _, _ -> }) {
        val tmp = File(file.parentFile, file.name + ".part")
        tmp.outputStream().buffered().use { write(pages, it, tmpDir, progress) }
        if (!tmp.renameTo(file)) { tmp.copyTo(file, true); tmp.delete() }
    }

    /** A picture as a page: A4 width (595 pt), height from the picture's aspect. */
    private fun addImagePage(doc: PDDocument, image: File, rotate: Int) {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(image.absolutePath, o)
        val isJpeg = o.outMimeType == "image/jpeg" && Bitmaps.exifRotation(image) == 0
        val pdImage = if (isJpeg) image.inputStream().use { JPEGFactory.createFromStream(doc, it) } else {
            val b = Bitmaps.decode(image, 3000)
            try { JPEGFactory.createFromImage(doc, b, .9f) } finally { b.recycle() }
        }
        val w = PDRectangle.A4.width
        val h = w * pdImage.height / pdImage.width
        val page = PDPage(PDRectangle(w, h))
        doc.addPage(page)
        PDPageContentStream(doc, page).use { cs -> cs.drawImage(pdImage, 0f, 0f, w, h) }
        if (rotate != 0) page.rotation = rotate
    }

    /** Split: one new PDF per group of pages. Returns the written files. */
    fun split(groups: List<List<PageRef>>, dir: File, baseName: String, tmpDir: File, progress: (Int, Int) -> Unit = { _, _ -> }): List<File> {
        dir.mkdirs()
        val total = groups.sumOf { it.size }
        var done = 0
        return groups.mapIndexed { i, g ->
            val f = File(dir, "%s_%02d.pdf".format(baseName, i + 1))
            write(g, f, tmpDir) { _, _ -> done++; progress(done, total) }
            f
        }
    }

    /** "1-3, 5, 8-10" -> page ranges (1-based, inclusive) for a document of [count] pages. */
    fun parseRanges(text: String, count: Int): List<IntRange> {
        val out = ArrayList<IntRange>()
        for (part in text.split(',', ';')) {
            val p = part.trim()
            if (p.isEmpty()) continue
            val m = Regex("^(\\d+)\\s*(?:[-–]\\s*(\\d+))?$").matchEntire(p) ?: throw IllegalArgumentException("Khoảng trang không hợp lệ: \"$p\"")
            val a = m.groupValues[1].toInt(); val b = m.groupValues[2].ifEmpty { m.groupValues[1] }.toInt()
            if (a < 1 || b > count || a > b) throw IllegalArgumentException("Khoảng $p nằm ngoài 1-$count")
            out.add(a..b)
        }
        if (out.isEmpty()) throw IllegalArgumentException("Hãy nhập khoảng trang, ví dụ 1-3, 5")
        return out
    }
}
