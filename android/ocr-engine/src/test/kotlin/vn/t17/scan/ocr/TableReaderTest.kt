package vn.t17.scan.ocr

import org.junit.Assume.assumeTrue
import org.junit.Test
import vn.t17.scan.core.Raster
import vn.t17.scan.core.Raster2
import java.awt.BasicStroke
import java.awt.Color
import java.awt.Font
import java.awt.RenderingHints
import java.awt.image.BufferedImage
import java.io.File
import javax.imageio.ImageIO
import kotlin.random.Random
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * A ruled table photographed sideways, drawn here: title above, header, rows where three entries share one
 * ruled row, a merged cell, speckle along the page edge. Reading needs the tesseract command (skipped without it).
 */
class TableReaderTest {
    // made-up content (not from any real document)
    private val header = listOf("STT", "Hạng mục", "Mô tả công việc", "Đơn vị", "Số lượng", "Thành tiền")
    // groups of rows: rows inside a group have no rule between them
    private val groups = listOf(
        listOf(listOf("1", "Nhà A", "Sơn tường phòng khách", "m2", "40", "12.000.000"),
            listOf("1", "Nhà A", "Lát gạch nền bếp", "m2", "18", "9.540.000"),
            listOf("1", "Nhà A", "Thay cửa sổ nhôm", "bộ", "3", "7.200.000")),
        listOf(listOf("2", "Nhà B", "Chống thấm sân thượng", "m2", "25", "6.250.000")),
        listOf(listOf("2", "Nhà B", "Lắp đặt đèn chiếu sáng", "cái", "12", "3.840.000")),
        listOf(listOf("3", "Kho C", "Dọn dẹp và vận chuyển", "chuyến", "2", "1.500.000")),
    )

    private fun page(): BufferedImage {
        val W = 1700; val H = 1200
        val bi = BufferedImage(W, H, BufferedImage.TYPE_INT_RGB)
        val g = bi.createGraphics()
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON)
        g.color = Color.WHITE; g.fillRect(0, 0, W, H)
        g.color = Color(20, 20, 20)
        g.font = Font(Font.SANS_SERIF, Font.BOLD, 30)
        g.drawString("BẢNG KÊ CHI PHÍ SỬA CHỮA NHÀ", 480, 90)
        val xs = listOf(80, 160, 380, 900, 1060, 1260, 1620)
        val rowH = 46
        var y = 140
        g.stroke = BasicStroke(2f)
        val ys = ArrayList<Int>(); ys.add(y)
        g.font = Font(Font.SANS_SERIF, Font.BOLD, 24)
        header.forEachIndexed { c, t -> g.drawString(t, xs[c] + 10, y + 32) }
        y += rowH; ys.add(y)
        g.font = Font(Font.SANS_SERIF, Font.PLAIN, 24)
        for (grp in groups) {
            for (row in grp) { row.forEachIndexed { c, t -> g.drawString(t, xs[c] + 10, y + 32) }; y += rowH }
            ys.add(y)
        }
        for (yy in ys) g.drawLine(xs.first(), yy, xs.last(), yy)
        for (x in xs) g.drawLine(x, ys.first(), x, ys.last())
        g.font = Font(Font.SANS_SERIF, Font.PLAIN, 24)
        g.drawString("Tổng cộng: 40.330.000 đồng", 1180, y + 60)
        // speckle down the right edge (torn / shadowed border of the photocopy)
        val rnd = Random(4)
        repeat(2500) { bi.setRGB(W - 1 - rnd.nextInt(60), rnd.nextInt(H), 0x202020) }
        g.dispose()
        return bi
    }

    private fun raster(bi: BufferedImage): Raster {
        val px = IntArray(bi.width * bi.height); bi.getRGB(0, 0, bi.width, bi.height, px, 0, bi.width)
        for (i in px.indices) px[i] = px[i] or (0xFF shl 24)
        return Raster(bi.width, bi.height, px)
    }

    @Test fun findsTheRulingAndTheSidewaysPage() {
        val img = Raster2.rotate90(raster(page()), 3) // page lies sideways
        val ink = TableReader.ink(img)
        assertEquals(90, TableReader.axis(ink.dark, ink.w, ink.h))
        val upright = Raster2.rotate90(img, 1)
        val g = TableReader.grid(TableReader.ink(upright))
        assertTrue(g != null, "no grid")
        assertEquals(6, g.cols)
        assertEquals(5, g.rows) // header + 4 ruled rows (the first holds three entries)
    }

    @Test fun readsTheTableAsMarkdown() {
        assumeTrue("tesseract command not installed", TessCli.available())
        val eng = TessCli()
        val img = Raster2.rotate90(raster(page()), 3)
        val k = TableReader.upright(img, eng)
        assertEquals(1, k)
        val up = Raster2.rotate90(img, k)
        val r = TableReader.read(up, eng)!!
        val md = r.detections.joinToString("\n") { it.text }
        println(md)
        File("build/table").mkdirs(); File("build/table/table.md").writeText(md)
        val rows = md.lines().filter { it.startsWith("|") }
        // header, separator, 3 + 1 + 1 + 1 rows
        assertEquals(8, rows.size, md)
        assertTrue(rows[1].startsWith("| ---"))
        assertTrue(rows[0].contains("Hạng mục") && rows[0].contains("Thành tiền"), rows[0])
        val cells = rows.drop(2).map { it.trim('|').split(" | ").map { c -> c.trim() } }
        assertTrue(cells.all { it.size == 6 }, md)
        assertEquals(listOf("1", "1", "1", "2", "2", "3"), cells.map { it[0] })
        assertTrue(cells[1][2].contains("gạch"), cells[1].toString())
        assertTrue(cells[2][5].contains("7.200.000"), cells[2].toString())
        assertTrue(md.lines().first().contains("CHI PHÍ"), md)
        assertTrue(md.contains("Tổng cộng"), md)
    }
}

