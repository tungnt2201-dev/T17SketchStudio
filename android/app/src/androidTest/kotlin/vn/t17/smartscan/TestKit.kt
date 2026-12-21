package vn.t17.smartscan

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.os.SystemClock
import android.util.Log
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.ComposeTestRule
import androidx.core.view.WindowInsetsCompat
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import kotlinx.coroutines.runBlocking
import vn.t17.smartscan.data.ScanDocument
import java.io.File
import java.text.Normalizer
import kotlin.math.min

/** Shared helpers of the device tests: sample pages, waits, screenshots and the system-bar overlap check. */
object TestKit {
    val instr get() = InstrumentationRegistry.getInstrumentation()
    val app get() = instr.targetContext.applicationContext as App
    val device: UiDevice get() = UiDevice.getInstance(instr)
    /** name of the emulator profile, for screenshot names (passed by CI) */
    val profile: String get() = InstrumentationRegistry.getArguments().getString("device") ?: "local"
    val shots: File get() = File(app.filesDir, "shots").apply { mkdirs() }

    val PAGE_TEXT = listOf(
        listOf("CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM", "Độc lập - Tự do - Hạnh phúc", "BIÊN BẢN BÀN GIAO TÀI LIỆU", "Hôm nay, ngày 21 tháng 12 năm 2026",
            "Bên giao: Phòng kỹ thuật dự án", "Bên nhận: Ban quản lý công trình", "Số lượng: 15 bộ hồ sơ bản vẽ"),
        listOf("Trang hai của tài liệu thử nghiệm", "Nội dung gồm chữ tiếng Việt có dấu", "và một vài từ tiếng Anh: scanner, report", "Ghi chú: kiểm tra thứ tự trang",
            "Người lập biểu ký và ghi rõ họ tên"),
        listOf("Trang ba: bảng kê vật tư", "Xi măng PC40: 120 bao", "Thép phi 16: 2.5 tấn", "Cát vàng: 30 mét khối", "Tổng cộng giá trị: 85.000.000 đồng"),
    )

