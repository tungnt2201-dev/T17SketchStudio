package vn.t17.scan.ocr

import java.io.OutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Word (.docx) and Excel (.xlsx) files from the text the app read (plain Office Open XML, no library):
 * Markdown tables (`| a | b |`, as TableReader writes them) become real tables / cells, other lines become
 * paragraphs (Word) or one row each (Excel). One page = a page break in Word, one sheet in Excel.
 */
object OfficeWriter {

    /** A page's text split into runs of plain lines and tables. */
    sealed class Block {
        class Lines(val lines: List<String>) : Block()
        class Table(val rows: List<List<String>>) : Block()
    }

    private val sepRow = Regex("^\\|(\\s*:?-{3,}:?\\s*\\|)+$")

    fun blocks(text: String): List<Block> {
        val out = ArrayList<Block>()
        val lines = ArrayList<String>(); val rows = ArrayList<List<String>>()
        fun flushLines() { if (lines.isNotEmpty()) { out.add(Block.Lines(lines.toList())); lines.clear() } }
        fun flushRows() { if (rows.isNotEmpty()) { out.add(Block.Table(rows.toList())); rows.clear() } }
        for (raw in text.lines()) {
            val l = raw.trim()
            if (l.startsWith("|") && l.endsWith("|") && l.length > 1) {
                flushLines()
                if (!sepRow.matches(l)) rows.add(cells(l))
            } else {
                flushRows()
                lines.add(raw)
            }
        }
        flushLines(); flushRows()
        // drop blank-only runs at the ends
        return out.filterNot { it is Block.Lines && it.lines.all { s -> s.isBlank() } }
    }

    private fun cells(row: String): List<String> =
        row.removePrefix("|").removeSuffix("|").split(Regex("(?<!\\\\)\\|")).map { it.trim().replace("\\|", "|") }

    /* ---------------- Word ---------------- */

    fun writeDocx(pages: List<String>, title: String, out: OutputStream) {
        val body = StringBuilder()
        pages.forEachIndexed { pi, text ->
            if (pi > 0) body.append("<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>")
            val bl = blocks(text)
            if (bl.isEmpty()) body.append("<w:p/>")
            for (b in bl) when (b) {
                is Block.Lines -> for (l in b.lines) body.append(para(l))
                is Block.Table -> body.append(table(b.rows))
            }
        }
        val doc = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>$body<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>"""
        val styles = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="26"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>"""
        zip(out, listOf(
            "[Content_Types].xml" to """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>""",
            "_rels/.rels" to """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>""",
            "word/_rels/document.xml.rels" to """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>""",
            "word/document.xml" to doc,
            "word/styles.xml" to styles,
            "docProps/core.xml" to core(title),
        ))
    }

    private fun run(t: String, bold: Boolean = false) =
        "<w:r>${if (bold) "<w:rPr><w:b/></w:rPr>" else ""}<w:t xml:space=\"preserve\">${esc(t)}</w:t></w:r>"

    private fun para(t: String, bold: Boolean = false) = if (t.isBlank()) "<w:p/>" else "<w:p>${run(t, bold)}</w:p>"

    private fun table(rows: List<List<String>>): String {
        val cols = rows.maxOf { it.size }
        val w = 9638 / cols // text width of A4 with 2 cm margins, in twips
        val b = StringBuilder("<w:tbl><w:tblPr><w:tblW w:w=\"0\" w:type=\"auto\"/><w:tblBorders>")
        for (s in listOf("top", "left", "bottom", "right", "insideH", "insideV")) b.append("<w:$s w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"808080\"/>")
        b.append("</w:tblBorders><w:tblCellMar><w:left w:w=\"80\" w:type=\"dxa\"/><w:right w:w=\"80\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr><w:tblGrid>")
        repeat(cols) { b.append("<w:gridCol w:w=\"$w\"/>") }
        b.append("</w:tblGrid>")
        rows.forEachIndexed { ri, r ->
            b.append("<w:tr>")
            if (ri == 0) b.append("<w:trPr><w:tblHeader/></w:trPr>")
            for (c in 0 until cols) {
                val t = r.getOrElse(c) { "" }
                b.append("<w:tc><w:tcPr><w:tcW w:w=\"$w\" w:type=\"dxa\"/></w:tcPr>")
                val parts = t.split("<br>", "<br/>").ifEmpty { listOf("") }
                for (p in parts) b.append(if (p.isBlank()) "<w:p/>" else "<w:p><w:pPr><w:spacing w:after=\"0\"/></w:pPr>${run(p, ri == 0)}</w:p>")
                b.append("</w:tc>")
            }
            b.append("</w:tr>")
        }
        return b.append("</w:tbl><w:p/>").toString()
    }

    /* ---------------- Excel ---------------- */

