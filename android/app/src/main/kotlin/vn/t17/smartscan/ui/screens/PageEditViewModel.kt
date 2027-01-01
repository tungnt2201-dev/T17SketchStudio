package vn.t17.smartscan.ui.screens

import android.graphics.Bitmap
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import vn.t17.scan.core.Pt
import vn.t17.scan.core.ScanCore
import vn.t17.scan.core.ScanJob
import vn.t17.scan.core.ScanParams
import vn.t17.scan.core.pt
import vn.t17.scan.enhance.Bitmaps
import vn.t17.smartscan.App
import vn.t17.smartscan.data.jobSig
import java.io.File

/**
 * Editing of one page: corners, rotation, cleaning mode and sliders, with a live preview (cached slow
 * stages, so a slider move only re-runs the cheap ones). Nothing is saved until [apply].
 */
class PageEditViewModel(val docId: String, val pageId: String, private val review: Boolean = false) : ViewModel() {
    private val app = App.instance
    private val store = app.store
    private val page = store.doc(docId)?.pages?.firstOrNull { it.id == pageId }
    val source: File? = page?.let { File(store.dir(docId), it.source) }
    private val original: ScanJob? = page?.job
    var job by mutableStateOf(page?.job ?: ScanCore.defaultJob("document")); private set
    var preview by mutableStateOf<Bitmap?>(null); private set
    var working by mutableStateOf(false); private set
    var error by mutableStateOf<String?>(null)
    /** auto-detected corners shown before the user moves any */
    var detected by mutableStateOf<List<Pt>?>(null); private set
    private val undo = ArrayDeque<ScanJob>()
    private val redo = ArrayDeque<ScanJob>()
    var canUndo by mutableStateOf(false); private set
    var canRedo by mutableStateOf(false); private set
    private var previewJob: Job? = null
    private var detectJob: Job? = null
    val changed get() = original == null || jobSig(original) != jobSig(job)

    init {
        // Smart Cut review: the filter chosen for an earlier page of the same batch is offered again
        val c = carry
        if (review && c != null && page != null) job = job.copy(mode = c.first, params = c.second)
        if (source != null) detectJob = viewModelScope.launch {
            if (job.quad == null) detected = runCatching { app.processor.detect(source) }.getOrNull()?.takeIf { !it.isFull }?.quad
            render(0)
        }
    }

    /** Corners shown in the crop view: the saved ones, else detected, else the whole photo. */
    val corners: List<Pt> get() = job.quad ?: (if (job.autoCrop) detected else null) ?: FULL

    private fun set(next: ScanJob, history: Boolean = true, wait: Long = 160) {
        if (jobSig(next) == jobSig(job)) return
        if (history) { undo.addLast(job); if (undo.size > 60) undo.removeFirst(); redo.clear(); flags() }
        job = next
        render(wait)
    }

    private fun flags() { canUndo = undo.isNotEmpty(); canRedo = redo.isNotEmpty() }
    fun undo() { val j = undo.removeLastOrNull() ?: return; redo.addLast(job); flags(); job = j; render(0) }
    fun redo() { val j = redo.removeLastOrNull() ?: return; undo.addLast(job); flags(); job = j; render(0) }

    /** While dragging a corner nothing is rendered; the history step is made once at the end. */
    private var dragStart: ScanJob? = null
    fun dragCorner(i: Int, x: Double, y: Double) {
        if (dragStart == null) dragStart = job
        val q = corners.map { it.copyOf() }.toMutableList()
        q[i] = pt(x.coerceIn(0.0, 1.0), y.coerceIn(0.0, 1.0))
        job = job.copy(quad = q, autoCrop = true, skew = null)
    }
    fun dragEnd() {
        val s = dragStart ?: return
        dragStart = null
        undo.addLast(s); redo.clear(); flags()
        render(0)
    }

    fun fullPage() = set(job.copy(quad = FULL.map { it.copyOf() }, autoCrop = false, skew = null))
    fun autoDetect() {
        val src = source ?: return
        viewModelScope.launch {
            val d = runCatching { app.processor.detect(src) }.getOrNull()
            detected = d?.takeIf { !it.isFull }?.quad
            if (detected == null) error = "Không tìm thấy mép trang rõ ràng: kéo 4 góc bằng tay"
            set(job.copy(quad = detected?.map { it.copyOf() }, autoCrop = detected != null, skew = null))
        }
    }

    fun rotate(deg: Int) = set(job.copy(rotate = ((job.rotate + deg / 90) % 4 + 4) % 4, crop = null))
    /** Slider moves: shown live, one history step when the finger lifts. */
    private var liveStart: ScanJob? = null
    private fun live(next: ScanJob, done: Boolean) {
        if (liveStart == null) liveStart = job
        job = next
        if (!done) { render(260); return }
        val s = liveStart!!
        liveStart = null
        if (jobSig(s) != jobSig(job)) { undo.addLast(s); redo.clear(); flags() }
        render(0)
    }
    fun angle(a: Double, done: Boolean) = live(job.copy(angle = a), done)
    fun deskew(on: Boolean) = set(job.copy(deskew = on, skew = null))
    fun aspect(a: String) = set(job.copy(aspect = a))
    fun curve(on: Boolean) = set(job.copy(curve = if (on) "auto" else "off"))
    fun mode(m: String) = set(job.copy(mode = m, params = ScanCore.MODE.getValue(m).params))
    fun params(p: ScanParams, done: Boolean = true) = live(job.copy(params = p), done)
    fun resetParams() = set(job.copy(params = ScanCore.MODE.getValue(job.mode).params))

    private fun render(wait: Long) {
        val src = source ?: return
        previewJob?.cancel()
        previewJob = viewModelScope.launch {
            if (wait > 0) delay(wait)
            working = true
            try {
                val r = app.processor.preview(pageId, src, job, side = 1100)
                val b = withContext(Dispatchers.Default) { Bitmaps.toBitmap(r.image) }
                preview = b
                if (job.quad == null && job.autoCrop && r.meta.quad != null && detected == null) detected = r.meta.quad
                error = null
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) {
                error = if (e is OutOfMemoryError) "Không đủ bộ nhớ để xem trước" else e.message ?: "Lỗi xử lý"
            } finally { working = false }
        }
    }

    /** Saves the edit; the page is cleaned again at full size in the background. */
    fun apply(done: () -> Unit) { viewModelScope.launch {
        // Smart Cut review: save the corners that were shown (wait for the edge search if still running)
        if (review && job.quad == null && job.autoCrop) {
            detectJob?.join()
            detected?.let { d -> job = job.copy(quad = d.map { it.copyOf() }) }
        }
        val o = original
        if (o == null || !changed) { done(); return@launch }
        val geometry = jobSig(o.copy(params = job.params, mode = job.mode)) != jobSig(job)
        run {
            store.setJob(docId, pageId, job)
            // OCR boxes no longer fit when the page shape changed
            if (geometry) store.setOcr(docId, pageId, null)
            app.processor.forget(pageId)
            done()
        }
    } }

    companion object {
        /** mode + params kept for the next pages of a Smart Cut review ("same filter for the next pages") */
        var carry: Pair<String, ScanParams>? = null
        val FULL: List<Pt> = listOf(pt(0.0, 0.0), pt(1.0, 0.0), pt(1.0, 1.0), pt(0.0, 1.0))
    }
}
