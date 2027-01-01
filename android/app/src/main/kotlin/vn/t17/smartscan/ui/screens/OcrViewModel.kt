package vn.t17.smartscan.ui.screens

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
import vn.t17.scan.ocr.OcrPage
import vn.t17.scan.ocrandroid.EngineChoice
import vn.t17.smartscan.App
import vn.t17.smartscan.data.ScanPage
import java.io.File

/** OCR of one page: run with an engine, review line by line, edit, confirm, copy. Edits are saved at once. */
class OcrViewModel(val docId: String, val pageId: String) : ViewModel() {
    private val app = App.instance
    private val store = app.store
    val page = store.docs.map { l -> l.firstOrNull { it.id == docId }?.pages?.firstOrNull { it.id == pageId } }
        .stateIn(viewModelScope, SharingStarted.Eagerly, store.doc(docId)?.pages?.firstOrNull { it.id == pageId })
    var engine by mutableStateOf(app.settings.ocrEngine.value)
    var layout by mutableStateOf(app.settings.ocrLayout.value)
    fun chooseLayout(l: String) { layout = l; app.settings.ocrLayout.set(l) }
    val choices: List<EngineChoice> = app.ocr.choices()
    var busy by mutableStateOf<Busy?>(null); private set
    var message by mutableStateOf<String?>(null)
    private var task: Job? = null

    fun imageFile(p: ScanPage?): File? = p?.takeIf { it.ready }?.out?.let { File(store.dir(docId), it) }

    /** Engine that will actually read this page (Auto picks VietOCR for handwriting when installed). */
    fun resolvedLabel(): String = app.ocr.label(app.ocr.resolve(engine, page.value?.job?.mode))

    fun run() {
        val p = page.value ?: return
        val f = imageFile(p) ?: run { message = "Trang đang được làm sạch, hãy đợi một chút"; return }
        if (task?.isActive == true) return
        task = viewModelScope.launch {
            busy = Busy("Đang nhận dạng chữ", 0, 0)
            try {
                val r = app.ocr.read(f, engine, p.job.mode, layout) { a, b -> busy = Busy(if (layout != "text") "Đang đọc" else "Đang đọc dòng", a, b) }
                val next = OcrPage.carryOver(r, page.value?.ocr)
                store.setOcr(docId, pageId, next)
                message = if (next.lines.isEmpty()) "Không tìm thấy chữ trên trang" else "Đọc được ${next.lines.size} dòng trong ${"%.1f".format(r.ms / 1000.0)} giây"
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) {
                message = "OCR lỗi: " + (if (e is OutOfMemoryError) "không đủ bộ nhớ" else e.message)
            } finally { busy = null }
        }
    }

    fun cancel() { task?.cancel(); busy = null }

    private fun save(change: (OcrPage) -> OcrPage) {
        val o = page.value?.ocr ?: return
        viewModelScope.launch { store.setOcr(docId, pageId, change(o)) }
    }

    fun edit(i: Int, text: String) = save { it.edit(i, text) }
    fun confirm(i: Int, on: Boolean) = save { it.confirm(i, on) }
    fun setAll(text: String) = save { it.withText(text) }
    fun confirmAll() = save { o -> o.lines.indices.fold(o) { p, i -> p.confirm(i) } }
    fun clear() { viewModelScope.launch { store.setOcr(docId, pageId, null) } }
}
