package vn.t17.smartscan.data

import kotlinx.coroutines.flow.MutableStateFlow
import vn.t17.smartscan.App

/**
 * New pages waiting for the review screen (filters, Smart Cut corners) right after they were taken or
 * imported. Pictures imported from the phone always get the corner frame; camera shots only when the page
 * edges are uncertain (or always, with the Settings switch).
 */
object Review {
    /** (document id, new page ids) */
    val pending = MutableStateFlow<Pair<String, List<String>>?>(null)
    /** pages that came from pictures on the phone (not the camera) */
    val imported: MutableSet<String> = java.util.Collections.synchronizedSet(HashSet())

    fun pageIds(docId: String): Set<String> = App.instance.store.doc(docId)?.pages?.map { it.id }?.toSet() ?: emptySet()

    /** Queues the pages added to [docId] since [before]; PDF pages (already flat) are left out. */
    fun queueNew(docId: String, before: Set<String>, fromPhone: Boolean = false) {
        val app = App.instance
        val ids = app.store.doc(docId)?.pages?.filter { it.id !in before && (it.job.autoCrop || it.job.deskew) }?.map { it.id } ?: return
        if (fromPhone) imported += ids
        if (!app.settings.reviewCorners.value || ids.isEmpty()) return
        val p = pending.value
        pending.value = if (p != null && p.first == docId) docId to (p.second + ids).distinct() else docId to ids
    }

    fun take(docId: String): List<String>? {
        val p = pending.value ?: return null
        if (p.first != docId) return null
        pending.value = null
        return p.second
    }
}
