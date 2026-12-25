package vn.t17.smartscan

import android.net.Uri
import android.util.Log
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font
import com.tom_roush.pdfbox.text.PDFTextStripper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import vn.t17.scan.pdf.PdfEditor
import vn.t17.smartscan.TestKit.app
import vn.t17.smartscan.ui.screens.PdfToolsViewModel
import java.io.File

/** Big PDFs: open 2 files (merge), reorder / rotate / delete on 300 pages, save losslessly, split. */
@RunWith(AndroidJUnit4::class)
class PdfToolsTest {
    @get:Rule val rule = createAndroidComposeRule<MainActivity>()

    private fun makePdf(name: String, pages: Int, label: String): File {
        val f = File(app.cacheDir, name)
        PDDocument().use { d ->
            for (i in 1..pages) {
                val p = PDPage(PDRectangle.A4); d.addPage(p)
                PDPageContentStream(d, p).use { cs ->
                    cs.beginText(); cs.setFont(PDType1Font.HELVETICA_BOLD, 40f); cs.newLineAtOffset(80f, 700f); cs.showText("$label $i"); cs.endText()
                    // some vector content per page, like a real document
                    for (k in 0 until 40) { cs.moveTo(60f, 100f + k * 12); cs.lineTo(540f, 100f + k * 12) }
                    cs.stroke()
                }
            }
            d.save(f)
        }
        return f
    }

    private fun text(d: PDDocument, page: Int) = PDFTextStripper().apply { startPage = page; endPage = page }.getText(d).replace(Regex("\\s+"), "")

    @Test fun bigPdfMergeReorderRotateDeleteSaveSplit() {
        val a = makePdf("big_a.pdf", 250, "A"); val b = makePdf("big_b.pdf", 50, "B")
        Log.i("T17Test", "inputs ${a.length() / 1024} KB + ${b.length() / 1024} KB")
        val rt = Runtime.getRuntime()
        val heap0 = rt.totalMemory() - rt.freeMemory()
        PdfToolsViewModel.pending = listOf(Uri.fromFile(a), Uri.fromFile(b))
        rule.onNodeWithTag("pdfTools").performClick()
        rule.waitUntil(60_000) { rule.onAllNodesWithTag("pdfPage").fetchSemanticsNodes().isNotEmpty() }
        val vm = vmOf()
        rule.waitUntil(60_000) { vm.busy == null && vm.pages.size == 300 }
        TestKit.screenshot(rule, "20_pdf_tools")
        TestKit.checkInsets(rule, "pdf-tools")
        rule.onNodeWithTag("pdfPages").performScrollToIndex(299)
        rule.waitForIdle()
        TestKit.screenshot(rule, "21_pdf_tools_end")

        // last page first, then rotate it, delete pages 2..11, undo + redo the delete
        rule.runOnUiThread {
            vm.reorder(listOf(vm.pages.last().key) + vm.pages.dropLast(1).map { it.key })
            vm.rotate(setOf(vm.pages.first().key), 90)
            vm.delete(vm.pages.subList(1, 11).map { it.key }.toSet())
            vm.undo(); vm.redo()
        }
        assertEquals(290, vm.pages.size)
        val out = File(app.cacheDir, "big_out.pdf")
        val t0 = System.currentTimeMillis()
        PdfEditor.write(vm.pages, out, File(app.cacheDir, "pdfbox"))
        Log.i("T17Test", "saved 290 pages in ${System.currentTimeMillis() - t0} ms, ${out.length() / 1024} KB")
        PDDocument.load(out).use { d ->
            assertEquals(290, d.numberOfPages)
            assertEquals("B50", text(d, 1))
            assertEquals(90, d.getPage(0).rotation)
            assertEquals("A11", text(d, 2))
            assertEquals("B49", text(d, 290))
        }
        // split by ranges and into chunks
        val g = vm.groups("ranges", "1-3, 10, 200-290", emptySet())
        val files = PdfEditor.split(g, File(app.cacheDir, "split"), "t", File(app.cacheDir, "pdfbox"))
        assertEquals(listOf(3, 1, 91), files.map { f -> PDDocument.load(f).use { it.numberOfPages } })
        assertEquals(29, vm.groups("every", "10", emptySet()).size)
        val heap1 = rt.totalMemory() - rt.freeMemory()
        Log.i("T17Test", "heap ${heap0 / 1048576} MB -> ${heap1 / 1048576} MB (max ${rt.maxMemory() / 1048576} MB)")
        assertTrue("heap use stays small", heap1 - heap0 < 160L * 1048576)
        rule.runOnUiThread { vm.clear() }
    }

    private fun vmOf(): PdfToolsViewModel = PdfToolsViewModel.last?.get() ?: error("PDF tools screen not open")
}
