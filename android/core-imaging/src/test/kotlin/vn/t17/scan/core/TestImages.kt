package vn.t17.scan.core

import java.awt.image.BufferedImage
import java.io.File
import javax.imageio.ImageIO

object TestImages {
    fun load(f: File): Raster {
        val bi = ImageIO.read(f) ?: error("cannot read $f")
        val w = bi.width; val h = bi.height
        val px = IntArray(w * h)
        bi.getRGB(0, 0, w, h, px, 0, w)
        for (i in px.indices) px[i] = px[i] or (0xFF shl 24)
        return Raster(w, h, px)
    }

    fun save(r: Raster, f: File) {
        val bi = BufferedImage(r.width, r.height, BufferedImage.TYPE_INT_RGB)
        bi.setRGB(0, 0, r.width, r.height, r.px, 0, r.width)
        f.parentFile?.mkdirs()
        ImageIO.write(bi, f.extension.ifEmpty { "png" }, f)
    }

    /** Directory of the parity fixtures (made by scripts/make-parity-fixtures.cjs), or null when absent. */
    fun parityDir(): File? {
        val u = TestImages::class.java.classLoader.getResource("parity/index.json") ?: return null
        return File(u.toURI()).parentFile
    }
}
