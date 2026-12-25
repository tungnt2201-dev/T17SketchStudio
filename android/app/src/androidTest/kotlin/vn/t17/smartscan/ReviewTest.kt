package vn.t17.smartscan

import android.net.Uri
import android.util.Log
import androidx.compose.ui.test.doubleClick
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTouchInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import vn.t17.smartscan.TestKit.app
import vn.t17.smartscan.data.Review

/**
 * The scan flow after an import: review screen with the Smart Cut frame (pictures from the phone), filter
 * strip, fine-tune sheet, compare, "apply to all", next page, ✓ saves all -> document in scroll view (zoom),
 * then "Sửa" opens the same review for existing pages without the corner frame.
 */
@RunWith(AndroidJUnit4::class)
class ReviewTest {
    @get:Rule val rule = createAndroidComposeRule<MainActivity>()

    private fun has(tag: String) = rule.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()

    @Test fun reviewFiltersCornersThenDocument() {
        runBlocking { app.store.delete(app.store.docs.value.map { it.id }) }
        rule.runOnUiThread { app.settings.reviewCorners.set(true); app.settings.alwaysCorners.set(false); app.settings.docView.set("scroll") }
        val d = runBlocking { app.store.create("Luồng quét thử") }
        val files = (0 until 2).map { i -> TestKit.savePhoto(TestKit.pagePhoto(TestKit.PAGE_TEXT[i], if (i == 0) 5f else -4f), "rv_$i.jpg") }
        // the same path as "Nhập ảnh": import, queue the new pictures, open the document
        runBlocking { app.store.import(d.id, files.map { Uri.fromFile(it) }) }
        Review.queueNew(d.id, emptySet(), fromPhone = true)
        rule.waitUntil(10_000) { has("doc") }
        rule.onAllNodesWithTag("doc").onFirst().performClick()

        // page 1 (from the phone): the corner frame opens first
        rule.waitUntil(20_000) { has("cropCanvas") }
        Thread.sleep(1500)
        TestKit.screenshot(rule, "40_review_corners")
        TestKit.checkInsets(rule, "review-corners")
        rule.onNodeWithTag("cropCanvas").performTouchInput {
            val w = width.toFloat(); val h = height.toFloat()
            down(androidx.compose.ui.geometry.Offset(w * .16f, h * .12f))
            for (i in 1..10) { moveBy(androidx.compose.ui.geometry.Offset(w * .004f, h * .003f)); advanceEventTime(30) }
            up()
        }
        rule.onNodeWithTag("cropNext").performClick()

        // filters: strip of small renderings, apply to all, black & white, fine-tune sheet
        rule.waitUntil(20_000) { has("filterStrip") && has("preview") }
        Thread.sleep(2500) // thumbnails
        TestKit.screenshot(rule, "41_review_filters")
        TestKit.checkInsets(rule, "review-filters")
        rule.onNodeWithTag("applyAll").performClick()
        rule.onNodeWithTag("filterStrip").performScrollToNode(androidx.compose.ui.test.hasTestTag("filter_bw"))
        rule.onNodeWithTag("filter_bw").performClick()
        rule.onNodeWithTag("filter_bw").performClick()
        rule.waitUntil(5_000) { rule.onAllNodesWithText("Tinh chỉnh", substring = true).fetchSemanticsNodes().isNotEmpty() }
        TestKit.screenshot(rule, "42_review_tune")
        TestKit.device.pressBack(); rule.waitForIdle(); Thread.sleep(500)
        // hold "So sánh": the photo shows
        rule.onNodeWithTag("compare").performTouchInput { down(center) }
        Thread.sleep(600)
        TestKit.screenshot(rule, "43_review_compare")
        rule.onNodeWithTag("compare").performTouchInput { up() }

        // page 2 (from the phone): corner frame again, then save all
        rule.onNodeWithTag("reviewNextPage").performClick()
        rule.waitUntil(20_000) { has("cropDone") }
        rule.onNodeWithTag("cropDone").performClick()
        rule.waitUntil(20_000) { has("reviewSave") }
        rule.onNodeWithTag("reviewSave").performClick()

        // document, scroll view
        rule.waitUntil(20_000) { has("scrollPages") && !has("reviewSave") }
        assertEquals(2, app.store.doc(d.id)!!.pages.size)
        val pages = app.store.doc(d.id)!!.pages
        Log.i("T17Test", "review result: " + pages.map { it.job.mode to it.job.quad?.map { p -> "%.2f,%.2f".format(p[0], p[1]) } })
        assertEquals(listOf("bw", "bw"), pages.map { it.job.mode })
        assertTrue("corners saved", pages.all { it.job.quad != null })
        TestKit.waitCleaned(d.id)
        assertTrue(app.store.doc(d.id)!!.pages.all { it.ready })
        Thread.sleep(1000)
        TestKit.screenshot(rule, "44_document_scroll")
        TestKit.checkInsets(rule, "document-scroll")
        rule.onNodeWithTag("scrollPages").performTouchInput { doubleClick(center) }
        Thread.sleep(800)
        TestKit.screenshot(rule, "45_document_zoom")
        rule.onNodeWithTag("scrollPages").performTouchInput { doubleClick(center) }

        // "Sửa": the review screen for existing pages, no corner frame by itself
        rule.onNodeWithTag("editPages").performClick()
        rule.waitUntil(20_000) { has("reviewSave") }
        Thread.sleep(1000)
        assertTrue("no corner frame when editing", !has("cropCanvas"))
        rule.onNodeWithTag("reviewSave").performClick()
        rule.waitUntil(20_000) { has("scrollPages") }
        runBlocking { app.store.delete(listOf(d.id)) }
    }
}
