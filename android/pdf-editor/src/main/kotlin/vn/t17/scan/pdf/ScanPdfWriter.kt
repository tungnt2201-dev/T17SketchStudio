package vn.t17.scan.pdf

import android.graphics.Bitmap
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.io.MemoryUsageSetting
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDDocumentInformation
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.font.PDFont
import com.tom_roush.pdfbox.pdmodel.font.PDType0Font
import com.tom_roush.pdfbox.pdmodel.graphics.image.JPEGFactory
import com.tom_roush.pdfbox.pdmodel.graphics.image.LosslessFactory
import com.tom_roush.pdfbox.pdmodel.graphics.state.RenderingMode
import vn.t17.scan.enhance.Bitmaps
import vn.t17.scan.ocr.OcrPage
import java.io.File
import java.io.OutputStream
import java.util.Calendar
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/** One scanned page to put in a PDF: the cleaned picture, and what OCR read on it (for the text layer). */
class ScanPdfPage(val image: File, val ocr: OcrPage?)

/** Page size: A4 (picture fitted, portrait or landscape), Letter, or the picture's own size at [dpi]. */
enum class PdfPageSize { A4, LETTER, IMAGE }

class ScanPdfOptions(
    val searchable: Boolean = true, val pageSize: PdfPageSize = PdfPageSize.A4, val jpegQuality: Int = 85,
    val dpi: Int = 200, val title: String = "", val grayAsLossless: Boolean = false,
)

/**
 * Scans -> PDF. With [ScanPdfOptions.searchable], every OCR word is written as invisible text (rendering
 * mode 3, "neither") exactly over its place on the picture, so the PDF can be searched, selected and
 * copied in any reader while looking like the scan. Fonts: a system font with Vietnamese glyphs
 * (Roboto / Noto), or Liberation Sans that ships with PdfBox-Android.
 */
object ScanPdfWriter {
    private val FONT_FILES = listOf("/system/fonts/NotoSans-Regular.ttf", "/system/fonts/Roboto-Regular.ttf", "/system/fonts/DroidSans.ttf", "/system/fonts/NotoSerif-Regular.ttf")
    private const val VI_SAMPLE = "Tiếng Việt có dấu: ạ ả ã ầ ẩ ẫ ậ ắ ặ đ ơ ư ữ ự ỳ ỹ ỵ"

    private fun font(doc: PDDocument): PDFont? {
        for (path in FONT_FILES) {
            val f = File(path)
            if (!f.isFile) continue
            val font = runCatching { PDType0Font.load(doc, f) }.getOrNull() ?: continue
            if (runCatching { font.encode(VI_SAMPLE); true }.getOrDefault(false)) return font
        }
        return runCatching {
            PDFBoxResourceLoader.getStream("com/tom_roush/pdfbox/resources/ttf/LiberationSans-Regular.ttf").use { PDType0Font.load(doc, it) }
        }.getOrNull()
    }

    fun write(pages: List<ScanPdfPage>, out: OutputStream, tmpDir: File, opt: ScanPdfOptions = ScanPdfOptions(), progress: (Int, Int) -> Unit = { _, _ -> }) {
        require(pages.isNotEmpty()) { "Không có trang nào để xuất" }
        tmpDir.mkdirs()
        val doc = PDDocument(MemoryUsageSetting.setupTempFileOnly().setTempDir(tmpDir))
        try {
            doc.documentInformation = PDDocumentInformation().apply {
                title = opt.title; creator = "T17 Smart Scan"; producer = "T17 Smart Scan (PdfBox-Android)"; creationDate = Calendar.getInstance()
            }
            val font = if (opt.searchable && pages.any { it.ocr != null }) font(doc) else null
            pages.forEachIndexed { k, p ->
                addPage(doc, p, opt, font)
                progress(k + 1, pages.size)
            }
            doc.save(out)
        } finally { doc.close() }
    }

    private fun pageBox(iw: Int, ih: Int, opt: ScanPdfOptions): PDRectangle {
        val land = iw > ih
        return when (opt.pageSize) {
            PdfPageSize.A4 -> if (land) PDRectangle(PDRectangle.A4.height, PDRectangle.A4.width) else PDRectangle.A4
            PdfPageSize.LETTER -> if (land) PDRectangle(PDRectangle.LETTER.height, PDRectangle.LETTER.width) else PDRectangle.LETTER
            PdfPageSize.IMAGE -> PDRectangle(iw * 72f / opt.dpi, ih * 72f / opt.dpi)
        }
    }

