package vn.t17.smartscan.ui.screens

import android.graphics.Bitmap
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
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
import vn.t17.smartscan.data.Review
import vn.t17.smartscan.data.jobSig
import java.io.File

/**
 * The review screen after a scan (and "Sửa" in a document): every page of the batch with its filter,
 * a live preview, small renderings of each filter, the Smart Cut corner frame, rotation, compare with the
 * photo, delete and retake. Nothing reaches the document until [save], except delete and retake.
 *
 * [fresh] = pages just taken or imported: the corner frame opens by itself for pictures from the phone,
 * for camera shots whose page edges are uncertain, or for every page with "Smart Cut always".
 */
class ReviewViewModel(val docId: String, ids: List<String>, val fresh: Boolean, start: Int) : ViewModel() {
    private val app = App.instance
    private val store = app.store

    inner class Item(val id: String, source: String, job: ScanJob) {
        var sourceName by mutableStateOf(source)
        val source: File get() = File(store.dir(docId), sourceName)
        var job by mutableStateOf(job)
        var detected by mutableStateOf<List<Pt>?>(null)
        var detectedConfidence = -1.0
        var cropSeen = false
        val corners: List<Pt> get() = job.quad ?: (if (job.autoCrop) detected else null) ?: FULL
    }

    val items = mutableStateListOf<Item>()
    var index by mutableIntStateOf(0); private set
    val current: Item? get() = items.getOrNull(index)
    var preview by mutableStateOf<Bitmap?>(null); private set
    /** id of the page [preview] shows */
    var previewOf by mutableStateOf<String?>(null); private set
    var working by mutableStateOf(false); private set
    var thumbs by mutableStateOf<Map<String, Bitmap>>(emptyMap()); private set
    var cropping by mutableStateOf(false)
    var applyAll by mutableStateOf(false); private set
    var message by mutableStateOf<String?>(null)
    var saving by mutableStateOf(false); private set
    private var previewJob: Job? = null
    private var thumbJob: Job? = null
    private var loadJob: Job? = null
    // before init: load() can render synchronously on Main.immediate
    var sharp by mutableStateOf<Bitmap?>(null); private set
    var sharpOf by mutableStateOf<String?>(null); private set
    private var sharpJob: Job? = null

    init {
        val d = store.doc(docId)
        ids.forEach { id -> d?.pages?.firstOrNull { it.id == id }?.let { items += Item(it.id, it.source, it.job) } }
        index = start.coerceIn(0, (items.size - 1).coerceAtLeast(0))
        load()
        // retake (new photo for a page) and pages added while this screen is open
        viewModelScope.launch {
            store.docs.collect { docs ->
                val doc = docs.firstOrNull { it.id == docId } ?: return@collect
                items.toList().forEach { item ->
                    val p = doc.pages.firstOrNull { it.id == item.id }
                    if (p == null) { items.remove(item) }
                    else if (p.source != item.sourceName) {
                        item.sourceName = p.source; item.job = p.job.copy(mode = item.job.mode, params = item.job.params)
                        item.detected = null; item.detectedConfidence = -1.0; item.cropSeen = false
                        if (item === current) load()
                    }
                }
                if (index >= items.size) index = (items.size - 1).coerceAtLeast(0)
            }
        }
    }

    /** New pages (camera "+ Thêm trang" from this screen) join the batch. */
    fun takePending() {
        val ids = Review.take(docId) ?: return
        val doc = store.doc(docId) ?: return
        val add = ids.filter { id -> items.none { it.id == id } }.mapNotNull { id -> doc.pages.firstOrNull { it.id == id } }
        if (add.isEmpty()) return
        add.forEach { p -> items += Item(p.id, p.source, if (applyAll) p.job.copy(mode = items.first().job.mode, params = items.first().job.params) else p.job) }
        select(items.size - add.size)
    }

    fun select(i: Int) {
        if (i !in items.indices || (i == index && previewOf == current?.id)) return
        index = i
        cropping = false
        preview = null; previewOf = null
        thumbs = emptyMap()
        load()
    }

