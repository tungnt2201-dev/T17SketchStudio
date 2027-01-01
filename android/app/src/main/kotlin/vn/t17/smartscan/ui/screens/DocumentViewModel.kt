package vn.t17.smartscan.ui.screens

import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import vn.t17.scan.export.ExportFormat
import vn.t17.scan.export.ExportPage
import vn.t17.scan.pdf.PdfPageSize
import vn.t17.scan.pdf.ScanPdfOptions
import vn.t17.smartscan.App
import vn.t17.smartscan.data.ScanPage
import java.io.File

/** Long task of a screen: label, progress, and how to stop it. */
data class Busy(val label: String, val done: Int = 0, val total: Int = 0)

/**
 * One document: page order, rotation, deletion with undo / redo (snapshots of the page list), OCR of
 * every page, export. Page pictures are never deleted while an undo step can still bring them back.
 */
class DocumentViewModel(val docId: String) : ViewModel() {
    private val app = App.instance
    private val store = app.store
    val doc = store.docs.map { l -> l.firstOrNull { it.id == docId } }.stateIn(viewModelScope, SharingStarted.Eagerly, store.doc(docId))
    private val undo = ArrayDeque<List<ScanPage>>()
    private val redo = ArrayDeque<List<ScanPage>>()
    var canUndo by mutableStateOf(false); private set
    var canRedo by mutableStateOf(false); private set
    var busy by mutableStateOf<Busy?>(null); private set
    var message by mutableStateOf<String?>(null)
    private var task: Job? = null

    private fun pages() = doc.value?.pages ?: emptyList()

    private fun commit(next: List<ScanPage>) {
        val cur = pages()
        if (cur == next) return
        undo.addLast(cur); if (undo.size > 50) undo.removeFirst()
        redo.clear()
        flags()
        viewModelScope.launch { store.setPages(docId, next) }
    }

    private fun flags() { canUndo = undo.isNotEmpty(); canRedo = redo.isNotEmpty() }

    fun undo() {
        val prev = undo.removeLastOrNull() ?: return
        redo.addLast(pages()); flags()
        viewModelScope.launch { store.setPages(docId, prev) }
    }

    fun redo() {
        val next = redo.removeLastOrNull() ?: return
        undo.addLast(pages()); flags()
        viewModelScope.launch { store.setPages(docId, next) }
    }

    fun reorder(ids: List<String>) {
        val byId = pages().associateBy { it.id }
        val next = ids.mapNotNull { byId[it] }
        if (next.size == pages().size) commit(next)
    }

    fun rotate(ids: Set<String>, deg: Int) = commit(pages().map { p ->
        if (p.id !in ids) p else p.copy(job = p.job.copy(rotate = ((p.job.rotate + deg / 90) % 4 + 4) % 4, crop = null), ocr = null)
    })

    fun delete(ids: Set<String>) = commit(pages().filter { it.id !in ids })

    fun duplicate(ids: Set<String>) = commit(pages().flatMap { p -> if (p.id in ids) listOf(p, p.copy(id = vn.t17.smartscan.data.newId(), out = null, thumb = null, outSig = null)) else listOf(p) })

    fun setMode(ids: Set<String>, mode: String) = commit(pages().map { p ->
        if (p.id !in ids) p else p.copy(job = p.job.copy(mode = mode, params = vn.t17.scan.core.ScanCore.MODE.getValue(mode).params), ocr = null)
    })

    fun rename(name: String) { viewModelScope.launch { store.rename(docId, name) } }

    fun import(uris: List<Uri>) {
        task = viewModelScope.launch {
            busy = Busy("Đang nhập tệp", 0, uris.size)
            val before = vn.t17.smartscan.data.Review.pageIds(docId)
            try { store.import(docId, uris) { a, b -> busy = Busy("Đang nhập tệp", a, b) }; vn.t17.smartscan.data.Review.queueNew(docId, before, fromPhone = true) }
            catch (e: Exception) { message = e.message ?: "Không nhập được tệp" }
            finally { busy = null }
        }
    }

