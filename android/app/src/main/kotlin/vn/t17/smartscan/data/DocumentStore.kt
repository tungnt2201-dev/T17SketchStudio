package vn.t17.smartscan.data

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.provider.OpenableColumns
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import vn.t17.scan.core.ScanCore
import vn.t17.scan.core.ScanJob
import vn.t17.scan.enhance.Bitmaps
import vn.t17.scan.enhance.PageProcessor
import vn.t17.scan.ocr.OcrPage
import vn.t17.scan.pdf.PdfRender
import java.io.File
import kotlin.math.max

/** Background work shown to the user: what is running and how far it is. */
data class WorkState(val label: String, val done: Int, val total: Int)

/**
 * The library: one folder per document (doc.json + pictures) in app storage. All writes go through one
 * mutex; cleaning of new or changed pages runs in a background queue, one page at a time.
 */
class DocumentStore(private val context: Context, private val processor: PageProcessor, private val settings: Settings) {
    private val root = File(context.filesDir, "docs").apply { mkdirs() }
    private val lock = Mutex()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val _docs = MutableStateFlow<List<ScanDocument>>(emptyList())
    val docs: StateFlow<List<ScanDocument>> = _docs.asStateFlow()
    private val _work = MutableStateFlow<WorkState?>(null)
    val work: StateFlow<WorkState?> = _work.asStateFlow()
    private var queue: Job? = null

    init {
        scope.launch { load(); kick() }
    }

    fun dir(doc: ScanDocument) = File(root, doc.id)
    fun dir(docId: String) = File(root, docId)
    fun file(docId: String, name: String?) = name?.let { File(dir(docId), it) }
    fun doc(id: String) = _docs.value.firstOrNull { it.id == id }

    private suspend fun load() = withContext(Dispatchers.IO) {
        val list = (root.listFiles() ?: emptyArray()).mapNotNull { d ->
            val f = File(d, "doc.json")
            if (!f.isFile) null else runCatching { docOf(JSONObject(f.readText())) }.getOrNull()
        }.sortedByDescending { it.updated }
        _docs.value = list
    }

    private fun persist(d: ScanDocument) {
        val dir = dir(d).apply { mkdirs() }
        val tmp = File(dir, "doc.json.tmp")
        tmp.writeText(docJson(d).toString())
        if (!tmp.renameTo(File(dir, "doc.json"))) { tmp.copyTo(File(dir, "doc.json"), true); tmp.delete() }
    }

    /** Applies [change] to the stored document and saves it. */
    suspend fun update(id: String, touch: Boolean = true, change: (ScanDocument) -> ScanDocument): ScanDocument? = lock.withLock {
        val cur = _docs.value.firstOrNull { it.id == id } ?: return@withLock null
        val next = change(cur).let { if (touch) it.copy(updated = System.currentTimeMillis()) else it }
        withContext(Dispatchers.IO) { persist(next) }
        _docs.update { l -> (l.map { if (it.id == id) next else it }).sortedByDescending { it.updated } }
        next
    }.also { kick() }

    suspend fun create(name: String): ScanDocument = lock.withLock {
        val d = ScanDocument(name = name)
        withContext(Dispatchers.IO) { persist(d) }
        _docs.update { listOf(d) + it }
        d
    }

    suspend fun delete(ids: Collection<String>) = lock.withLock {
        withContext(Dispatchers.IO) { ids.forEach { File(root, it).deleteRecursively() } }
        _docs.update { l -> l.filter { it.id !in ids } }
    }

    /** Space used: documents (photos, clean pages, OCR) and the cache (exports, previews, temp files). */
    suspend fun usage(): Pair<Long, Long> = withContext(Dispatchers.IO) {
        fun size(f: File): Long = if (f.isFile) f.length() else (f.listFiles() ?: emptyArray()).sumOf { size(it) }
        size(root) to (size(context.cacheDir) + (context.externalCacheDir?.let { size(it) } ?: 0L))
    }

    /** Documents not changed for [days] days. */
    fun olderThan(days: Int): List<ScanDocument> {
        val t = System.currentTimeMillis() - days * 86_400_000L
        return _docs.value.filter { it.updated < t }
    }

