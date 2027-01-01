package vn.t17.scan.ocr

import org.junit.Assume.assumeTrue
import org.junit.Test
import vn.t17.scan.core.Raster
import vn.t17.scan.core.Raster2
import java.io.File
import javax.imageio.ImageIO

/** Local check on a real page (path in -Pt17.table, never in the repo). */
class TableLocal {
    @Test fun read() {
        val p = System.getProperty("t17.table") ?: ""
        assumeTrue(p.isNotEmpty() && File(p).isFile)
        val bi = ImageIO.read(File(p))
        val px = IntArray(bi.width * bi.height); bi.getRGB(0, 0, bi.width, bi.height, px, 0, bi.width)
        for (i in px.indices) px[i] = px[i] or (0xFF shl 24)
        val img = Raster(bi.width, bi.height, px)
        val eng = TessCli()
        val k = TableReader.upright(img, eng)
        val up = Raster2.rotate90(img, k)
        val sk = TableReader.skew(TableReader.ink(up))
        val st = Raster2.rotateSmall(up, -sk)
        val ink = TableReader.ink(st)
        val g = TableReader.grid(ink)
        println("skew $sk")
        val bo = java.awt.image.BufferedImage(ink.w, ink.h, java.awt.image.BufferedImage.TYPE_INT_RGB)
        for (i in ink.dark.indices) bo.setRGB(i % ink.w, i / ink.w, if (ink.dark[i]) 0 else 0xFFFFFF)
        ImageIO.write(bo, "png", File("build/table-ink.png"))
        println("turn $k grid ${g?.xs} ${g?.ys}")
        val r = TableReader.read(up, eng)
        println(r?.detections?.joinToString("\n") { it.text } ?: "NO TABLE")
    }
}
