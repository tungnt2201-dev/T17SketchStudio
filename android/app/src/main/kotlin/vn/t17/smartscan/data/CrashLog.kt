package vn.t17.smartscan.data

import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * A small on-device error log (app crashes and camera errors) that the user can send when reporting a
 * problem. It holds only the device model, Android version and error traces: no pictures, no text.
 */
object CrashLog {
    private lateinit var file: File
    private lateinit var crashFlag: File
    private const val MAX = 96 * 1024

    fun install(context: Context) {
        file = File(context.filesDir, "error-log.txt")
        crashFlag = File(context.filesDir, "crashed.flag")
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            runCatching { write("CRASH on thread ${t.name}", e); crashFlag.writeText("1") }
            previous?.uncaughtException(t, e)
        }
    }

    /** Adds a line (and the trace of [e]) to the log; trims old entries. */
    @Synchronized fun write(what: String, e: Throwable? = null) {
        if (!::file.isInitialized) return
        Log.w("T17", what, e)
        runCatching {
            val stamp = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())
            val text = buildString {
                append("[$stamp] $what\n")
                if (e != null) append(Log.getStackTraceString(e).lines().take(40).joinToString("\n")).append('\n')
            }
            if (file.length() > MAX) file.writeText(file.readText().takeLast(MAX / 2))
            file.appendText(text)
        }
    }

    /** True once after the app was stopped by an error. */
    fun crashedLastTime(): Boolean = ::crashFlag.isInitialized && crashFlag.exists()
    fun clearCrashFlag() { if (::crashFlag.isInitialized) crashFlag.delete() }

    fun text(): String {
        val head = "T17 Smart Scan ${runCatching { vn.t17.smartscan.BuildConfig.VERSION_NAME }.getOrDefault("?")} · ${Build.MANUFACTURER} ${Build.MODEL} · Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})\n\n"
        val body = if (::file.isInitialized && file.exists()) file.readText() else "(chưa có lỗi nào được ghi)"
        return head + body
    }

    fun share(context: Context) {
        clearCrashFlag()
        val i = Intent(Intent.ACTION_SEND).setType("text/plain")
            .putExtra(Intent.EXTRA_SUBJECT, "Nhật ký lỗi T17 Smart Scan")
            .putExtra(Intent.EXTRA_TEXT, text().takeLast(60_000))
        context.startActivity(Intent.createChooser(i, "Gửi nhật ký lỗi").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}