    /** Exports, previews and temp files (made again when needed). */
    suspend fun clearCache() = withContext(Dispatchers.IO) {
        context.cacheDir.listFiles()?.forEach { it.deleteRecursively() }
        context.externalCacheDir?.listFiles()?.forEach { it.deleteRecursively() }
        processor.clear()
    }

    suspend fun rename(id: String, name: String) = update(id) { it.copy(name = name.trim().ifEmpty { it.name }) }

    private fun newJob(): ScanJob = ScanCore.defaultJob(settings.defaultMode.value)

    /** Adds photos already in app storage (moved into the document folder). */
    suspend fun addPhotos(docId: String, files: List<File>): ScanDocument? {
        val pages = withContext(Dispatchers.IO) {
            files.map { f ->
                val id = newId()
                val dest = File(dir(docId), "src_$id.jpg")
                dest.parentFile?.mkdirs()
                if (!f.renameTo(dest)) { f.copyTo(dest, true); f.delete() }
                ScanPage(id = id, source = dest.name, job = newJob())
            }
        }
        return update(docId) { it.copy(pages = it.pages + pages) }
    }

    /** Imports pictures and PDFs picked with the system picker. PDF pages are rendered to pictures. */
    suspend fun import(docId: String, uris: List<Uri>, progress: (Int, Int) -> Unit = { _, _ -> }): ScanDocument? {
        val added = ArrayList<ScanPage>()
        withContext(Dispatchers.IO) {
            uris.forEachIndexed { k, uri ->
                val mime = context.contentResolver.getType(uri) ?: ""
                val name = displayName(uri) ?: (if (uri.scheme == "file") uri.lastPathSegment else null) ?: ""
                if (mime == "application/pdf" || name.lowercase().endsWith(".pdf")) {
                    val tmp = File(context.cacheDir, "import_${newId()}.pdf")
                    try {
                        Bitmaps.copyUri(context, uri, tmp)
                        PdfRender(tmp).use { r ->
                            for (i in 0 until r.pageCount) {
                                val id = newId()
                                val b = r.render(i, settings.importPdfSide)
                                val dest = File(dir(docId), "src_$id.jpg")
                                Bitmaps.saveJpeg(b, dest, 92); b.recycle()
                                // a PDF page is already flat: no page detection, gentle cleaning
                                added.add(ScanPage(id = id, source = dest.name, job = newJob().copy(autoCrop = false, deskew = false)))
                                progress(i + 1, r.pageCount)
                            }
                        }
                    } finally { tmp.delete() }
                } else {
                    val id = newId()
                    val ext = when { mime.contains("png") -> "png"; mime.contains("webp") -> "webp"; else -> "jpg" }
                    val dest = File(dir(docId), "src_$id.$ext")
                    Bitmaps.copyUri(context, uri, dest)
                    runCatching { Bitmaps.size(dest) }.getOrNull()?.takeIf { it.first > 0 } ?: run { dest.delete(); throw IllegalArgumentException("Không đọc được ảnh ${name.ifEmpty { uri.lastPathSegment }}") }
                    added.add(ScanPage(id = id, source = dest.name, job = newJob()))
                }
                progress(k + 1, uris.size)
            }
        }
        return update(docId) { it.copy(pages = it.pages + added) }
    }

    fun displayName(uri: Uri): String? = runCatching {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
    }.getOrNull()

    suspend fun setJob(docId: String, pageId: String, job: ScanJob) = update(docId) { d -> d.copy(pages = d.pages.map { if (it.id == pageId) it.copy(job = job, error = null) else it }) }

    /** Retake: the page keeps its place and filter, gets the new photo and finds its corners again. */
    suspend fun replaceSource(docId: String, pageId: String, photo: File) {
        val name = withContext(Dispatchers.IO) {
            val n = "src_${newId()}.jpg"
            val dest = File(dir(docId), n)
            if (!photo.renameTo(dest)) { photo.copyTo(dest, true); photo.delete() }
            n
        }
        update(docId) { d -> d.copy(pages = d.pages.map { if (it.id == pageId) it.copy(source = name, job = it.job.copy(quad = null, autoCrop = true, skew = null, crop = null), out = null, thumb = null, outSig = null, ocr = null, error = null) else it }) }
        processor.forget(pageId)
        kick()
    }

