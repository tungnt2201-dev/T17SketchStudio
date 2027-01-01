package vn.t17.scan.ocr

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipInputStream

class OfficeWriterTest {
    private val page = """BẢNG KÊ CHI PHÍ SỬA CHỮA NHÀ
| STT | Hạng mục | Thành tiền |
| --- | --- | --- |
| 1 | Sơn tường <phòng> & cửa | 12.000.000 |
| 2 | Lát gạch nền bếp | 9.540.000 |
Tổng cộng: 21.540.000 đồng"""

    private fun entries(b: ByteArray): Map<String, String> {
        val m = HashMap<String, String>()
        ZipInputStream(b.inputStream()).use { z -> while (true) { val e = z.nextEntry ?: break; m[e.name] = z.readBytes().toString(Charsets.UTF_8) } }
        return m
    }

    @Test fun splitsLinesAndTables() {
        val b = OfficeWriter.blocks(page)
        assertEquals(3, b.size)
        val t = b[1] as OfficeWriter.Block.Table
        assertEquals(3, t.rows.size)
        assertEquals(listOf("2", "Lát gạch nền bếp", "9.540.000"), t.rows[2])
    }

    @Test fun readsVietnameseNumbers() {
        assertEquals(12000000.0, OfficeWriter.number("12.000.000")!!, 0.0)
        assertEquals(1234.5, OfficeWriter.number("1.234,5")!!, 1e-9)
        assertEquals(7.0, OfficeWriter.number("7")!!, 0.0)
        assertNull(OfficeWriter.number("m2"))
        assertNull(OfficeWriter.number("01/2026"))
    }

    @Test fun writesWordAndExcel() {
        val d = ByteArrayOutputStream().also { OfficeWriter.writeDocx(listOf(page, "Trang hai"), "Thử", it) }.toByteArray()
        val de = entries(d)
        val doc = de.getValue("word/document.xml")
        assertTrue(doc.contains("<w:tbl>") && doc.contains("Lát gạch nền bếp") && doc.contains("&lt;phòng&gt; &amp; cửa"))
        assertTrue(doc.contains("w:type=\"page\""))
        val x = ByteArrayOutputStream().also { OfficeWriter.writeXlsx(listOf(page), "Thử", it) }.toByteArray()
        val xe = entries(x)
        val s = xe.getValue("xl/worksheets/sheet1.xml")
        assertTrue(s, s.contains("<v>12000000</v>") && s.contains("Hạng mục"))
        File("build/office").apply { mkdirs() }.let { File(it, "t.docx").writeBytes(d); File(it, "t.xlsx").writeBytes(x) }
    }
}