    private fun load() {
        val item = current ?: return
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            if (item.job.quad == null && item.detectedConfidence < 0) {
                val det = runCatching { app.processor.detect(item.source) }.getOrNull()
                item.detectedConfidence = if (det == null || det.isFull) 0.0 else det.confidence
                item.detected = det?.takeIf { !it.isFull && it.confidence >= ScanCore.AUTO_CONF }?.quad
            }
            if (fresh && !item.cropSeen) {
                item.cropSeen = true
                val unsure = item.job.quad == null && item.detectedConfidence < ScanCore.AUTO_CONF
                if (app.settings.alwaysCorners.value || item.id in Review.imported || unsure) cropping = true
            }
            render(item, 0)
            if (!cropping) renderThumbs(item)
        }
    }

    /* ---------------- filters ---------------- */

    fun mode(m: String) {
        val params = ScanCore.MODE.getValue(m).params
        targets().forEach { it.job = it.job.copy(mode = m, params = params) }
        current?.let { render(it, 0) }
    }

    fun params(p: ScanParams, done: Boolean) {
        targets().forEach { it.job = it.job.copy(params = p) }
        current?.let { render(it, if (done) 0 else 220) }
    }

    fun resetParams() { current?.let { params(ScanCore.MODE.getValue(it.job.mode).params, true) } }

    /** "Áp dụng cho tất cả trang": the current filter goes to every page now and while it stays on. */
    fun applyToAll(on: Boolean) {
        applyAll = on
        val c = current ?: return
        if (on) items.forEach { it.job = it.job.copy(mode = c.job.mode, params = c.job.params) }
    }

    private fun targets(): List<Item> = if (applyAll) items.toList() else listOfNotNull(current)

    /* ---------------- geometry ---------------- */

    fun rotate(deg: Int) {
        val c = current ?: return
        c.job = c.job.copy(rotate = ((c.job.rotate + deg / 90) % 4 + 4) % 4, crop = null)
        render(c, 0); renderThumbs(c)
    }

    fun dragCorner(i: Int, x: Double, y: Double) {
        val c = current ?: return
        val q = c.corners.map { it.copyOf() }.toMutableList()
        q[i] = pt(x.coerceIn(0.0, 1.0), y.coerceIn(0.0, 1.0))
        c.job = c.job.copy(quad = q, autoCrop = true, skew = null)
    }

    fun dragEnd() { current?.let { render(it, 0) } }

    fun autoDetect() {
        val c = current ?: return
        viewModelScope.launch {
            val d = runCatching { app.processor.detect(c.source) }.getOrNull()?.takeIf { !it.isFull && it.confidence >= .3 }
            c.detected = d?.quad
            if (d == null) message = "Không tìm thấy mép trang rõ ràng: kéo 4 góc bằng tay"
            c.job = c.job.copy(quad = d?.quad?.map { it.copyOf() }, autoCrop = d != null, skew = null)
            render(c, 0)
        }
    }

    fun fullPage() {
        val c = current ?: return
        c.job = c.job.copy(quad = FULL.map { it.copyOf() }, autoCrop = false, skew = null)
        render(c, 0)
    }

    fun finishCrop() {
        val c = current ?: return
        if (c.job.quad == null && c.job.autoCrop) c.detected?.let { d -> c.job = c.job.copy(quad = d.map { it.copyOf() }) }
        cropping = false
        render(c, 0); renderThumbs(c)
    }

    /* ---------------- rendering ---------------- */

    /** Sharper rendering of the current page for zooming in (made on demand, dropped when the page changes). */

    fun wantSharp() {
        val item = current ?: return
        if (sharpOf == item.id && sharp != null || sharpJob?.isActive == true) return
        // a big rendering only where the app has the memory for it (old phones: 1600 px)
        val side = if (Runtime.getRuntime().maxMemory() >= 256L shl 20) 2400 else 1600
        sharpJob = viewModelScope.launch {
            try {
                val r = app.processor.preview(item.id + "#zoom", item.source, item.job, side = side)
                val b = withContext(Dispatchers.Default) { Bitmaps.toBitmap(r.image) }
                if (item === current) { sharp = b; sharpOf = item.id }
            } catch (e: CancellationException) { throw e } catch (_: Throwable) { }
        }
    }

    private fun render(item: Item, wait: Long) {
        sharpJob?.cancel(); sharp = null; sharpOf = null
        previewJob?.cancel()
        previewJob = viewModelScope.launch {
            if (wait > 0) delay(wait)
            working = true
            try {
                val r = app.processor.preview(item.id, item.source, item.job, side = 1100)
                val b = withContext(Dispatchers.Default) { Bitmaps.toBitmap(r.image) }
                if (item === current) { preview = b; previewOf = item.id }
                if (item.job.quad == null && item.job.autoCrop && item.detected == null && r.meta.quad != null) item.detected = r.meta.quad
            } catch (e: CancellationException) { throw e } catch (e: Throwable) {
                message = if (e is OutOfMemoryError) "Không đủ bộ nhớ để xem trước" else e.message ?: "Lỗi xử lý"
            } finally { working = false }
        }
    }

    /** One small picture per filter, on this page's crop and rotation. */
    private fun renderThumbs(item: Item) {
        thumbJob?.cancel()
        thumbJob = viewModelScope.launch {
            val out = LinkedHashMap<String, Bitmap>()
            val base = item.job.copy(quad = item.corners.map { it.copyOf() }, autoCrop = true)
            for (m in ScanCore.MODES) {
                try {
                    val r = app.processor.thumb(item.source, base.copy(mode = m.id, params = m.params))
                    out[m.id] = withContext(Dispatchers.Default) { Bitmaps.toBitmap(r.image) }
                    if (item === current) thumbs = LinkedHashMap(out)
                } catch (e: CancellationException) { throw e } catch (_: Throwable) { }
            }
        }
    }

    /* ---------------- saving ---------------- */

    val changed: Boolean get() {
        val d = store.doc(docId) ?: return false
        return items.any { i -> d.pages.firstOrNull { it.id == i.id }?.let { jobSig(it.job) != jobSig(i.job) } == true }
    }

    /** Writes every page's filter and corners; the pages are cleaned again in the background. */
    fun save(done: () -> Unit) {
        if (saving) return
        saving = true
        viewModelScope.launch {
            try {
                val d = store.doc(docId)
                for (i in items.toList()) {
                    val page = d?.pages?.firstOrNull { it.id == i.id } ?: continue
                    var job = i.job
                    if (job.quad == null && job.autoCrop) i.detected?.let { q -> job = job.copy(quad = q.map { it.copyOf() }) }
                    if (jobSig(job) == jobSig(page.job)) continue
                    val geometry = jobSig(page.job.copy(mode = job.mode, params = job.params)) != jobSig(job)
                    store.setJob(docId, i.id, job)
                    if (geometry && page.ocr != null) store.setOcr(docId, i.id, null)
                    app.processor.forget(i.id)
                }
                items.forEach { Review.imported -= it.id }
                done()
            } finally { saving = false }
        }
    }

    /** Removes the current page from the document (it is gone from the batch too). */
    fun deleteCurrent(done: () -> Unit) {
        val c = current ?: return
        viewModelScope.launch {
            store.update(docId) { d -> d.copy(pages = d.pages.filter { it.id != c.id }) }
            items.remove(c)
            if (items.isEmpty()) { done(); return@launch }
            index = index.coerceAtMost(items.size - 1)
            preview = null; previewOf = null; thumbs = emptyMap()
            load()
        }
    }

    companion object {
        val FULL: List<Pt> = listOf(pt(0.0, 0.0), pt(1.0, 0.0), pt(1.0, 1.0), pt(0.0, 1.0))
    }
}