/** The tesseract command line as an [OcrEngine] (tests only; the app uses Tesseract4Android). */
class TessCli(private val lang: String = "vie+eng") : OcrEngine {
    override val id = "tesseract-cli"

    override fun recognize(img: Raster, psm: String, cancelled: () -> Boolean): List<EngineLine> {
        val f = File.createTempFile("t17", ".png")
        val bi = BufferedImage(img.width, img.height, BufferedImage.TYPE_INT_RGB)
        bi.setRGB(0, 0, img.width, img.height, img.px, 0, img.width)
        ImageIO.write(bi, "png", f)
        val p = ProcessBuilder("tesseract", f.absolutePath, "stdout", "-l", lang, "--psm", psm, "-c", "preserve_interword_spaces=1", "tsv")
            .redirectError(ProcessBuilder.Redirect.DISCARD).start()
        val tsv = p.inputStream.bufferedReader().readText(); p.waitFor(); f.delete()
        val lines = LinkedHashMap<String, Pair<Box, MutableList<EngineWord>>>()
        for (row in tsv.lines().drop(1)) {
            val c = row.split("\t"); if (c.size < 12) continue
            val key = "${c[2]}.${c[3]}.${c[4]}"
            val b = Box(c[6].toDouble(), c[7].toDouble(), c[6].toDouble() + c[8].toDouble(), c[7].toDouble() + c[9].toDouble())
            when (c[0]) {
                "4" -> lines[key] = b to ArrayList()
                "5" -> if (c[11].isNotBlank()) lines[key]?.second?.add(EngineWord(c[11].trim(), c[10].toDouble() / 100, b))
            }
        }
        return lines.values.filter { it.second.isNotEmpty() }.map { (b, ws) -> EngineLine(ws.joinToString(" ") { it.text }, ws.sumOf { it.conf } / ws.size, b, ws) }
    }

    companion object { fun available() = runCatching { ProcessBuilder("tesseract", "--version").start().waitFor() == 0 }.getOrDefault(false) }
}
