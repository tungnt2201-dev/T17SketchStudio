package vn.t17.smartscan

import android.Manifest
import android.content.pm.PackageManager
import android.util.Log
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.rule.GrantPermissionRule
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import vn.t17.smartscan.TestKit.app

/** Camera scan on the emulator's virtual camera: preview, two shots, finish -> a new 2-page document. */
@RunWith(AndroidJUnit4::class)
class CameraTest {
    @get:Rule(order = 0) val permission: GrantPermissionRule = GrantPermissionRule.grant(Manifest.permission.CAMERA)
    @get:Rule(order = 1) val rule = createAndroidComposeRule<MainActivity>()

    @Test fun captureTwoPages() {
        assumeTrue("no camera", app.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY))
        runBlocking { app.store.delete(app.store.docs.value.map { it.id }) }
        rule.waitForIdle()
        rule.onNodeWithTag("scan").performClick()
        rule.waitUntil(20_000) { rule.onAllNodes(androidx.compose.ui.test.hasTestTag("shutter").and(androidx.compose.ui.test.isEnabled())).fetchSemanticsNodes().isNotEmpty() }
        android.os.SystemClock.sleep(2500) // let the camera settle
        TestKit.screenshot(rule, "30_camera")
        TestKit.checkInsets(rule, "camera")
        repeat(2) {
            rule.onNodeWithTag("shutter").performClick()
            rule.waitUntil(20_000) { rule.onAllNodes(androidx.compose.ui.test.hasTestTag("shutter").and(androidx.compose.ui.test.isEnabled())).fetchSemanticsNodes().isNotEmpty() }
        }
        val shot = runCatching { rule.waitUntil(10_000) { rule.onAllNodes(androidx.compose.ui.test.hasTestTag("cameraDone")).fetchSemanticsNodes().isNotEmpty() } }.isSuccess
        if (!shot) {
            val hint = rule.onAllNodesWithTag("cameraHint").fetchSemanticsNodes().firstOrNull()
                ?.config?.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.Text)?.joinToString() ?: "(camera did not start)"
            TestKit.screenshot(rule, "31_camera_error")
            Log.i("T17Test", "camera could not capture: $hint")
            // some emulator images have no working camera (CameraX finds none, or the shot never arrives)
            val failed = rule.onAllNodesWithTag("cameraFailed").fetchSemanticsNodes().isNotEmpty()
            Log.i("T17Test", "camera log:\n" + vn.t17.smartscan.data.CrashLog.text().takeLast(3000))
            assumeTrue("emulator camera did not deliver a picture: $hint", !(failed || hint.startsWith("Không chụp được") || hint.startsWith("(camera") || hint.startsWith("Máy này chỉ chạy")))
            error("no picture and no error shown: $hint")
        }
        TestKit.screenshot(rule, "31_camera_shots")
        rule.onNodeWithTag("cameraDone").performClick()
        rule.waitUntil(20_000) { app.store.docs.value.any { it.pages.size == 2 } }
        val d = app.store.docs.value.first { it.pages.size == 2 }
        TestKit.waitCleaned(d.id)
        Log.i("T17Test", "camera doc ${d.name}: " + app.store.doc(d.id)!!.pages.map { it.ready to it.error })
        assertEquals(2, app.store.doc(d.id)!!.pages.count { it.ready })
        // Smart Cut review of the two new pages opens first
        rule.waitUntil(20_000) { rule.onAllNodesWithTag("reviewToFilter").fetchSemanticsNodes().isNotEmpty() }
        TestKit.screenshot(rule, "32_camera_review")
        rule.onNodeWithTag("reviewSkip").performClick()
        rule.waitUntil(20_000) { rule.onAllNodesWithTag("page").fetchSemanticsNodes().size == 2 }
        TestKit.screenshot(rule, "33_camera_document")
        runBlocking { app.store.delete(listOf(d.id)) }
    }
}
