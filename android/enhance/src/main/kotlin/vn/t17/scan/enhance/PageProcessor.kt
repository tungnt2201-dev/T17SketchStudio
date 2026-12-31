package vn.t17.scan.enhance

import android.graphics.Bitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import vn.t17.scan.core.PageDetection
import vn.t17.scan.core.PageDetector
import vn.t17.scan.core.Raster
import vn.t17.scan.core.ScanCache
import vn.t17.scan.core.ScanCore
import vn.t17.scan.core.ScanJob
import vn.t17.scan.core.ScanResult
import java.io.File
import java.util.LinkedHashMap
import kotlin.math.roundToInt

/**
 * Runs Smart Scan on pages off the main thread. At most [parallel] pages at a time, so a 50-page batch
 * never holds more than a couple of full-size photos in memory; out-of-memory falls back to a smaller size.
 */
class PageProcessor(private val fullSide: Int, parallel: Int = 1) {
    private val gate = Semaphore(parallel)
    private val sources = object : LinkedHashMap<String, Raster>(4, .75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Raster>?) = size > 3
    }
    private val caches = object : LinkedHashMap<String, ScanCache>(4, .75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, ScanCache>?) = size > 3
    }

    /** Drops the decoded photos and cached stages (after a clean-up of the app's data). */
    fun clear() { synchronized(sources) { sources.clear() }; synchronized(caches) { caches.clear() } }

    /** The source photo at preview size (cached: slider moves do not decode again). */
    fun previewSource(file: File, side: Int): Raster = synchronized(sources) {
        val key = file.absolutePath + "@" + side + "@" + file.lastModified()
        sources[key] ?: Bitmaps.decodeRaster(file, side).also { sources[key] = it }
    }

    suspend fun detect(file: File): PageDetection = withContext(Dispatchers.Default) {
        PageDetector.detect(previewSource(file, 1400))
    }

    /** Fast preview (long side [side]) with the slow stages cached per page. */
    suspend fun preview(pageId: String, file: File, job: ScanJob, side: Int = 1200): ScanResult = withContext(Dispatchers.Default) {
        val src = previewSource(file, (side * 1.25).roundToInt())
        val cache = synchronized(caches) { caches.getOrPut(pageId) { ScanCache() } }
        val ctx = currentCoroutineContext()
        synchronized(cache) { ScanCore.processPage(src, job, side, cache) { ctx.ensureActive() } }
    }

    /** A small rendering of [job] (filter strip thumbnails): no cache, about [side] px on the long side. */
    suspend fun thumb(file: File, job: ScanJob, side: Int = 220): ScanResult = withContext(Dispatchers.Default) {
        val src = previewSource(file, (side * 1.25).roundToInt())
        val ctx = currentCoroutineContext()
        ScanCore.processPage(src, job, side, null) { ctx.ensureActive() }
    }

    /** Full quality page; retries smaller on out-of-memory. */
    suspend fun full(file: File, job: ScanJob): ScanResult = gate.withPermit {
        withContext(Dispatchers.Default) {
            val ctx = currentCoroutineContext()
            var side = fullSide
            var last: Throwable? = null
            repeat(3) {
                try {
                    val src = Bitmaps.decodeRaster(file, (side * 1.3).roundToInt())
                    return@withContext ScanCore.processPage(src, job, side) { ctx.ensureActive() }
                } catch (e: OutOfMemoryError) {
                    last = e
                    synchronized(sources) { sources.clear() }
                    System.gc()
                    side = (side * .7).roundToInt()
                }
            }
            throw IllegalStateException("Không đủ bộ nhớ để xử lý trang này", last)
        }
    }

    fun forget(pageId: String) { synchronized(caches) { caches.remove(pageId) } }

    fun trim() {
        synchronized(sources) { sources.clear() }
        synchronized(caches) { caches.clear() }
    }

    companion object {
        fun bitmap(r: ScanResult): Bitmap = Bitmaps.toBitmap(r.image)
        fun blocking(block: suspend () -> Unit) = runBlocking { block() }
    }
}