    suspend fun setOcr(docId: String, pageId: String, ocr: OcrPage?) = update(docId) { d -> d.copy(pages = d.pages.map { if (it.id == pageId) it.copy(ocr = ocr) else it }) }

    suspend fun setPages(docId: String, pages: List<ScanPage>) = update(docId) { it.copy(pages = pages) }

    /** Removes files no page refers to any more (after delete + undo history is gone). */
    suspend fun cleanFiles(docId: String, keep: Collection<ScanPage>) = withContext(Dispatchers.IO) {
        val names = keep.flatMap { it.files() }.toSet() + "doc.json"
        val now = System.currentTimeMillis()
        // files being written (".tmp") or just made by the cleaning queue are left alone
        dir(docId).listFiles()?.forEach { if (it.name !in names && !it.name.endsWith(".tmp") && now - it.lastModified() > 60_000) it.delete() }
    }

    /** After an editing session: delete pictures that no page of the document refers to. */
    fun cleanLater(docId: String) {
        scope.launch { lock.withLock { doc(docId)?.let { cleanFiles(docId, it.pages) } } }
    }

    /* ---------------- background cleaning queue ---------------- */

    fun kick() {
        if (queue?.isActive == true) return
        queue = scope.launch {
            while (true) {
                val todo = _docs.value.flatMap { d -> d.pages.filter { !it.ready && it.error == null }.map { d.id to it } }
                if (todo.isEmpty()) break
                val total = todo.size
                for ((i, pair) in todo.withIndex()) {
                    val (docId, page) = pair
                    _work.value = WorkState("Đang làm sạch trang", i + 1, total)
                    render(docId, page)
                }
            }
            _work.value = null
        }
    }

    private suspend fun render(docId: String, page: ScanPage) {
        val src = File(dir(docId), page.source)
        try {
            val r = processor.full(src, page.job)
            val outName = "out_${page.id}.jpg"; val thName = "th_${page.id}.jpg"
            withContext(Dispatchers.IO) {
                val b = Bitmaps.toBitmap(r.image)
                try {
                    Bitmaps.saveJpeg(b, File(dir(docId), outName), settings.jpegQuality.value)
                    val s = 360f / max(b.width, b.height)
                    val t = Bitmap.createScaledBitmap(b, max(1, (b.width * s).toInt()), max(1, (b.height * s).toInt()), true)
                    Bitmaps.saveJpeg(t, File(dir(docId), thName), 85); t.recycle()
                } finally { b.recycle() }
            }
            // keep what was measured so the editor shows the same corners and export is reproducible
            update(docId, touch = false) { d ->
                d.copy(pages = d.pages.map { p ->
                    if (p.id != page.id || p.sig != page.sig) p else {
                        val j = p.job.copy(quad = p.job.quad ?: r.meta.quad, autoCrop = if (p.job.quad == null && r.meta.quad == null) false else p.job.autoCrop, skew = p.job.skew ?: r.meta.skew)
                        p.copy(job = j, out = outName, thumb = thName, outSig = jobSig(j), error = null)
                    }
                })
            }
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Throwable) {
            update(docId, touch = false) { d -> d.copy(pages = d.pages.map { if (it.id == page.id) it.copy(error = e.message ?: "Lỗi xử lý ảnh") else it }) }
        }
    }

    /** Quick upright thumbnail of the source when the cleaned one is not ready yet. */
    fun sourceThumb(docId: String, p: ScanPage): Bitmap? = runCatching { Bitmaps.decode(File(dir(docId), p.source), 360) }.getOrNull()

    fun retry(docId: String, pageId: String) {
        scope.launch { update(docId, touch = false) { d -> d.copy(pages = d.pages.map { if (it.id == pageId) it.copy(error = null) else it }) } }
    }
}