    /** A photo of a white page with text lying on a dark table, a bit rotated (like a real camera shot). */
    fun pagePhoto(lines: List<String>, angle: Float = 4f, w: Int = 1500, h: Int = 2000): Bitmap {
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        c.drawColor(Color.rgb(58, 54, 50))
        c.save()
        c.rotate(angle, w / 2f, h / 2f)
        val page = RectF(w * .12f, h * .1f, w * .88f, h * .9f)
        c.drawRect(page, Paint().apply { color = Color.rgb(236, 232, 224) })
        // uneven light: a soft shadow over one corner
        c.drawRect(page, Paint().apply { shader = android.graphics.LinearGradient(page.left, page.top, page.right, page.bottom, Color.argb(0, 0, 0, 0), Color.argb(70, 0, 0, 0), android.graphics.Shader.TileMode.CLAMP) })
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(25, 25, 30); textSize = h * .023f }
        var y = page.top + h * .07f
        for (t in lines) { c.drawText(t, page.left + w * .05f, y, p); y += h * .045f }
        c.restore()
        return b
    }

    fun savePhoto(b: Bitmap, name: String): File = File(app.cacheDir, name).also { f -> f.outputStream().use { b.compress(Bitmap.CompressFormat.JPEG, 92, it) } }

    /** A library document with the sample pages, cleaned in the background like camera shots. */
    fun sampleDoc(name: String, pages: Int = 3): ScanDocument = runBlocking {
        val d = app.store.create(name)
        val files = (0 until pages).map { i -> savePhoto(pagePhoto(PAGE_TEXT[i % PAGE_TEXT.size], if (i % 2 == 0) 4f else -3f), "t_${d.id}_$i.jpg") }
        app.store.addPhotos(d.id, files)!!
    }

    fun waitFor(timeoutMs: Long, what: String, cond: () -> Boolean) {
        val end = SystemClock.uptimeMillis() + timeoutMs
        while (!cond()) {
            check(SystemClock.uptimeMillis() < end) { "Timed out waiting for $what" }
            SystemClock.sleep(200)
        }
    }

    fun waitCleaned(docId: String, timeoutMs: Long = 180_000) =
        waitFor(timeoutMs, "pages cleaned") { app.store.doc(docId)?.pages?.all { it.ready || it.error != null } == true }

    fun screenshot(rule: ComposeTestRule?, name: String) {
        rule?.waitForIdle()
        SystemClock.sleep(400)
        val f = File(shots, "${profile}_$name.png")
        device.takeScreenshot(f)
        Log.i("T17Test", "screenshot ${f.absolutePath}")
    }

    /** Status bar, navigation bar / gesture area and camera cutout of the current window, in px. */
    fun unsafe(): Rect {
        var r = Rect()
        instr.runOnMainSync {
            val a = currentActivity() ?: return@runOnMainSync
            val ins = WindowInsetsCompat.toWindowInsetsCompat(a.window.decorView.rootWindowInsets)
                .getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            r = Rect(ins.left, ins.top, ins.right, ins.bottom)
        }
        return r
    }

    private fun currentActivity(): android.app.Activity? {
        var a: android.app.Activity? = null
        val reg = androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry.getInstance()
        a = reg.getActivitiesInStage(androidx.test.runner.lifecycle.Stage.RESUMED).firstOrNull()
        return a
    }

    data class Overlap(val label: String, val bounds: androidx.compose.ui.geometry.Rect)

    /**
     * Every fixed control (buttons, fields, chips: anything clickable that is not inside a scrolling list)
     * must lie fully inside the safe area: not under the status bar, cutout, navigation bar or gesture area.
     */
    fun checkInsets(rule: ComposeTestRule, screen: String) {
        rule.waitForIdle()
        val ins = unsafe()
        val size = device.let { Pair(it.displayWidth, it.displayHeight) }
        val bad = ArrayList<Overlap>()
        rule.onAllNodes(isRoot(), useUnmergedTree = true).fetchSemanticsNodes().forEach { root ->
            // dialogs and sheets are their own windows, smaller than the screen: check only full-screen roots
            val full = root.boundsInWindow.width >= size.first * .95f && root.boundsInWindow.height >= size.second * .8f
            if (full) walk(root, false) { n ->
                val b = n.boundsInWindow
                if (b.width <= 0 || b.height <= 0) return@walk
                val tol = 1f
                if (b.top < ins.top - tol || b.left < ins.left - tol || b.right > root.boundsInWindow.width - ins.right + tol || b.bottom > root.boundsInWindow.height - ins.bottom + tol) {
                    val label = n.config.getOrNull(SemanticsProperties.ContentDescription)?.joinToString()
                        ?: n.config.getOrNull(SemanticsProperties.Text)?.joinToString()
                        ?: n.config.getOrNull(SemanticsProperties.TestTag) ?: "node ${n.id}"
                    bad.add(Overlap(label, b))
                }
            }
        }
        check(bad.isEmpty()) { "[$profile/$screen] controls under system bars (insets $ins): " + bad.joinToString { "${it.label} ${it.bounds}" } }
        Log.i("T17Test", "[$profile/$screen] insets OK $ins")
    }

    private fun walk(n: SemanticsNode, inScroll: Boolean, visit: (SemanticsNode) -> Unit) {
        val scroll = inScroll || n.config.getOrNull(SemanticsActions.ScrollBy) != null
        if (!scroll && n.config.getOrNull(SemanticsActions.OnClick) != null) visit(n)
        n.children.forEach { walk(it, scroll, visit) }
    }

    /** Character error rate between OCR text and the truth, ignoring case and spaces. */
    fun cer(got: String, truth: String): Double {
        fun norm(s: String) = Normalizer.normalize(s, Normalizer.Form.NFC).lowercase().replace(Regex("\\s+"), "")
        val a = norm(got); val b = norm(truth)
        if (b.isEmpty()) return if (a.isEmpty()) 0.0 else 1.0
        var prev = IntArray(a.length + 1) { it }
        for (j in 1..b.length) {
            val cur = IntArray(a.length + 1); cur[0] = j
            for (i in 1..a.length) cur[i] = min(min(cur[i - 1] + 1, prev[i] + 1), prev[i - 1] + if (a[i - 1] == b[j - 1]) 0 else 1)
            prev = cur
        }
        return prev[a.length].toDouble() / b.length
    }
}
