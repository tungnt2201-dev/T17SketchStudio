package vn.t17.smartscan

import android.net.Uri
import android.util.Log
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import vn.t17.scan.export.ExportFormat
import vn.t17.scan.export.ExportPage
import vn.t17.scan.pdf.ScanPdfOptions
import vn.t17.smartscan.TestKit.app
import java.io.File

/**
 * The main flow on a real device: photos -> Smart Scan cleaning -> library -> drag to reorder -> OCR all
 * -> edit page -> OCR review -> export searchable PDF, checking on every screen that no control sits
 * under the status bar, camera cutout, navigation bar or gesture area.
 */
@RunWith(AndroidJUnit4::class)
class FlowTest {
    @get:Rule val rule = createAndroidComposeRule<MainActivity>()

    @Test fun scanCleanOcrReorderExport() {
        runBlocking { app.store.delete(app.store.docs.value.map { it.id }) }
        rule.runOnUiThread { app.settings.docView.set("grid") }
        // a PDF made of one sample photo goes through the import path too
        val pdf = File(app.cacheDir, "import_test.pdf")
        PDDocument().use { d ->
            val page = com.tom_roush.pdfbox.pdmodel.PDPage(com.tom_roush.pdfbox.pdmodel.common.PDRectangle.A4)
            d.addPage(page)
            // JPEG like a real scanned PDF (and light enough for a low-memory device)
            val bmp = TestKit.pagePhoto(TestKit.PAGE_TEXT[2], 0f, 1240, 1754)
            val img = com.tom_roush.pdfbox.pdmodel.graphics.image.JPEGFactory.createFromImage(d, bmp, .85f)
            bmp.recycle()
            com.tom_roush.pdfbox.pdmodel.PDPageContentStream(d, page).use { it.drawImage(img, 0f, 0f, page.mediaBox.width, page.mediaBox.height) }
            d.save(pdf)
        }
        val doc = TestKit.sampleDoc("Biên bản thử nghiệm", 3)
        runBlocking { app.store.import(doc.id, listOf(Uri.fromFile(pdf))) }
        assertEquals(4, app.store.doc(doc.id)!!.pages.size)
        // which sample text each page shows (photos 0..2, then the PDF page = sample 2)
        val sampleOf = app.store.doc(doc.id)!!.pages.mapIndexed { i, p -> p.source to (if (i < 3) i else 2) }.toMap()
        TestKit.waitCleaned(doc.id)
        assertTrue("cleaning failed: " + app.store.doc(doc.id)!!.pages.mapNotNull { it.error }, app.store.doc(doc.id)!!.pages.all { it.ready })
        val detected = app.store.doc(doc.id)!!.pages.take(3).count { it.job.quad != null }
        Log.i("T17Test", "page edges found on $detected/3 photos")
        assertTrue("page edges not detected", detected >= 2)

        // library
        rule.waitUntil(10_000) { rule.onAllNodesWithTag("doc").fetchSemanticsNodes().isNotEmpty() }
        TestKit.screenshot(rule, "01_library")
        TestKit.checkInsets(rule, "library")

        // document: pages grid
        rule.onAllNodesWithTag("doc").onFirst().performClick()
        rule.waitUntil(10_000) { rule.onAllNodesWithTag("page").fetchSemanticsNodes().size == 4 }
        TestKit.screenshot(rule, "02_document")
        TestKit.checkInsets(rule, "document")

        // drag page 1 onto page 3's place (long press + move): page order changes, one undo step
        val before = app.store.doc(doc.id)!!.pages.map { it.id }
        val nodes = rule.onAllNodesWithTag("page").fetchSemanticsNodes()
        val from = nodes[0].boundsInRoot; val to = nodes[2].boundsInRoot
        rule.onAllNodesWithTag("page").onFirst().performTouchInput {
            down(center)
            advanceEventTime(900)
            val steps = 20
            for (i in 1..steps) { moveBy(androidx.compose.ui.geometry.Offset((to.center.x - from.center.x) / steps, (to.center.y - from.center.y) / steps)); advanceEventTime(30) }
            advanceEventTime(300)
            up()
        }
        rule.waitUntil(5_000) { app.store.doc(doc.id)!!.pages.map { it.id } != before }
        val after = app.store.doc(doc.id)!!.pages.map { it.id }
        Log.i("T17Test", "order $before -> $after")
        assertTrue(after.indexOf(before[0]) > 0)
        // undo brings the old order back, redo the new one
        rule.onNodeWithTag("undo").performClick()
        rule.waitUntil(5_000) { app.store.doc(doc.id)!!.pages.map { it.id } == before }
        rule.onNodeWithTag("redo").performClick()
        rule.waitUntil(5_000) { app.store.doc(doc.id)!!.pages.map { it.id } == after }

        // OCR of every page (Tesseract vie+eng inside the APK)
        rule.onNodeWithTag("ocrAll").performClick()
        rule.waitUntil(240_000) { app.store.doc(doc.id)!!.pages.all { it.ocr != null } }
        val pages = app.store.doc(doc.id)!!.pages
        val truth = pages.map { p -> TestKit.PAGE_TEXT[sampleOf.getValue(p.source)] }
        pages.forEachIndexed { i, p ->
            val c = TestKit.cer(p.ocr!!.text, truth[i].joinToString("\n"))
            Log.i("T17Test", "page ${i + 1} CER ${"%.3f".format(c)}: ${p.ocr!!.text.replace("\n", " | ")}")
            assertTrue("OCR page ${i + 1} CER $c", c < .2)
        }
        TestKit.screenshot(rule, "03_document_ocr")

        // export sheet
        rule.onNodeWithTag("export").performClick()
        rule.waitUntil(5_000) { rule.onAllNodesWithTag("exportSave").fetchSemanticsNodes().isNotEmpty() }
        TestKit.screenshot(rule, "04_export")
        TestKit.device.pressBack()
        rule.waitForIdle()

        // page editor: both tabs
        rule.onAllNodesWithTag("page").onFirst().performClick()
        rule.waitUntil(20_000) { rule.onAllNodesWithTag("preview").fetchSemanticsNodes().isNotEmpty() }
        TestKit.screenshot(rule, "05_edit_clean")
        TestKit.checkInsets(rule, "edit-clean")
        rule.onNodeWithTag("editTab0").performClick()
        rule.waitUntil(20_000) { rule.onAllNodesWithTag("cropCanvas").fetchSemanticsNodes().isNotEmpty() }
        TestKit.screenshot(rule, "06_edit_crop")
        TestKit.checkInsets(rule, "edit-crop")
        // OCR review screen of this page
        rule.onNodeWithContentDescription("OCR trang này").performClick()
        rule.waitUntil(30_000) { rule.onAllNodesWithTag("ocrLines").fetchSemanticsNodes().isNotEmpty() }
        TestKit.screenshot(rule, "07_ocr")
        TestKit.checkInsets(rule, "ocr")
        // back to the library: OCR -> page editor -> document -> library
        backTo("pdfTools", 4)

        // export: searchable PDF with the same code the export sheet uses, then read its text layer back
        val out = File(app.cacheDir, "export_test.pdf")
        val ex = app.store.doc(doc.id)!!.pages.map { ExportPage(File(app.store.dir(doc.id), it.out!!), it.ocr) }
        out.outputStream().use { app.exporter.writeTo(ExportFormat.SEARCHABLE_PDF, ex, it, "Biên bản", ScanPdfOptions()) { _, _ -> } }
        PDDocument.load(out).use { d ->
            assertEquals(4, d.numberOfPages)
            val text = PDFTextStripper().getText(d)
            Log.i("T17Test", "searchable PDF ${out.length() / 1024} KB, text: ${text.take(300).replace("\n", " | ")}")
            val all = app.store.doc(doc.id)!!.pages.joinToString("\n") { it.ocr!!.text }
            assertTrue("text layer matches OCR", TestKit.cer(text, all) < .05)
        }
        val txt = File(app.cacheDir, "export_test.txt")
        txt.outputStream().use { app.exporter.writeTo(ExportFormat.TXT, ex, it, "x", ScanPdfOptions()) { _, _ -> } }
        assertTrue(txt.readText().contains("--- Trang 4 ---"))

        // settings, PDF tools, dark theme
        rule.onNodeWithTag("settings").performClick()
        rule.waitUntil(5_000) { rule.onAllNodesWithTag("settingsList").fetchSemanticsNodes().isNotEmpty() }
        TestKit.screenshot(rule, "08_settings")
        TestKit.checkInsets(rule, "settings")
        TestKit.device.pressBack(); rule.waitForIdle()
        rule.onNodeWithTag("pdfTools").performClick()
        rule.waitUntil(5_000) { rule.onAllNodesWithTag("pdfOpen").fetchSemanticsNodes().isNotEmpty() }
        TestKit.screenshot(rule, "09_pdf_empty")
        TestKit.checkInsets(rule, "pdf-empty")
        TestKit.device.pressBack(); rule.waitForIdle()
        rule.runOnUiThread { app.settings.theme.set("dark") }
        rule.waitForIdle()
        TestKit.screenshot(rule, "10_library_dark")
        rule.onAllNodesWithTag("doc").onFirst().performClick()
        rule.waitUntil(10_000) { rule.onAllNodesWithTag("page").fetchSemanticsNodes().isNotEmpty() }
        TestKit.screenshot(rule, "11_document_dark")
        rule.runOnUiThread { app.settings.theme.set("system") }

        // landscape
        TestKit.device.setOrientationLandscape()
        sleep(1500)
        TestKit.screenshot(rule, "12_document_landscape")
        TestKit.checkInsets(rule, "document-landscape")
        TestKit.device.setOrientationNatural()
        sleep(1000)
        TestKit.device.unfreezeRotation()
        runBlocking { app.store.delete(listOf(doc.id)) }
    }

    /** Presses Back (at most [max] times) until a node tagged [tag] shows; screenshot of where it got stuck. */
    private fun backTo(tag: String, max: Int) {
        repeat(max) { i ->
            if (rule.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()) return
            // an emulator "X isn't responding" dialog (often Pixel Launcher) swallows Back: wait it out
            TestKit.device.findObject(androidx.test.uiautomator.By.text("Wait"))?.let { it.click(); rule.waitForIdle(); sleep(600) }
            if (rule.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()) return
            TestKit.device.pressBack(); rule.waitForIdle(); sleep(600)
            Log.i("T17Test", "back ${i + 1}")
        }
        if (rule.onAllNodesWithTag(tag).fetchSemanticsNodes().isEmpty()) { TestKit.screenshot(rule, "99_stuck_$tag"); error("could not get back to $tag") }
    }

    private fun sleep(ms: Long) = android.os.SystemClock.sleep(ms)
}
