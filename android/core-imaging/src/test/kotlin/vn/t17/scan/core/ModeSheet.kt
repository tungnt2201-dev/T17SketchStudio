package vn.t17.scan.core

import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import javax.imageio.ImageIO

/** Local visual check: every filter on one photo (-Pt17.modeSheet=<photo>), written to build/modes/. Never committed data. */
class ModeSheet {
    @Test fun sheet() {
        val p = System.getProperty("t17.modeSheet") ?: ""
        assumeTrue(p.isNotEmpty() && File(p).isFile)
        val im = TestImages.load(File(p))
        val out = File("build/modes").apply { mkdirs() }
        for (m in ScanCore.MODES) {
            val r = ScanCore.processPage(im, ScanCore.defaultJob(m.id), 900)
            val bi = java.awt.image.BufferedImage(r.image.width, r.image.height, java.awt.image.BufferedImage.TYPE_INT_RGB)
            bi.setRGB(0, 0, r.image.width, r.image.height, r.image.px, 0, r.image.width)
            ImageIO.write(bi, "jpg", File(out, m.id + ".jpg"))
        }
    }
}
