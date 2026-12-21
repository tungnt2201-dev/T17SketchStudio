package vn.t17.smartscan.data

import kotlinx.coroutines.flow.MutableStateFlow
import vn.t17.smartscan.App

/**
 * Smart Cut review after photos are taken or imported: the new photo pages, waiting for the document
 * screen to open the corner frame for each of them (then the filter choice) before anything else.
 */
object Review {
    /** (document id, new page ids) */
    val pending = MutableStateFlow<Pair<String, List<String>>?>(null)

    fun pageIds(docId: String): Set<String> = App.instance.store.doc(docId)?.pages?.map { it.id }?.toSet() ?: emptySet()

    /** Queues the pages added to [docId] since [before]; PDF pages (already flat) are left out. */
    fun queueNew(docId: String, before: Set<String>) {
        val app = App.instance
        if (!app.settings.reviewCorners.value) return
        val ids = app.store.doc(docId)?.pages?.filter { it.id !in before && (it.job.autoCrop || it.job.deskew) }?.map { it.id } ?: return
        if (ids.isNotEmpty()) pending.value = docId to ids
    }

    fun take(docId: String): List<String>? {
        val p = pending.value ?: return null
        if (p.first != docId) return null
        pending.value = null
        return p.second
    }
}
