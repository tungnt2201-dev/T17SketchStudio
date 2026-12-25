package vn.t17.smartscan.ui.screens

import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.documentfile.provider.DocumentFile
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import vn.t17.scan.enhance.Bitmaps
import vn.t17.scan.export.Exporter
import vn.t17.scan.pdf.PageRef
import vn.t17.scan.pdf.PdfEditor
import vn.t17.scan.pdf.PdfRender
import vn.t17.smartscan.App
import vn.t17.smartscan.data.newId
import vn.t17.smartscan.ui.ImageCache
import java.io.File

/**
 * PDF page manager: open one or more PDFs (merge), reorder, rotate, delete, duplicate, insert pictures,
 * undo / redo, then save, split or share. Pages are copied losslessly from the source files.
 */
class PdfToolsViewModel : ViewModel() {
    private val app = App.instance
    private val work = File(app.filesDir, "pdftools").apply { mkdirs() }
    private val tmp get() = File(app.cacheDir, "pdfbox").apply { mkdirs() }
    var pages by mutableStateOf<List<PageRef>>(emptyList()); private set
    var names by mutableStateOf<List<String>>(emptyList()); private set
    var busy by mutableStateOf<Busy?>(null); private set
    var message by mutableStateOf<String?>(null)
    private val undo = ArrayDeque<List<PageRef>>()
    private val redo = ArrayDeque<List<PageRef>>()
    var canUndo by mutableStateOf(false); private set
    var canRedo by mutableStateOf(false); private set
    private val renderers = HashMap<File, PdfRender>()
    private var task: Job? = null

    init {
        last = java.lang.ref.WeakReference(this)
        // files left by an earlier session are not in any list any more
        work.listFiles()?.forEach { it.deleteRecursively() }
        pending.takeIf { it.isNotEmpty() }?.let { pending = emptyList(); open(it) }
    }

    val title: String get() = names.singleOrNull()?.removeSuffix(".pdf")?.removeSuffix(".PDF") ?: if (names.isEmpty()) "Công cụ PDF" else "Gộp ${names.size} tệp"

    private fun commit(next: List<PageRef>) {
        if (next == pages) return
        undo.addLast(pages); if (undo.size > 50) undo.removeFirst(); redo.clear()
        pages = next; flags()
    }
    private fun flags() { canUndo = undo.isNotEmpty(); canRedo = redo.isNotEmpty() }
    fun undo() { val p = undo.removeLastOrNull() ?: return; redo.addLast(pages); pages = p; flags() }
    fun redo() { val p = redo.removeLastOrNull() ?: return; undo.addLast(pages); pages = p; flags() }

    private fun launchTask(label: String, block: suspend () -> Unit) {
        if (task?.isActive == true) return
        task = viewModelScope.launch {
            busy = Busy(label)
            try { block() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) {
                message = if (e is OutOfMemoryError) "Không đủ bộ nhớ" else e.message ?: "Lỗi"
            } finally { busy = null }
        }
    }

    /** Adds the pages of PDFs (and pictures) picked by the user at the end, or at [at]. */
    fun open(uris: List<Uri>, at: Int? = null) = launchTask("Đang mở tệp") {
        val added = ArrayList<PageRef>(); val newNames = ArrayList<String>()
        withContext(Dispatchers.IO) {
            uris.forEachIndexed { k, uri ->
                busy = Busy("Đang mở tệp", k, uris.size)
                val name = app.store.displayName(uri) ?: uri.lastPathSegment ?: "tệp"
                val mime = app.contentResolver.getType(uri) ?: ""
                if (mime == "application/pdf" || name.lowercase().endsWith(".pdf")) {
                    val f = File(work, newId() + ".pdf")
                    Bitmaps.copyUri(app, uri, f)
                    val refs = try { PdfEditor.pagesOf(f) } catch (e: Exception) { f.delete(); throw IllegalArgumentException("Không mở được $name: ${e.message}") }
                    added.addAll(refs); newNames.add(name)
                } else {
                    val f = File(work, newId() + "." + (if (mime.contains("png")) "png" else if (mime.contains("webp")) "webp" else "jpg"))
                    Bitmaps.copyUri(app, uri, f)
                    if (runCatching { Bitmaps.size(f).first }.getOrDefault(0) <= 0) { f.delete(); throw IllegalArgumentException("Không đọc được ảnh $name") }
                    added.add(PageRef(null, 0, image = f))
                }
            }
        }
        val list = pages.toMutableList()
        list.addAll((at ?: list.size).coerceIn(0, list.size), added)
        commit(list)
        names = names + newNames
        message = "Đã thêm ${added.size} trang"
    }

    fun reorder(keys: List<Long>) {
        val by = pages.associateBy { it.key }
        val next = keys.mapNotNull { by[it] }
        if (next.size == pages.size) commit(next)
    }
    fun rotate(keys: Set<Long>, deg: Int) = commit(pages.map { if (it.key in keys) it.rotated(deg) else it })
    fun delete(keys: Set<Long>) = commit(pages.filter { it.key !in keys })
    fun duplicate(keys: Set<Long>) = commit(pages.flatMap { if (it.key in keys) listOf(it, it.copy(key = PageRef(null, 0).key)) else listOf(it) })
    fun moveToStart(keys: Set<Long>) = commit(pages.filter { it.key in keys } + pages.filter { it.key !in keys })
    fun moveToEnd(keys: Set<Long>) = commit(pages.filter { it.key !in keys } + pages.filter { it.key in keys })
    fun reverse() = commit(pages.reversed())

    fun clear() {
        commit(emptyList())
        names = emptyList()
    }

