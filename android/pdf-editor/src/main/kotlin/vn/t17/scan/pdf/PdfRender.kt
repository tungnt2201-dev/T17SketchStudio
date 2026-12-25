package vn.t17.scan.pdf

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import java.io.Closeable
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Page thumbnails and rasterising of existing PDFs with the platform renderer (no extra native code).
 * One renderer per file; PdfRenderer is not thread-safe, so every call is synchronised.
 */
class PdfRender(val file: File) : Closeable {
    private val fd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    private val renderer = try { PdfRenderer(fd) } catch (e: Exception) {
        fd.close()
        throw IllegalArgumentException(if (e is SecurityException) "PDF có mật khẩu: hãy bỏ mật khẩu trước khi mở" else "Không đọc được PDF ${file.name}", e)
    }
    val pageCount: Int get() = renderer.pageCount

    /** Page size in points (1/72 inch), before any rotation the editor adds. */
    fun pageSize(i: Int): Pair<Int, Int> = synchronized(this) { renderer.openPage(i).use { it.width to it.height } }

    /** Renders page [i] with its long side [side] px, rotated by [rotation] degrees (clockwise), on white. */
    fun render(i: Int, side: Int, rotation: Int = 0): Bitmap = synchronized(this) {
        renderer.openPage(i).use { p ->
            val s = side.toFloat() / max(p.width, p.height)
            val w = max(1, (p.width * s).roundToInt()); val h = max(1, (p.height * s).roundToInt())
            val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            b.eraseColor(Color.WHITE)
            p.render(b, null, Matrix().apply { setScale(s, s) }, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            if (rotation % 360 == 0) b else {
                val r = Bitmap.createBitmap(b, 0, 0, w, h, Matrix().apply { postRotate(rotation.toFloat()) }, true)
                b.recycle(); r
            }
        }
    }

    override fun close() {
        synchronized(this) { runCatching { renderer.close() }; runCatching { fd.close() } }
    }
}
