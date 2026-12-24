package vn.t17.smartscan

import android.util.Log
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import vn.t17.scan.enhance.Bitmaps
import vn.t17.smartscan.TestKit.app
import vn.t17.smartscan.data.Review
import kotlin.math.abs

/**
 * Pages shown one by one as sheets with "Thêm trang" at the bottom; "Ghép vào 1 trang": two pages on one A4
 * sheet (grid, real-size cards), saved as one page, edited again and split back; the ID card path (front and
 * back from the camera go straight to the card layout).
 */
@RunWith(AndroidJUnit4::class)
class CombineTest {
    @get:Rule val rule = createAndroidComposeRule<MainActivity>()

    private fun has(tag: String) = rule.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()
    private fun pages(id: String) = app.store.doc(id)!!.pages

    @Test fun combinePagesOnOneSheetThenSplit() {
        runBlocking { app.store.delete(app.store.docs.value.map { it.id }) }
        rule.runOnUiThread { app.settings.reviewCorners.set(false); app.settings.docView.set("scroll") }
        val d = TestKit.sampleDoc("Ghép trang thử", 3)
        TestKit.waitCleaned(d.id)
        rule.waitUntil(10_000) { has("doc") }
        rule.onAllNodesWithTag("doc").onFirst().performClick()

        // page by page, with the add buttons after the last page
        rule.waitUntil(20_000) { has("scrollPage") }
        Thread.sleep(1200)
        TestKit.screenshot(rule, "50_document_pages")
        TestKit.checkInsets(rule, "document-pages")
        rule.onNodeWithTag("scrollPages").performScrollToNode(hasTestTag("addPageTile"))
        Thread.sleep(600)
        TestKit.screenshot(rule, "51_document_add")
        assertTrue(has("addImportTile") && has("addCardTile"))

        // select pages 1 and 2 -> "Ghép vào 1 trang"
        rule.onNodeWithTag("selectPages").performClick()
        rule.waitUntil(10_000) { rule.onAllNodesWithTag("page").fetchSemanticsNodes().size >= 2 }
        rule.onAllNodesWithTag("page")[0].performClick()
        rule.onAllNodesWithTag("page")[1].performClick()
        rule.onNodeWithTag("combinePages").performClick()
        rule.waitUntil(30_000) { has("combinePreview") && has("layout_2") }
        Thread.sleep(1500)
        rule.onNodeWithTag("layout_2").performClick()
        Thread.sleep(1500)
        TestKit.screenshot(rule, "52_combine_grid")
        TestKit.checkInsets(rule, "combine")
        rule.onNodeWithTag("layout_card").performClick()
        Thread.sleep(1500)
        TestKit.screenshot(rule, "53_combine_card")
        rule.onNodeWithTag("layout_auto").performClick()
        Thread.sleep(500)
        rule.onNodeWithTag("combineSave").performClick()

        // one sheet in place of the two pages, A4 shaped, made of both
        TestKit.waitFor(30_000, "sheet saved") { pages(d.id).size == 2 }
        val sheet = pages(d.id)[0]
        val combo = sheet.combo
        assertNotNull("first page is the sheet", combo)
        assertEquals(2, combo!!.parts.size)
        assertEquals("auto", combo.layout)
        TestKit.waitCleaned(d.id)
        val out = app.store.file(d.id, pages(d.id)[0].out)!!
        val (w, h) = Bitmaps.size(out)
        Log.i("T17Test", "sheet ${w}x$h")
        assertTrue("A4 sheet, got ${w}x$h", abs(w.toDouble() / h - 210.0 / 297) < .01)
        rule.waitUntil(20_000) { has("comboEdit") && !has("combineSave") }
        rule.onNodeWithTag("scrollPages").performScrollToNode(hasTestTag("comboEdit"))
        Thread.sleep(800)
        TestKit.screenshot(rule, "54_document_sheet")

        // edit the sheet again: split it back into its pages
        rule.onAllNodesWithTag("comboEdit").onFirst().performClick()
        rule.waitUntil(20_000) { has("combineSplit") }
        rule.onNodeWithTag("combineSplit").performClick()
        TestKit.waitFor(20_000, "split") { pages(d.id).size == 3 && pages(d.id).none { it.combo != null } }
        assertTrue(pages(d.id).all { it.ready })

        // ID card front + back from the camera: straight to the real-size card layout
        rule.waitUntil(20_000) { has("scrollPages") && !has("combineSplit") }
        val ids = pages(d.id).take(2).map { it.id }
        rule.runOnUiThread { Review.combineLater(d.id, ids, "card") }
        rule.waitUntil(20_000) { has("combinePreview") }
        rule.waitUntil(20_000) { rule.onAllNodesWithText("cỡ thật 85,6", substring = true).fetchSemanticsNodes().isNotEmpty() }
        Thread.sleep(1200)
        rule.onNodeWithTag("combineSave").performClick()
        TestKit.waitFor(30_000, "card sheet") { pages(d.id).size == 2 && pages(d.id)[0].combo?.layout == "card" }
        rule.waitUntil(20_000) { has("scrollPages") && !has("combineSave") }
        runBlocking { app.store.delete(listOf(d.id)) }
    }
}
