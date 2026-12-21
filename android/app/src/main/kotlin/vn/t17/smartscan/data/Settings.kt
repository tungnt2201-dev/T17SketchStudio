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
    val jpegQuality = Pref("jpegQuality", 88)
    /** A4 | LETTER | IMAGE */
    val pdfPageSize = Pref("pdfPageSize", "A4")
    val pdfDpi = Pref("pdfDpi", 200)
    val autoCapture = Pref("autoCapture", false)
    val showGuide = Pref("showGuide", true)
    /** after photos are taken or imported, open the Smart Cut corner frame for each new page before the filters */
    val reviewCorners = Pref("reviewCorners", true)
    /** take pictures with the phone's own camera app instead of the in-app scanner camera */
    val systemCamera = Pref("systemCamera", false)
    val importPdfSide get() = 2200
}