    /** A Vietnamese-style number (1.234.567 or 1.234,5) or a plain one: the value, else null. */
    fun number(s: String): Double? {
        val t = s.trim().replace(" ", "")
        if (t.isEmpty() || t.length > 20) return null
        Regex("^-?\\d{1,3}(\\.\\d{3})+(,\\d+)?$").matchEntire(t)?.let { return t.replace(".", "").replace(",", ".").toDoubleOrNull() }
        Regex("^-?\\d{1,3}(,\\d{3})+(\\.\\d+)?$").matchEntire(t)?.let { return t.replace(",", "").toDoubleOrNull() }
        Regex("^-?\\d+(,\\d+)?$").matchEntire(t)?.let { return t.replace(",", ".").toDoubleOrNull() }
        Regex("^-?\\d+\\.\\d+$").matchEntire(t)?.let { return t.toDoubleOrNull() }
        return null
    }

    fun writeXlsx(pages: List<String>, title: String, out: OutputStream) {
        val sheets = pages.mapIndexed { i, text -> sheet(text) to (if (pages.size == 1) "Trang 1" else "Trang ${i + 1}") }.ifEmpty { listOf(sheet("") to "Trang 1") }
        val parts = ArrayList<Pair<String, String>>()
        parts += "[Content_Types].xml" to """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.indices.joinToString("") { "<Override PartName=\"/xl/worksheets/sheet${it + 1}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>" }}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>"""
        parts += "_rels/.rels" to """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>"""
        parts += "xl/workbook.xml" to """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.indices.joinToString("") { "<sheet name=\"${esc(sheets[it].second)}\" sheetId=\"${it + 1}\" r:id=\"rId${it + 1}\"/>" }}</sheets></workbook>"""
        parts += "xl/_rels/workbook.xml.rels" to """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.indices.joinToString("") { "<Relationship Id=\"rId${it + 1}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet${it + 1}.xml\"/>" }}<Relationship Id="rId${sheets.size + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>"""
        // styles: 0 plain, 1 bold header with border, 2 number #,##0.## with border, 3 text with border
        parts += "xl/styles.xml" to """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.##"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EEF4"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF999999"/></left><right style="thin"><color rgb="FF999999"/></right><top style="thin"><color rgb="FF999999"/></top><bottom style="thin"><color rgb="FF999999"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment wrapText="1" vertical="center"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs></styleSheet>"""
        sheets.forEachIndexed { i, s -> parts += "xl/worksheets/sheet${i + 1}.xml" to s.first }
        parts += "docProps/core.xml" to core(title)
        zip(out, parts)
    }

    private fun col(c: Int): String { var n = c + 1; val sb = StringBuilder(); while (n > 0) { val r = (n - 1) % 26; sb.insert(0, ('A' + r)); n = (n - 1) / 26 }; return sb.toString() }

    private fun sheet(text: String): String {
        val rows = StringBuilder()
        var r = 0
        val widths = HashMap<Int, Int>()
        fun cell(c: Int, v: String, style: Int) {
            val ref = col(c) + (r + 1)
            widths[c] = maxOf(widths[c] ?: 8, minOf(60, v.length + 2))
            val n = if (style == 3) number(v) else null
            if (n != null) rows.append("<c r=\"$ref\" s=\"2\"><v>${n.toBigDecimal().stripTrailingZeros().toPlainString()}</v></c>")
            else if (v.isNotEmpty()) rows.append("<c r=\"$ref\" s=\"$style\" t=\"inlineStr\"><is><t xml:space=\"preserve\">${esc(v.replace("<br>", "\n"))}</t></is></c>")
        }
        for (b in blocks(text)) {
            when (b) {
                is Block.Lines -> for (l in b.lines) { rows.append("<row r=\"${r + 1}\">"); cell(0, l.trimEnd(), 0); rows.append("</row>"); r++ }
                is Block.Table -> {
                    b.rows.forEachIndexed { ri, row ->
                        rows.append("<row r=\"${r + 1}\">")
                        row.forEachIndexed { c, v -> cell(c, v, if (ri == 0) 1 else 3) }
                        rows.append("</row>"); r++
                    }
                    r++ // a blank row after a table
                }
            }
        }
        val cols = if (widths.isEmpty()) "" else "<cols>" + widths.keys.sorted().joinToString("") { "<col min=\"${it + 1}\" max=\"${it + 1}\" width=\"${widths[it]}\" customWidth=\"1\"/>" } + "</cols>"
        return """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">$cols<sheetData>$rows</sheetData></worksheet>"""
    }

    /* ---------------- common ---------------- */

    private fun core(title: String) = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title><dc:creator>T17 Smart Scan</dc:creator></cp:coreProperties>"""

    fun esc(s: String): String {
        val b = StringBuilder(s.length)
        for (ch in s) when {
            ch == '&' -> b.append("&amp;"); ch == '<' -> b.append("&lt;"); ch == '>' -> b.append("&gt;"); ch == '"' -> b.append("&quot;")
            ch.code < 0x20 && ch != '\t' && ch != '\n' && ch != '\r' -> {} // not allowed in XML
            else -> b.append(ch)
        }
        return b.toString()
    }

    private fun zip(out: OutputStream, parts: List<Pair<String, String>>) {
        val z = ZipOutputStream(out)
        for ((name, body) in parts) { z.putNextEntry(ZipEntry(name)); z.write(body.toByteArray(Charsets.UTF_8)); z.closeEntry() }
        z.finish()
    }
}
