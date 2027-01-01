package vn.t17.scan.export

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import androidx.core.content.FileProvider
import androidx.documentfile.provider.DocumentFile
import vn.t17.scan.enhance.Bitmaps
import vn.t17.scan.pdf.ScanPdfOptions
import vn.t17.scan.pdf.ScanPdfPage
import vn.t17.scan.pdf.ScanPdfWriter
import java.io.File
import java.io.OutputStream
import java.text.Normalizer
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

enum class ExportFormat(val label: String, val ext: String, val mime: String) {
    PDF("PDF (ảnh)", "pdf", "application/pdf"),
    SEARCHABLE_PDF("PDF tìm kiếm được (có lớp chữ OCR)", "pdf", "application/pdf"),
    JPG("Ảnh JPG", "jpg", "image/jpeg"),
    PNG("Ảnh PNG", "png", "image/png"),
    TXT("Văn bản TXT (kết quả OCR)", "txt", "text/plain"),
    DOCX("Word (.docx), sửa được", "docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    XLSX("Excel (.xlsx), bảng thành ô", "xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    val multiFile get() = this == JPG || this == PNG
    /** made from the OCR text (pages are read first when needed) */
    val needsText get() = this == TXT || this == DOCX || this == XLSX
}

/** A page to export: cleaned picture + OCR reading (may be null). */
class ExportPage(val image: File, val ocr: vn.t17.scan.ocr.OcrPage?)

/**
 * Writes scans as PDF / searchable PDF / JPG / PNG / TXT / Word / Excel, to a place the user picked with the Storage
 * Access Framework (a file Uri, or a folder Uri for several pictures) or to the app cache for sharing.
 */
class Exporter(private val context: Context) {
    val authority = context.packageName + ".files"
    private val tmp get() = File(context.cacheDir, "pdfbox").apply { mkdirs() }

    fun writeTo(format: ExportFormat, pages: List<ExportPage>, out: OutputStream, title: String, opt: ScanPdfOptions, progress: (Int, Int) -> Unit) {
        when (format) {
            ExportFormat.PDF, ExportFormat.SEARCHABLE_PDF -> ScanPdfWriter.write(
                pages.map { ScanPdfPage(it.image, it.ocr) }, out, tmp,
                ScanPdfOptions(format == ExportFormat.SEARCHABLE_PDF, opt.pageSize, opt.jpegQuality, opt.dpi, title, opt.grayAsLossless), progress)
            ExportFormat.TXT -> {
                out.write(text(pages).toByteArray(Charsets.UTF_8)); progress(pages.size, pages.size)
            }
            ExportFormat.DOCX -> { vn.t17.scan.ocr.OfficeWriter.writeDocx(pages.map { it.ocr?.text.orEmpty() }, title, out); progress(pages.size, pages.size) }
            ExportFormat.XLSX -> { vn.t17.scan.ocr.OfficeWriter.writeXlsx(pages.map { it.ocr?.text.orEmpty() }, title, out); progress(pages.size, pages.size) }
            ExportFormat.JPG, ExportFormat.PNG -> {
                require(pages.size == 1) { "Nhiều ảnh: hãy chọn một thư mục" }
                picture(format, pages[0].image, out, opt.jpegQuality); progress(1, 1)
            }
        }
    }

    fun text(pages: List<ExportPage>): String = pages.mapIndexedNotNull { i, p ->
        p.ocr?.text?.takeIf { it.isNotBlank() }?.let { if (pages.size > 1) "--- Trang ${i + 1} ---\n$it" else it }
    }.joinToString("\n\n")

    private fun picture(format: ExportFormat, src: File, out: OutputStream, quality: Int) {
        if (format == ExportFormat.JPG && src.extension.lowercase() in setOf("jpg", "jpeg") && quality >= 90) { src.inputStream().use { it.copyTo(out) }; return }
        val b = Bitmaps.decode(src, 8000)
        try { b.compress(if (format == ExportFormat.PNG) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG, quality, out) } finally { b.recycle() }
    }

    /** Saves to a file the user created with ACTION_CREATE_DOCUMENT. */
    fun saveToUri(uri: Uri, format: ExportFormat, pages: List<ExportPage>, title: String, opt: ScanPdfOptions, progress: (Int, Int) -> Unit) {
        val os = context.contentResolver.openOutputStream(uri, "wt") ?: throw IllegalStateException("Không ghi được vào vị trí đã chọn")
        os.buffered().use { writeTo(format, pages, it, title, opt, progress) }
    }

    /** Several pictures into a folder the user picked with ACTION_OPEN_DOCUMENT_TREE. Returns the count. */
    fun saveToFolder(tree: Uri, format: ExportFormat, pages: List<ExportPage>, baseName: String, quality: Int, progress: (Int, Int) -> Unit): Int {
        val dir = DocumentFile.fromTreeUri(context, tree) ?: throw IllegalStateException("Không mở được thư mục")
        pages.forEachIndexed { i, p ->
            val name = if (pages.size == 1) "$baseName.${format.ext}" else "%s_%03d.%s".format(baseName, i + 1, format.ext)
            val f = dir.createFile(format.mime, name) ?: throw IllegalStateException("Không tạo được tệp $name")
            context.contentResolver.openOutputStream(f.uri, "wt")!!.buffered().use { picture(format, p.image, it, quality) }
            progress(i + 1, pages.size)
        }
        return pages.size
    }

    /** Writes into the cache and returns share-ready files (one, or one per picture). */
    fun forShare(format: ExportFormat, pages: List<ExportPage>, baseName: String, opt: ScanPdfOptions, progress: (Int, Int) -> Unit): List<File> {
        val dir = File(context.cacheDir, "share").apply { deleteRecursively(); mkdirs() }
        return if (format.multiFile && pages.size > 1) pages.mapIndexed { i, p ->
            File(dir, "%s_%03d.%s".format(baseName, i + 1, format.ext)).also { f -> f.outputStream().buffered().use { picture(format, p.image, it, opt.jpegQuality) }; progress(i + 1, pages.size) }
        } else listOf(File(dir, "$baseName.${format.ext}").also { f -> f.outputStream().buffered().use { writeTo(format, pages, it, baseName, opt, progress) } })
    }

    fun shareIntent(files: List<File>, mime: String): Intent {
        val uris = ArrayList(files.map { FileProvider.getUriForFile(context, authority, it) })
        val i = if (uris.size == 1) Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris[0])
        else Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
        i.type = mime
        i.clipData = ClipData.newRawUri("", uris[0]).also { c -> uris.drop(1).forEach { c.addItem(ClipData.Item(it)) } }
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return Intent.createChooser(i, "Chia sẻ qua")
    }

    fun shareText(text: String): Intent = Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), "Chia sẻ văn bản")

    companion object {
        fun defaultName(prefix: String = "T17Scan"): String = prefix + "_" + SimpleDateFormat("yyyyMMdd_HHmm", Locale.US).format(Date())

        /** A file name that works everywhere: no path separators or reserved characters. Accents are kept. */
        fun safeName(s: String): String {
            val t = Normalizer.normalize(s.trim(), Normalizer.Form.NFC).replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trim('.', ' ')
            return t.take(120).ifEmpty { defaultName() }
        }
    }
}
