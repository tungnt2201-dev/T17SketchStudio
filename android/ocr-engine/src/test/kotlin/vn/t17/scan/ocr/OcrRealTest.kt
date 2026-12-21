package vn.t17.scan.ocr

import org.junit.Assume.assumeTrue
import org.junit.Test
import vn.t17.scan.core.Raster
import vn.t17.scan.core.ScanCore
import java.awt.image.BufferedImage
import java.io.File
import javax.imageio.ImageIO
import kotlin.math.min
import kotlin.test.assertTrue

/** Real model, real pages: skipped unless the VietOCR pack is in android/.cache/handwriting-vi. */
class OcrRealTest {
    private val root = File(System.getenv("T17_ROOT") ?: "..")
    private val models = File(root, "android/.cache/handwriting-vi")

    private fun load(f: File): Raster {
        val bi = ImageIO.read(f)
        val px = IntArray(bi.width * bi.height)
        bi.getRGB(0, 0, bi.width, bi.height, px, 0, bi.width)
        for (i in px.indices) px[i] = px[i] or (0xFF shl 24)
        return Raster(bi.width, bi.height, px)
    }

    private fun save(r: Raster, f: File) {
        val bi = BufferedImage(r.width, r.height, BufferedImage.TYPE_INT_RGB)
        bi.setRGB(0, 0, r.width, r.height, r.px, 0, r.width)
        f.parentFile.mkdirs(); ImageIO.write(bi, "png", f)
    }

    private fun lev(a: String, b: String): Int {
        val x = a.codePoints().toArray(); val y = b.codePoints().toArray()
        var prev = IntArray(y.size + 1) { it }
        for (i in 1..x.size) {
            val cur = IntArray(y.size + 1); cur[0] = i
            for (j in 1..y.size) cur[j] = min(min(prev[j] + 1, cur[j - 1] + 1), prev[j - 1] + if (x[i - 1] == y[j - 1]) 0 else 1)
            prev = cur
        }
        return prev[y.size]
    }

    private fun engine(): VietOcr {
        assumeTrue("VietOCR pack not in $models", File(models, "vocab.json").isFile)
        return VietOcr(OnnxVietOcrSession(File(models, "vietocr_vgg_transformer_enc.w8.onnx"), File(models, "vietocr_vgg_transformer_dec.w8.onnx"), 4),
            VietOcrVocab.parse(File(models, "vocab.json").readText()))
    }

    @Test fun printedPageFromFixture() {
        val eng = engine()
        val page = load(File(root, "tests/fixtures/scan/doc-print.png"))
        val truth = File(root, "tests/fixtures/scan/doc-print.txt").readText().trim()
        val seg = OcrPrep.segment(page)
        println("doc-print: ${seg.lines.size} lines, letter size ${seg.size}")
        val r = OcrPipeline.recognizePage(page, eng, OcrPipeline.Options(minLineConf = .4, minConfidence = .05))
        val text = r.detections.joinToString("\n") { it.text }
        println(text)
        val cer = lev(text.replace("\n", " "), truth.replace("\n", " ")).toDouble() / truth.length
        println("doc-print CER ${"%.1f".format(cer * 100)}% in ${r.ms} ms")
        assertTrue(cer < .12, "CER $cer") // the truth has no stamp / signature text
        eng.close()
    }

    @Test fun scanThenOcr() {
        // simulated phone photo -> Kotlin Smart Scan -> OCR (the whole chain of the app)
        val dir = File(root, "android/core-imaging/src/test/resources/parity")
        assumeTrue(File(dir, "doc-print_document_tilt.photo.png").isFile)
        val eng = engine()
        val photo = load(File(dir, "doc-print_document_tilt.photo.png"))
        val scan = ScanCore.processPage(photo, ScanCore.defaultJob("document"), 2000).image
        save(scan, File("build/ocr/doc-print-scan.png"))
        val truth = File(root, "tests/fixtures/scan/doc-print.txt").readText().trim()
        val r = OcrPipeline.recognizePage(scan, eng, OcrPipeline.Options(minLineConf = .4, minConfidence = .05))
        val text = r.detections.joinToString("\n") { it.text }
        val cer = lev(text.replace("\n", " "), truth.replace("\n", " ")).toDouble() / truth.length
        println(text)
        println("photo -> scan -> OCR CER ${"%.1f".format(cer * 100)}% (${r.detections.size} lines, ${r.ms} ms)")
        assertTrue(cer < .12, "CER $cer")
        eng.close()
    }

    @Test fun hw100Handwriting() {
        val dir = File(root, "android/.cache/hw/HW100")
        assumeTrue(File(dir, "hw100.csv").isFile)
        val eng = engine()
        var errs = 0; var chars = 0; var n = 0
        val t0 = System.currentTimeMillis()
        for (f in (File(dir, "images").listFiles() ?: emptyArray()).sortedBy { it.name }) {
            val gt = File(dir, "labels/" + f.nameWithoutExtension + ".txt").takeIf { it.isFile }?.readText()?.trim() ?: continue
            val r = OcrPipeline.recognizePage(load(f), eng, OcrPipeline.Options(minLineConf = 0.0, minConfidence = .05))
            val text = r.detections.joinToString(" ") { it.text }
            errs += lev(ViText.nfc(text), ViText.nfc(gt)); chars += gt.length; n++
        }
        val cer = errs.toDouble() / chars
        println("HW100: $n images, CER ${"%.1f".format(cer * 100)}%, ${(System.currentTimeMillis() - t0) / n} ms/image")
        assertTrue(cer < .3, "HW100 CER $cer")
        eng.close()
    }
}
