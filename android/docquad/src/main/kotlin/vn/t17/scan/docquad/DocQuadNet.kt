package vn.t17.scan.docquad

import android.content.Context
import android.content.res.AssetManager
import android.util.Log
import vn.t17.scan.core.DocQuad
import vn.t17.scan.core.ModelQuad
import vn.t17.scan.core.Raster

/**
 * Page corner model DocQuadNet-256 (from the MakeACopy project, Apache-2.0, weights stored as fp16), run with
 * ncnn on the CPU. Finds which sheet is the page; PageDetector then places the corners on the real edges.
 * Loaded on first use; any failure (old CPU, missing library) just means "no hint".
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

        /** The shared model, or null if it can't be used on this phone. */
        fun get(context: Context): DocQuadNet? {
            instance?.let { return it }
            if (failed) return null
            return synchronized(this) {
                instance ?: try {
                    System.loadLibrary("t17docquad")
                    val threads = Runtime.getRuntime().availableProcessors().coerceIn(1, 4)
                    val h = nativeLoad(context.applicationContext.assets, "docquad/docquadnet256.param", "docquad/docquadnet256.bin", threads)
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
