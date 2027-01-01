package vn.t17.scan.enhance

import android.app.ActivityManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import vn.t17.scan.core.Raster
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import kotlin.math.max
import kotlin.math.roundToInt

/** Bitmap <-> Raster bridge and memory-aware image loading. */
object Bitmaps {
    fun toRaster(b: Bitmap): Raster {
        val bm = if (b.config == Bitmap.Config.ARGB_8888) b else b.copy(Bitmap.Config.ARGB_8888, false)
        val px = IntArray(bm.width * bm.height)
        bm.getPixels(px, 0, bm.width, 0, 0, bm.width, bm.height)
        for (i in px.indices) px[i] = px[i] or (0xFF shl 24)
        if (bm !== b) bm.recycle()
        return Raster(bm.width, bm.height, px)
    }

    fun toBitmap(r: Raster): Bitmap {
        val b = Bitmap.createBitmap(r.width, r.height, Bitmap.Config.ARGB_8888)
        b.setPixels(r.px, 0, r.width, 0, 0, r.width, r.height)
        return b
    }

    /** Size of an image file without decoding it, rotated by its EXIF orientation. */
    fun size(file: File): Pair<Int, Int> {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, o)
        val rot = exifRotation(file)
        return if (rot % 180 == 90) o.outHeight to o.outWidth else o.outWidth to o.outHeight
    }

    fun exifRotation(file: File): Int = runCatching {
        when (ExifInterface(file.absolutePath).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
            ExifInterface.ORIENTATION_ROTATE_90, ExifInterface.ORIENTATION_TRANSPOSE -> 90
            ExifInterface.ORIENTATION_ROTATE_180 -> 180
            ExifInterface.ORIENTATION_ROTATE_270, ExifInterface.ORIENTATION_TRANSVERSE -> 270
            else -> 0
        }
    }.getOrDefault(0)

    /**
     * Decodes an image with its long side at most [maxSide] (power-of-two subsampling, then exact scale),
     * upright (EXIF applied). Retries smaller when memory runs out.
     */
    fun decode(file: File, maxSide: Int): Bitmap {
        var side = maxSide
        var lastError: Throwable? = null
        repeat(4) {
            try { return decodeOnce(file, side) } catch (e: OutOfMemoryError) { lastError = e; System.gc(); side = (side * .7).roundToInt() }
        }
        throw IllegalStateException("Không đủ bộ nhớ để mở ảnh", lastError)
    }

    private fun decodeOnce(file: File, maxSide: Int): Bitmap {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, o)
        if (o.outWidth <= 0 || o.outHeight <= 0) throw IllegalArgumentException("Không đọc được ảnh ${file.name}")
        var sample = 1
        while (max(o.outWidth, o.outHeight) / (sample * 2) >= maxSide) sample *= 2
        val opts = BitmapFactory.Options().apply { inSampleSize = sample; inPreferredConfig = Bitmap.Config.ARGB_8888 }
        var b = BitmapFactory.decodeFile(file.absolutePath, opts) ?: throw IllegalArgumentException("Không đọc được ảnh ${file.name}")
        val s = maxSide.toFloat() / max(b.width, b.height)
        val rot = exifRotation(file)
        if (s < 1f || rot != 0) {
            val m = Matrix()
            if (s < 1f) m.postScale(s, s)
            if (rot != 0) m.postRotate(rot.toFloat())
            val r = Bitmap.createBitmap(b, 0, 0, b.width, b.height, m, true)
            if (r !== b) b.recycle()
            b = r
        }
        return b
    }

    fun decodeRaster(file: File, maxSide: Int): Raster {
        val b = decode(file, maxSide)
        try { return toRaster(b) } finally { b.recycle() }
    }

    fun saveJpeg(b: Bitmap, file: File, quality: Int = 90) {
        file.parentFile?.mkdirs()
        val tmp = File(file.parentFile, file.name + ".tmp")
        FileOutputStream(tmp).use { b.compress(Bitmap.CompressFormat.JPEG, quality, it) }
        if (!tmp.renameTo(file)) { tmp.copyTo(file, overwrite = true); tmp.delete() }
    }

    fun savePng(b: Bitmap, file: File) {
        file.parentFile?.mkdirs()
        FileOutputStream(file).use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    /** Copies an imported content Uri into the app's own storage (the picker's grant may not last). */
    fun copyUri(context: Context, uri: Uri, dest: File): File {
        dest.parentFile?.mkdirs()
        val input: InputStream = context.contentResolver.openInputStream(uri) ?: throw IllegalArgumentException("Không mở được tệp")
        input.use { i -> FileOutputStream(dest).use { o -> i.copyTo(o, 1 shl 16) } }
        return dest
    }

    /**
     * Long side used for full-quality processing, from the memory this app may use: a 12 MP photo needs
     * ~48 MB as pixels and the cleaning steps several float planes of the output size.
     */
    fun processingSide(context: Context): Int {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mb = if (am.isLowRamDevice) 128 else am.largeMemoryClass
        return when {
            mb >= 512 -> 3200
            mb >= 384 -> 2800
            mb >= 256 -> 2400
            else -> 1800
        }
    }
}
