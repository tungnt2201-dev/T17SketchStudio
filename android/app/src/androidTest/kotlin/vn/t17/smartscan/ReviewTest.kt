package vn.t17.smartscan

import android.net.Uri
import android.util.Log
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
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
 * Smart Cut review after an import: the corner frame opens for each new photo, then the filter, then the
 * next photo; "same filter for the next photos" carries the mode; the saved pages keep the corners shown.
 */
@RunWith(AndroidJUnit4::class)
class ReviewTest {
    @get:Rule val rule = createAndroidComposeRule<MainActivity>()

    @Test fun cornersThenFilterForEachImportedPhoto() {
        runBlocking { app.store.delete(app.store.docs.value.map { it.id }) }
        rule.runOnUiThread { app.settings.reviewCorners.set(true) }
        val d = runBlocking { app.store.create("Smart Cut thử") }
        val files = (0 until 2).map { i -> TestKit.savePhoto(TestKit.pagePhoto(TestKit.PAGE_TEXT[i], if (i == 0) 5f else -4f), "rv_$i.jpg") }
        // the same path as "Nhập ảnh" in the library: import, queue the new photos, open the document
        runBlocking { app.store.import(d.id, files.map { Uri.fromFile(it) }) }
        Review.queueNew(d.id, emptySet())
        rule.waitUntil(10_000) { rule.onAllNodesWithTag("doc").fetchSemanticsNodes().isNotEmpty() }
        rule.onAllNodesWithTag("doc").onFirst().performClick()

        // page 1: corner frame first
        rule.waitUntil(20_000) { rule.onAllNodesWithTag("cropCanvas").fetchSemanticsNodes().isNotEmpty() }
        rule.waitUntil(20_000) { rule.onAllNodesWithTag("reviewToFilter").fetchSemanticsNodes().isNotEmpty() }
        Thread.sleep(1500) // page edges found
        TestKit.screenshot(rule, "40_review_corners")
        TestKit.checkInsets(rule, "review-corners")
        // move the top-left corner a little by hand
        rule.onNodeWithTag("cropCanvas").performTouchInput {
            val w = width.toFloat(); val h = height.toFloat()
            down(androidx.compose.ui.geometry.Offset(w * .16f, h * .12f))
            for (i in 1..10) { moveBy(androidx.compose.ui.geometry.Offset(w * .004f, h * .003f)); advanceEventTime(30) }
            up()
        }
        rule.onNodeWithTag("reviewToFilter").performClick()
        rule.waitUntil(20_000) { rule.onAllNodesWithTag("preview").fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithTag("mode_bw").performScrollTo().performClick()
        rule.onNodeWithTag("sameFilter").performClick()
        Thread.sleep(800)
        TestKit.screenshot(rule, "41_review_filter")
        TestKit.checkInsets(rule, "review-filter")
        rule.onNodeWithTag("reviewNext").performClick()

        // page 2: corners, then the filter is already the one chosen for page 1
        rule.waitUntil(20_000) { rule.onAllNodesWithTag("reviewToFilter").fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithTag("reviewToFilter").performClick()
        rule.waitUntil(20_000) { rule.onAllNodesWithTag("reviewNext").fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithTag("reviewNext").performClick()

        // back on the document
        rule.waitUntil(20_000) { rule.onAllNodesWithTag("page").fetchSemanticsNodes().size == 2 }
        val pages = app.store.doc(d.id)!!.pages
        Log.i("T17Test", "review result: " + pages.map { it.job.mode to it.job.quad?.map { p -> "%.2f,%.2f".format(p[0], p[1]) } })
        assertEquals(listOf("bw", "bw"), pages.map { it.job.mode })
        assertTrue("corners saved", pages.all { it.job.quad != null })
        TestKit.waitCleaned(d.id)
        assertTrue(app.store.doc(d.id)!!.pages.all { it.ready })
        TestKit.screenshot(rule, "42_review_document")
        runBlocking { app.store.delete(listOf(d.id)) }
    }
}
