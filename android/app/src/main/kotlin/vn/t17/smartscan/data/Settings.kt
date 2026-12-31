package vn.t17.smartscan.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** User preferences (SharedPreferences), observable from Compose. */
class Settings(context: Context) {
    private val sp = context.getSharedPreferences("settings", Context.MODE_PRIVATE)

    inner class Pref<T>(private val key: String, private val def: T) {
        private val flow = MutableStateFlow(read())
        val value: T get() = flow.value
        val state: StateFlow<T> = flow.asStateFlow()
        @Suppress("UNCHECKED_CAST")
        private fun read(): T = when (def) {
            is String -> sp.getString(key, def) as T
            is Int -> sp.getInt(key, def) as T
            is Boolean -> sp.getBoolean(key, def) as T
            else -> def
        }
        fun set(v: T) {
            sp.edit().apply {
                when (v) { is String -> putString(key, v); is Int -> putInt(key, v); is Boolean -> putBoolean(key, v) }
            }.apply()
            flow.value = v
        }
    }

    /** system | light | dark */
    val theme = Pref("theme", "system")
    val dynamicColor = Pref("dynamicColor", false)
    val defaultMode = Pref("defaultMode", "document")
    val ocrEngine = Pref("ocrEngine", "auto")
    /** Page corners: the corner model picks the sheet, the edges place the corners. */
    val aiCorners = Pref("aiCorners", true)
    /** OCR layout: auto (a ruled table becomes a Markdown table) | text | table */
    val ocrLayout = Pref("ocrLayout", "auto")
    val jpegQuality = Pref("jpegQuality", 88)
    /** A4 | LETTER | IMAGE */
    val pdfPageSize = Pref("pdfPageSize", "A4")
    val pdfDpi = Pref("pdfDpi", 200)
    val autoCapture = Pref("autoCapture", false)
    val showGuide = Pref("showGuide", true)
    /** after photos are taken or imported, open the review screen (filters, corners) for the new pages */
    val reviewCorners = Pref("reviewCorners", true)
    /** Smart Cut always: open the 4-corner frame for every new photo, not only when the page edges are uncertain */
    val alwaysCorners = Pref("alwaysCorners", false)
    /** camera: false = one page then straight to review, true = several pages in a row */
    val captureBatch = Pref("captureBatch", false)
    /** document screen: "scroll" (pages one under another, zoom) | "grid" (thumbnails, reorder) */
    val docView = Pref("docView", "scroll")
    /** take pictures with the phone's own camera app instead of the in-app scanner camera */
    val systemCamera = Pref("systemCamera", false)
    val importPdfSide get() = 2200
}