    /** OCR of the pages (all, or the selected ones) that are ready; pages already read are skipped unless [again]. */
    fun ocrAll(ids: Set<String>?, again: Boolean = false) {
        if (task?.isActive == true) return
        task = viewModelScope.launch {
            val list = pages().filter { (ids == null || it.id in ids) && (again || it.ocr == null) }
            val notReady = list.count { !it.ready }
            val todo = list.filter { it.ready }
            if (todo.isEmpty()) { message = if (notReady > 0) "Trang đang được làm sạch, hãy đợi một chút" else "Các trang đã có kết quả OCR"; return@launch }
            val engine = app.settings.ocrEngine.value
            var failed = 0
            for ((i, p) in todo.withIndex()) {
                busy = Busy("Đang nhận dạng chữ (OCR) trang", i + 1, todo.size)
                try {
                    val r = app.ocr.read(File(store.dir(docId), p.out!!), engine, p.job.mode, app.settings.ocrLayout.value)
                    store.setOcr(docId, p.id, vn.t17.scan.ocr.OcrPage.carryOver(r, p.ocr))
                } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) { failed++; message = "OCR lỗi: ${e.message}" }
            }
            busy = null
            if (failed == 0) message = "Đã OCR ${todo.size} trang" + if (notReady > 0) " ($notReady trang chưa xử lý xong)" else ""
        }
    }

    /** Word / Excel / TXT: pages that were never read are read first (same engine and layout as the OCR button). */
    private suspend fun readMissing(ids: Set<String>?) {
        val todo = pages().filter { (ids.isNullOrEmpty() || it.id in ids) && it.ready && it.ocr == null }
        val engine = app.settings.ocrEngine.value
        for ((i, p) in todo.withIndex()) {
            busy = Busy("Đang đọc chữ trước khi xuất", i + 1, todo.size)
            try {
                val r = app.ocr.read(File(store.dir(docId), p.out!!), engine, p.job.mode, app.settings.ocrLayout.value)
                store.setOcr(docId, p.id, vn.t17.scan.ocr.OcrPage.carryOver(r, p.ocr))
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Throwable) { }
        }
    }

    fun cancel() { task?.cancel(); busy = null }

    fun exportPages(ids: Set<String>?): List<ExportPage> = pages().filter { (ids.isNullOrEmpty() || it.id in ids) && it.ready }.map { ExportPage(File(store.dir(docId), it.out!!), it.ocr) }

    fun pdfOptions(): ScanPdfOptions = ScanPdfOptions(
        pageSize = runCatching { PdfPageSize.valueOf(app.settings.pdfPageSize.value) }.getOrDefault(PdfPageSize.A4),
        jpegQuality = app.settings.jpegQuality.value, dpi = app.settings.pdfDpi.value,
    )

    private fun checkPages(pages: List<ExportPage>, format: ExportFormat): Boolean {
        val all = pages()
        if (pages.isEmpty()) { message = "Chưa có trang nào xử lý xong để xuất"; return false }
        if (pages.size < all.size && all.any { !it.ready }) message = "Lưu ý: ${all.count { !it.ready }} trang chưa xử lý xong không được xuất"
        return true
    }

    fun exportTo(uri: Uri, format: ExportFormat, ids: Set<String>?, name: String, onDone: (String) -> Unit) {
        val pages = exportPages(ids)
        if (!checkPages(pages, format)) return
        task = viewModelScope.launch {
            busy = Busy("Đang xuất ${format.label}", 0, pages.size)
            try {
                val list = if (format.needsText) { readMissing(ids); exportPages(ids) } else pages
                if (format.needsText && list.none { it.ocr?.text?.isNotBlank() == true }) { message = "Không đọc được chữ nào trên các trang"; return@launch }
                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                    app.exporter.saveToUri(uri, format, list, name, pdfOptions()) { a, b -> busy = Busy("Đang xuất ${format.label}", a, b) }
                }
                onDone("Đã lưu $name.${format.ext}")
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) { message = "Xuất lỗi: ${e.message}" } finally { busy = null }
        }
    }

    fun exportToFolder(tree: Uri, format: ExportFormat, ids: Set<String>?, name: String, onDone: (String) -> Unit) {
        val pages = exportPages(ids)
        if (!checkPages(pages, format)) return
        task = viewModelScope.launch {
            busy = Busy("Đang lưu ảnh", 0, pages.size)
            try {
                val n = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                    app.exporter.saveToFolder(tree, format, pages, name, app.settings.jpegQuality.value) { a, b -> busy = Busy("Đang lưu ảnh", a, b) }
                }
                onDone("Đã lưu $n ảnh")
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) { message = "Lưu lỗi: ${e.message}" } finally { busy = null }
        }
    }

    fun share(format: ExportFormat, ids: Set<String>?, name: String, launch: (android.content.Intent) -> Unit) {
        val pages = exportPages(ids)
        if (!checkPages(pages, format)) return
        task = viewModelScope.launch {
            busy = Busy("Đang chuẩn bị tệp", 0, pages.size)
            try {
                val list = if (format.needsText) { readMissing(ids); exportPages(ids) } else pages
                if (format.needsText && list.none { it.ocr?.text?.isNotBlank() == true }) { message = "Không đọc được chữ nào trên các trang"; return@launch }
                val files = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                    app.exporter.forShare(format, list, name, pdfOptions()) { a, b -> busy = Busy("Đang chuẩn bị tệp", a, b) }
                }
                launch(app.exporter.shareIntent(files, format.mime))
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) { message = "Lỗi: ${e.message}" } finally { busy = null }
        }
    }

    override fun onCleared() {
        // undo history ends with the screen: drop picture files no page uses any more
        if (doc.value != null) store.cleanLater(docId)
    }
}