    private fun addPage(doc: PDDocument, p: ScanPdfPage, opt: ScanPdfOptions, font: PDFont?) {
        val (iw0, ih0) = Bitmaps.size(p.image)
        val box = pageBox(iw0, ih0, opt)
        // picture fitted in the page, centred
        val s = min(box.width / iw0, box.height / ih0)
        val dw = iw0 * s; val dh = ih0 * s
        val ox = (box.width - dw) / 2; val oy = (box.height - dh) / 2
        // pixels needed for the requested dpi at the drawn size
        val needSide = (max(dw, dh) / 72f * opt.dpi).toInt().coerceAtLeast(600)
        val bmp: Bitmap = Bitmaps.decode(p.image, min(needSide, max(iw0, ih0)))
        val img = try {
            if (opt.grayAsLossless && isBilevel(bmp)) LosslessFactory.createFromImage(doc, bmp) else JPEGFactory.createFromImage(doc, bmp, opt.jpegQuality / 100f)
        } finally { bmp.recycle() }
        val page = PDPage(box)
        doc.addPage(page)
        PDPageContentStream(doc, page).use { cs ->
            cs.drawImage(img, ox, oy, dw, dh)
            val ocr = p.ocr
            if (font != null && ocr != null && opt.searchable) textLayer(cs, font, ocr, ox, oy, dw, dh)
        }
    }

    /** Invisible words over the picture. Page y grows upwards in PDF, downwards in the picture. */
    private fun textLayer(cs: PDPageContentStream, font: PDFont, ocr: OcrPage, ox: Float, oy: Float, dw: Float, dh: Float) {
        cs.beginText()
        cs.setRenderingMode(RenderingMode.NEITHER)
        for (line in ocr.lines) {
            val words = if (line.words.isNotEmpty() && line.status != "edited") line.words.map { it.text to it.bbox } else listOf(line.text to line.bbox)
            for ((text0, b) in words) {
                val text = safeText(font, text0)
                if (text.isBlank()) continue
                val x = ox + (b.x * dw).toFloat()
                val wPt = (b.w * dw).toFloat()
                val hPt = (b.h * dh).toFloat()
                if (wPt <= 0.5f || hPt <= 0.5f) continue
                val size = (hPt * .85f).coerceIn(2f, 200f)
                val baseY = oy + dh - (b.y * dh).toFloat() - hPt * .8f
                val tw = runCatching { font.getStringWidth(text) / 1000f * size }.getOrDefault(0f)
                cs.setFont(font, size)
                cs.setHorizontalScaling(if (tw > 0f) (wPt / tw * 100f).coerceIn(10f, 1000f) else 100f)
                cs.setTextMatrix(com.tom_roush.pdfbox.util.Matrix(1f, 0f, 0f, 1f, x, baseY))
                cs.showText(text)
                // a space between words so text extraction separates them
                if (!text.endsWith(" ")) runCatching { cs.showText(" ") }
            }
        }
        cs.endText()
    }

    /** Characters the font cannot encode are dropped (never fail the whole export for one glyph). */
    private fun safeText(font: PDFont, s: String): String {
        if (runCatching { font.encode(s); true }.getOrDefault(false)) return s
        val sb = StringBuilder()
        var i = 0
        while (i < s.length) {
            val cp = s.codePointAt(i)
            val ch = String(Character.toChars(cp))
            if (runCatching { font.encode(ch); true }.getOrDefault(false)) sb.append(ch)
            i += Character.charCount(cp)
        }
        return sb.toString()
    }

    private fun isBilevel(b: Bitmap): Boolean {
        val w = b.width; val h = b.height
        val row = IntArray(w)
        var y = 0
        while (y < h) {
            b.getPixels(row, 0, w, 0, y, w, 1)
            var x = 0
            while (x < w) {
                val p = row[x]
                val r = (p shr 16) and 255; val g = (p shr 8) and 255; val bl = p and 255
                if (abs(r - g) > 8 || abs(g - bl) > 8 || (r in 40..215)) return false
                x += 7
            }
            y += 11
        }
        return true
    }
}
