package vn.t17.scan.docquad

import android.content.Context
import android.content.res.AssetManager
import android.util.Log
import vn.t17.scan.core.DocQuad
import vn.t17.scan.core.ModelQuad
import vn.t17.scan.core.Raster
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Page corner model DocQuadNet-256 (from the MakeACopy project, Apache-2.0, weights stored as fp16), run with
 * ncnn on the CPU. Finds which sheet is the page; PageDetector then places the corners on the real edges.
 * The weights (6.7 MB) are not in the APK, which keeps the download small: [get] fetches them once, in the
 * background, from the repository at a pinned commit and checks their SHA-256. Until then, and on any failure
 * (no network, old CPU, missing library), the model just gives "no hint" and the classic detector works alone.
 */
class DocQuadNet private constructor(private val handle: Long) {

    /** null when the model could not run. */
    fun detect(im: Raster): ModelQuad? {
        val (input, box) = DocQuad.input(im)
        val out = synchronized(this) { nativeRun(handle, input) } ?: return null
        val n = DocQuad.OUT * DocQuad.OUT
        return DocQuad.decode(out.copyOfRange(0, 4 * n), out.copyOfRange(4 * n, 5 * n), box)
    }

    companion object {
        @Volatile private var instance: DocQuadNet? = null
        @Volatile private var failed = false

        const val WEIGHTS_URL = "https://raw.githubusercontent.com/tungnt2201-dev/T17SketchStudio/" +
            "ec54b8c6d4572373363aef1a9eb5fc1892c0e8a1/android/docquad/src/main/assets/docquad/docquadnet256.bin"
        const val WEIGHTS_SHA256 = "b93bb5aab0d7ade1bdc255813a22494256d1cce128c78498194683bb50d60117"
        const val WEIGHTS_SIZE = 6673792L
        @Volatile private var fetching = false

        fun weights(context: Context): File = File(context.applicationContext.filesDir, "docquad/docquadnet256.bin")
        /** true once the weights are on the phone */
        fun ready(context: Context): Boolean = weights(context).length() == WEIGHTS_SIZE

        /** Starts the one-time download of the weights (background thread); no-op when present or already running. */
        fun fetch(context: Context) {
            if (ready(context) || fetching) return
            synchronized(this) { if (fetching) return; fetching = true }
            val f = weights(context)
            Thread({
                try {
                    f.parentFile?.mkdirs()
                    val tmp = File(f.path + ".part")
                    val c = URL(WEIGHTS_URL).openConnection() as HttpURLConnection
                    c.connectTimeout = 15_000; c.readTimeout = 30_000
                    val md = MessageDigest.getInstance("SHA-256")
                    c.inputStream.use { inp -> tmp.outputStream().use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) { val n = inp.read(buf); if (n < 0) break; md.update(buf, 0, n); out.write(buf, 0, n) }
                    } }
                    val hex = md.digest().joinToString("") { "%02x".format(it) }
                    if (hex == WEIGHTS_SHA256 && tmp.length() == WEIGHTS_SIZE) tmp.renameTo(f) else { tmp.delete(); Log.w("DocQuadNet", "weights checksum mismatch") }
                } catch (e: Throwable) {
                    Log.w("DocQuadNet", "weights download failed", e)
                } finally { fetching = false }
            }, "docquad-fetch").apply { isDaemon = true; start() }
        }

        /** The shared model, or null if it can't be used on this phone (or its weights are not downloaded yet). */
        fun get(context: Context): DocQuadNet? {
            instance?.let { return it }
            if (failed) return null
            if (!ready(context)) { fetch(context); return null }
            return synchronized(this) {
                instance ?: try {
                    System.loadLibrary("t17docquad")
                    val threads = Runtime.getRuntime().availableProcessors().coerceIn(1, 4)
                    val h = nativeLoad(context.applicationContext.assets, "docquad/docquadnet256.param", weights(context).absolutePath, threads)
                    if (h == 0L) { failed = true; null } else DocQuadNet(h).also { instance = it }
                } catch (e: Throwable) {
                    Log.w("DocQuadNet", "corner model unavailable", e)
                    failed = true
                    null
                }
            }
        }

        @JvmStatic private external fun nativeLoad(assets: AssetManager, param: String, bin: String, threads: Int): Long
        @JvmStatic private external fun nativeRun(handle: Long, input: FloatArray): FloatArray?
        @JvmStatic private external fun nativeFree(handle: Long)
    }
}