    /** Thumbnail of a page, rendered off the main thread and cached. */
    suspend fun thumb(p: PageRef, side: Int): Bitmap? = withContext(Dispatchers.IO) {
        val key = "pdf:" + (p.image?.absolutePath ?: (p.file!!.absolutePath + "#" + p.index)) + "@" + side + "r" + p.rotate
        ImageCache.get(key) ?: runCatching {
            val b = if (p.image != null) {
                val raw = Bitmaps.decode(p.image!!, side)
                if (p.rotate == 0) raw else Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, android.graphics.Matrix().apply { postRotate(p.rotate.toFloat()) }, true)
            } else {
                val r = synchronized(renderers) { renderers.getOrPut(p.file!!) { PdfRender(p.file!!) } }
                r.render(p.index, side, p.rotate)
            }
            b.also { ImageCache.put(key, it) }
        }.getOrNull()
    }

    private fun selection(keys: Set<Long>?) = if (keys.isNullOrEmpty()) pages else pages.filter { it.key in keys }

    fun save(uri: Uri, keys: Set<Long>?, done: (String) -> Unit) = launchTask("Đang lưu PDF") {
        val list = selection(keys)
        withContext(Dispatchers.IO) {
            val os = app.contentResolver.openOutputStream(uri, "wt") ?: throw IllegalStateException("Không ghi được vào vị trí đã chọn")
            os.buffered().use { PdfEditor.write(list, it, tmp) { a, b -> busy = Busy("Đang lưu PDF", a, b) } }
        }
        done("Đã lưu ${list.size} trang")
    }

    /** Groups of pages for a split: each page, the selected pages, or ranges like "1-3, 5". */
    fun groups(mode: String, ranges: String, keys: Set<Long>): List<List<PageRef>> = when (mode) {
        "each" -> pages.map { listOf(it) }
        "selected" -> {
            val sel = pages.filter { it.key in keys }
            require(sel.isNotEmpty()) { "Hãy chọn các trang cần tách" }
            listOf(sel, pages.filter { it.key !in keys }).filter { it.isNotEmpty() }
        }
        "every" -> {
            val n = ranges.trim().toIntOrNull()?.takeIf { it > 0 } ?: throw IllegalArgumentException("Nhập số trang mỗi tệp, ví dụ 2")
            pages.chunked(n)
        }
        else -> PdfEditor.parseRanges(ranges, pages.size).map { r -> pages.subList(r.first - 1, r.last) }
    }

    fun split(groups: List<List<PageRef>>, tree: Uri?, baseName: String, share: (android.content.Intent) -> Unit, done: (String) -> Unit) = launchTask("Đang tách PDF") {
        val name = Exporter.safeName(baseName)
        val out = File(app.cacheDir, "share").apply { deleteRecursively(); mkdirs() }
        val files = withContext(Dispatchers.IO) { PdfEditor.split(groups, out, name, tmp) { a, b -> busy = Busy("Đang tách PDF", a, b) } }
        if (tree == null) { share(app.exporter.shareIntent(files, "application/pdf")); return@launchTask }
        withContext(Dispatchers.IO) {
            val dir = DocumentFile.fromTreeUri(app, tree) ?: throw IllegalStateException("Không mở được thư mục")
            files.forEachIndexed { i, f ->
                busy = Busy("Đang lưu vào thư mục", i + 1, files.size)
                val d = dir.createFile("application/pdf", f.name) ?: throw IllegalStateException("Không tạo được ${f.name}")
                app.contentResolver.openOutputStream(d.uri, "wt")!!.use { o -> f.inputStream().use { it.copyTo(o) } }
            }
        }
        done("Đã tách thành ${files.size} tệp")
    }

    fun share(keys: Set<Long>?, baseName: String, launch: (android.content.Intent) -> Unit) = launchTask("Đang chuẩn bị tệp") {
        val list = selection(keys)
        val dir = File(app.cacheDir, "share").apply { deleteRecursively(); mkdirs() }
        val f = File(dir, Exporter.safeName(baseName) + ".pdf")
        withContext(Dispatchers.IO) { PdfEditor.write(list, f, tmp) { a, b -> busy = Busy("Đang chuẩn bị tệp", a, b) } }
        launch(app.exporter.shareIntent(listOf(f), "application/pdf"))
    }

    /** Puts the pages into the library as a new scan document (to clean them and OCR them). */
    fun toLibrary(keys: Set<Long>?, baseName: String, done: (String) -> Unit) = launchTask("Đang đưa vào thư viện") {
        val list = selection(keys)
        val f = File(app.cacheDir, "tolib_${newId()}.pdf")
        try {
            withContext(Dispatchers.IO) { PdfEditor.write(list, f, tmp) { a, b -> busy = Busy("Đang chuẩn bị", a, b) } }
            val d = app.store.create(baseName.ifBlank { Exporter.defaultName("PDF") })
            app.store.import(d.id, listOf(Uri.fromFile(f))) { a, b -> busy = Busy("Đang chuyển trang thành ảnh", a, b) }
            done(d.id)
        } finally { f.delete() }
    }

    fun cancel() { task?.cancel(); busy = null }

    override fun onCleared() {
        synchronized(renderers) { renderers.values.forEach { runCatching { it.close() } }; renderers.clear() }
    }

    companion object {
        /** PDFs opened from another app ("Open with" / share), picked up when the screen opens. */
        @Volatile var pending: List<Uri> = emptyList()
        /** the open screen's model, for device tests */
        @Volatile var last: java.lang.ref.WeakReference<PdfToolsViewModel>? = null
    }
}
