package vn.t17.smartscan.data

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import vn.t17.scan.core.Collage
import vn.t17.scan.core.ScanCore
import vn.t17.scan.enhance.Bitmaps
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * "Ghép trang": draws several cleaned scans on one white A4 sheet (Collage layout) and turns the sheet into
 * a page of its own. The pages it was made from are kept inside the new page (Combo), so it can be laid out
 * again or split back.
 */
object Combine {
    /** Upright pixel size of each piece's cleaned picture. */
    fun sizes(docId: String, parts: List<ScanPage>): List<Pair<Int, Int>> = parts.map { p ->
        val f = app.store.file(docId, p.out ?: p.source)
        f?.let { runCatching { Bitmaps.size(it) }.getOrNull() } ?: (1 to 1)
    }

    /** The sheet at [pxPerMm]; pieces decoded no larger than they are drawn. */
    suspend fun render(docId: String, parts: List<ScanPage>, layout: String, landscape: Boolean, pxPerMm: Double): Bitmap = withContext(Dispatchers.Default) {
        val sheet = Collage.layout(layout, sizes(docId, parts), landscape)
        val w = (sheet.w * pxPerMm).roundToInt(); val h = (sheet.h * pxPerMm).roundToInt()
        val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(out)
        c.drawColor(Color.WHITE)
        val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
        parts.zip(sheet.slots).forEach { (p, s) ->
            val f = app.store.file(docId, p.out ?: p.source) ?: return@forEach
            val need = (max(s.w, s.h) * pxPerMm * 1.1).roundToInt().coerceAtLeast(64)
            val b = runCatching { Bitmaps.decode(f, need) }.getOrNull() ?: return@forEach
            try {
                val bw = if (s.turns % 2 == 1) b.height else b.width
                val bh = if (s.turns % 2 == 1) b.width else b.height
                val box = RectF((s.x * pxPerMm).toFloat(), (s.y * pxPerMm).toFloat(), ((s.x + s.w) * pxPerMm).toFloat(), ((s.y + s.h) * pxPerMm).toFloat())
                // keep the piece's shape inside its box (a card scan fills its card box almost exactly)
                val k = minOf(box.width() / bw, box.height() / bh)
                val dw = bw * k; val dh = bh * k
                val dst = RectF(box.centerX() - dw / 2, box.centerY() - dh / 2, box.centerX() + dw / 2, box.centerY() + dh / 2)
                val m = Matrix()
                // turn about the centre, then scale the turned picture onto the slot
                m.postTranslate(-b.width / 2f, -b.height / 2f)
                m.postRotate(90f * s.turns)
                m.postScale(dst.width() / bw, dst.height() / bh)
                m.postTranslate(dst.centerX(), dst.centerY())
                c.drawBitmap(b, m, paint)
                // cards: a hairline cut line, as on a photocopy (a white card would not show its edge otherwise)
                if (layout == "card") c.drawRect(dst, Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; color = Color.rgb(190, 190, 190); strokeWidth = (.25 * pxPerMm).toFloat().coerceAtLeast(1f) })
            } finally { b.recycle() }
        }
        out
    }

    /**
     * Makes the sheet at full quality and stores it. New sheet ([edit] null): it takes the place of the first
     * piece and the other pieces leave the document, unless [keep]. Edit: the sheet [edit] is replaced.
     * Returns the new page id.
     */
    suspend fun save(docId: String, parts: List<ScanPage>, layout: String, landscape: Boolean, keep: Boolean, edit: String?, longSide: Int): String {
        val store = app.store
        val bmp = render(docId, parts, layout, landscape, Collage.pxPerMm(longSide, landscape))
        val id = newId()
        val name = "src_$id.jpg"
        withContext(Dispatchers.IO) { try { Bitmaps.saveJpeg(bmp, File(store.dir(docId), name), 95) } finally { bmp.recycle() } }
        // the sheet is already flat and clean: no page detection, no cleaning, only the picture as it is
        val job = ScanCore.defaultJob("original").copy(autoCrop = false, deskew = false)
        val combo = Combo(layout, landscape, parts.map { it.copy(combo = null) })
        val page = ScanPage(id = id, source = name, job = job, combo = combo)
        val ids = parts.map { it.id }.toSet()
        store.update(docId) { d ->
            val next = if (edit != null) d.pages.map { if (it.id == edit) page else it }
            else {
                val at = d.pages.indexOfFirst { it.id in ids }.coerceAtLeast(0)
                val rest = if (keep) d.pages else d.pages.filter { it.id !in ids }
                val pos = if (keep) at else d.pages.take(at).count { it.id !in ids }
                rest.toMutableList().apply { add(pos.coerceIn(0, size), page) }
            }
            d.copy(pages = next)
        }
        return id
    }

    /** Splits a sheet back into the pages it was made from, in its place. */
    suspend fun split(docId: String, pageId: String) {
        app.store.update(docId) { d ->
            d.copy(pages = d.pages.flatMap { p -> if (p.id == pageId && p.combo != null) p.combo.parts.map { it.copy(id = newId()) } else listOf(p) })
        }
    }

    private val app get() = vn.t17.smartscan.App.instance
}
