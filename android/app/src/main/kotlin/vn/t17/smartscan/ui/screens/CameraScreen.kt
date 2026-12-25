package vn.t17.smartscan.ui.screens

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings as AndroidSettings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoMode
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.FlashOff
import androidx.compose.material.icons.filled.FlashOn
import androidx.compose.material.icons.filled.NoPhotography
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.PictureAsPdf
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import vn.t17.scan.camera.CameraPreview
import vn.t17.scan.camera.LiveQuad
import vn.t17.scan.camera.PageAnalyzer
import vn.t17.scan.camera.ScanCamera
import vn.t17.scan.export.Exporter
import vn.t17.smartscan.App
import vn.t17.smartscan.data.newId
import vn.t17.smartscan.ui.ConfirmDialog
import vn.t17.smartscan.ui.FileImage
import java.io.File

/**
 * Scanning camera: live page outline, shutter, optional auto-capture when the page holds still, several
 * pages in a row. Full screen, but every control stays inside the safe area (status bar, cut-out, gesture bar).
 */
@Composable
fun CameraScreen(docId: String?, back: () -> Unit, done: (String) -> Unit, replacePage: String? = null, card: Boolean = false) {
    val ctx = LocalContext.current
    val app = App.instance
    val scope = rememberCoroutineScope()
    var granted by remember { mutableStateOf(ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) }
    var asked by remember { mutableStateOf(false) }
    val perm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted = it; asked = true }
    LaunchedEffect(Unit) { if (!granted) perm.launch(Manifest.permission.CAMERA) }

    val shots = remember { mutableStateListOf<File>() }
    // "Thẻ 2 mặt": front and back of an ID card / driving licence, then both on one A4 sheet at real size
    var cardMode by remember { mutableStateOf(card && replacePage == null) }
    var confirmDiscard by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    fun finish() {
        if (shots.isEmpty()) { back(); return }
        if (saving) return
        saving = true
        scope.launch {
            if (replacePage != null && docId != null) {
                app.store.replaceSource(docId, replacePage, shots.first())
                shots.drop(1).forEach { it.delete() }
                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) { shots.clear(); done(docId) }
                return@launch
            }
            val id = docId ?: app.store.create(Exporter.defaultName("Tài liệu")).id
            val before = vn.t17.smartscan.data.Review.pageIds(id)
            app.store.addPhotos(id, shots.toList())
            if (cardMode) {
                // cards: exact card shape, colours as photographed; then onto one sheet
                app.store.update(id) { d -> d.copy(pages = d.pages.map { if (it.id in before) it else it.copy(job = vn.t17.scan.core.ScanCore.defaultJob("original").copy(aspect = "card")) }) }
                vn.t17.smartscan.data.Review.combineLater(id, app.store.doc(id)?.pages?.map { it.id }?.filter { it !in before } ?: emptyList(), "card")
            }
            vn.t17.smartscan.data.Review.queueNew(id, before)
            kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) { shots.clear(); done(id) }
        }
    }
    // pictures and PDFs from the phone, right from the camera screen (shots taken so far go first)
    var importing by remember { mutableStateOf(false) }
    val importer = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isEmpty() || importing) return@rememberLauncherForActivityResult
        importing = true
        scope.launch {
            try {
                val id = docId ?: app.store.create(Exporter.defaultName("Tài liệu")).id
                if (shots.isNotEmpty()) {
                    val b0 = vn.t17.smartscan.data.Review.pageIds(id)
                    app.store.addPhotos(id, shots.toList())
                    vn.t17.smartscan.data.Review.queueNew(id, b0)
                }
                val before = vn.t17.smartscan.data.Review.pageIds(id)
                app.store.import(id, uris)
                vn.t17.smartscan.data.Review.queueNew(id, before, fromPhone = true)
                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) { shots.clear(); done(id) }
            } catch (e: Exception) {
                vn.t17.smartscan.data.CrashLog.write("import from camera", e)
                android.widget.Toast.makeText(ctx, e.message ?: "Không nhập được tệp", android.widget.Toast.LENGTH_LONG).show()
            } finally { importing = false }
        }
    }
    val batchPref by app.settings.captureBatch.state.collectAsStateWithLifecycle()
    val batch = batchPref && replacePage == null && !cardMode
    BackHandler { if (shots.isNotEmpty()) confirmDiscard = true else back() }

    // fallback: the phone's own camera app (Settings, or when the in-app camera does not run on this phone)
    val systemSetting by app.settings.systemCamera.state.collectAsStateWithLifecycle()
    var systemMode by remember { mutableStateOf(systemSetting) }
    var pendingShot by remember { mutableStateOf<File?>(null) }
    var systemError by remember { mutableStateOf<String?>(null) }
    val systemCam = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val f = pendingShot
        pendingShot = null
        if (ok && f != null && f.length() > 0) shots.add(f) else f?.delete()
    }
    fun systemShot() {
        val f = File(File(app.cacheDir, "capture").apply { mkdirs() }, "shot_${newId()}.jpg")
        val uri = androidx.core.content.FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f)
        pendingShot = f
        try { systemCam.launch(uri) } catch (e: Exception) {
            pendingShot = null
            systemError = "Máy không có app Camera để chụp"
            vn.t17.smartscan.data.CrashLog.write("system camera", e)
        }
    }
    LaunchedEffect(systemMode, granted) { if (systemMode && shots.isEmpty() && pendingShot == null && granted) systemShot() }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        if (!granted) {
            Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                Icon(Icons.Default.NoPhotography, null, Modifier.size(64.dp), tint = Color.White)
                Text("Cần quyền dùng camera để quét giấy tờ. Ảnh chỉ được lưu trong app, không gửi đi đâu.", color = Color.White, textAlign = TextAlign.Center, modifier = Modifier.padding(16.dp))
                Button({ if (asked) ctx.startActivity(Intent(AndroidSettings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", ctx.packageName, null))) else perm.launch(Manifest.permission.CAMERA) }) {
                    Text(if (asked) "Mở cài đặt quyền" else "Cho phép camera")
                }
                FilledTonalButton(back, Modifier.padding(top = 8.dp)) { Text("Quay lại") }
            }
            return@Box
        }
        if (systemMode) SystemCameraBody(shots, saving, systemError, shoot = ::systemShot, inApp = { systemMode = false; systemError = null },
            close = { if (shots.isNotEmpty()) confirmDiscard = true else back() }, finish = ::finish)
        else CameraBody(shots = shots, saving = saving || importing, onClose = { if (shots.isNotEmpty()) confirmDiscard = true else back() }, finish = ::finish,
            useSystem = { systemMode = true }, batch = batch, canBatch = replacePage == null, setBatch = { cardMode = false; app.settings.captureBatch.set(it) },
            cardMode = cardMode, setCard = { cardMode = true },
            import = if (replacePage == null) { types -> importer.launch(types) } else null)
        if (importing) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .6f)), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                androidx.compose.material3.CircularProgressIndicator(color = Color.White)
                Text("Đang nhập tệp…", color = Color.White, modifier = Modifier.padding(top = 12.dp))
            }
        }
    }
    if (confirmDiscard) ConfirmDialog("Bỏ ${shots.size} ảnh vừa chụp?", "Các trang vừa chụp chưa được lưu vào tài liệu.", "Bỏ ảnh",
        onConfirm = { shots.forEach { it.delete() }; shots.clear(); back() }, onDismiss = { confirmDiscard = false })
}

@Composable
private fun CameraBody(
    shots: MutableList<File>, saving: Boolean, onClose: () -> Unit, finish: () -> Unit, useSystem: () -> Unit,
    batch: Boolean, canBatch: Boolean, setBatch: (Boolean) -> Unit, import: ((Array<String>) -> Unit)?,
    cardMode: Boolean = false, setCard: () -> Unit = {},
) {
    val app = App.instance
    val scope = rememberCoroutineScope()
    var live by remember { mutableStateOf<LiveQuad?>(null) }
    val analyzer = remember { PageAnalyzer { live = it } }
    var camera by remember { mutableStateOf<ScanCamera?>(null) }
    var torch by remember { mutableStateOf(false) }
    val auto by app.settings.autoCapture.state.collectAsStateWithLifecycle()
    var busy by remember { mutableStateOf(false) }
    var lastShot by remember { mutableStateOf(0L) }
    var error by remember { mutableStateOf<String?>(null) }
    var status by remember { mutableStateOf<String?>(null) }
    var failed by remember { mutableStateOf<String?>(null) }
    var ready by remember { mutableStateOf(false) }
    val flash = remember { Animatable(0f) }

    fun shoot() {
        val cam = camera ?: return
        if (busy) return
        busy = true
        scope.launch {
            try {
                val f = File(File(app.cacheDir, "capture").apply { mkdirs() }, "shot_${newId()}.jpg")
                launch { flash.snapTo(.8f); flash.animateTo(0f, tween(250)) }
                cam.takePicture(f)
                shots.add(f)
                lastShot = System.currentTimeMillis()
                // "Đơn": one page, then straight to the review screen; "Thẻ 2 mặt": after the back
                if (cardMode) { if (shots.size >= 2) finish() } else if (!batch) finish()
            } catch (e: Exception) {
                error = "Không chụp được: ${e.message}"
                vn.t17.smartscan.data.CrashLog.write("capture", e)
            } finally { busy = false }
        }
    }
    // auto-capture: a confident outline that holds still ~1.2 s, at most one shot every 2.5 s
    LaunchedEffect(live, auto) {
        val l = live ?: return@LaunchedEffect
        if (auto && ready && !busy && l.confidence >= .6 && l.steadyMs > 1200 && System.currentTimeMillis() - lastShot > 2500) shoot()
    }

    Column(Modifier.fillMaxSize()) {
        // top controls, below the status bar and any cut-out
        Row(
            Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars.union(WindowInsets.displayCutout)).padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClose, Modifier.testTag("cameraClose")) { Icon(Icons.Default.Close, "Đóng", tint = Color.White) }
            Spacer(Modifier.weight(1f))
            IconButton(useSystem) { Icon(Icons.Default.PhotoCamera, "Chụp bằng app Camera của máy", tint = Color.White) }
            IconButton({ app.settings.autoCapture.set(!auto) }, colors = IconButtonDefaults.iconButtonColors(containerColor = if (auto) MaterialTheme.colorScheme.primary else Color.Transparent)) {
                Icon(Icons.Default.AutoMode, if (auto) "Tắt tự chụp" else "Bật tự chụp", tint = Color.White)
            }
            IconButton({ torch = !torch; camera?.setTorch(torch) }) { Icon(if (torch) Icons.Default.FlashOn else Icons.Default.FlashOff, if (torch) "Tắt đèn" else "Bật đèn", tint = Color.White) }
        }
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
            val aspect = live?.frameAspect ?: .75f
            // the preview is shown whole (FIT_CENTER), so the outline maps 1:1 onto the fitted 3:4 box
            Box(Modifier.aspectRatio(aspect, matchHeightConstraintsFirst = maxWidth / maxHeight > aspect)) {
                CameraPreview(Modifier.fillMaxSize(), analyzer, onCamera = { camera = it },
                    onError = { failed = it.message ?: it.javaClass.simpleName; vn.t17.smartscan.data.CrashLog.write("camera failed", it) },
                    onStatus = { status = it; if (it != null) live = null },
                    log = { m, e -> vn.t17.smartscan.data.CrashLog.write("camera: $m", e) },
                    onReady = { ready = it })
                Canvas(Modifier.fillMaxSize()) {
                    val q = live?.quad ?: return@Canvas
                    val p = Path().apply {
                        moveTo((q[0][0] * size.width).toFloat(), (q[0][1] * size.height).toFloat())
                        for (i in 1..3) lineTo((q[i][0] * size.width).toFloat(), (q[i][1] * size.height).toFloat())
                        // this.close(): a bare close() here would call the screen's close callback and leave the camera
                        this.close()
                    }
                    val good = (live?.confidence ?: 0.0) >= .6
                    val c = if (good) Color(0xFF4CAF50) else Color(0xFFFFC94D)
                    drawPath(p, c.copy(alpha = .18f))
                    drawPath(p, c, style = Stroke(width = 3.dp.toPx()))
                    for (pt in q) drawCircle(c, 6.dp.toPx(), Offset((pt[0] * size.width).toFloat(), (pt[1] * size.height).toFloat()))
                }
                Box(Modifier.fillMaxSize().background(Color.White.copy(alpha = flash.value)))
            }
            val hint = when {
                error != null -> error!!
                status != null -> status!!
                cardMode && shots.isEmpty() -> "Thẻ: chụp MẶT TRƯỚC (1/2)"
                cardMode -> "Thẻ: chụp MẶT SAU (2/2), hoặc ✓ nếu chỉ có 1 mặt"
                live == null -> "Đưa cả trang giấy vào khung hình"
                (live?.confidence ?: 0.0) < .6 -> "Giữ máy thẳng, đủ sáng"
                auto -> "Giữ yên để tự chụp…"
                else -> "Đã thấy trang giấy"
            }
            Text(hint, color = Color.White, style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.testTag("cameraHint").align(Alignment.TopCenter).padding(top = 12.dp).clip(RoundedCornerShape(50)).background(Color.Black.copy(alpha = .55f)).padding(horizontal = 14.dp, vertical = 6.dp))
            failed?.let { why ->
                Column(Modifier.align(Alignment.Center).padding(24.dp).clip(RoundedCornerShape(16.dp)).background(Color.Black.copy(alpha = .8f)).padding(20.dp).testTag("cameraFailed"),
                    horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(Icons.Default.NoPhotography, null, Modifier.size(40.dp), tint = Color.White)
                    Text("Camera trong app không chạy được trên máy này", color = Color.White, style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 8.dp))
                    Text(why, color = Color.White.copy(alpha = .75f), style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 4.dp))
                    Button(useSystem, Modifier.padding(top = 12.dp).testTag("useSystemCamera")) { Text("Chụp bằng app Camera của máy") }
                    FilledTonalButton({ failed = null; status = null; camera?.retry() }, Modifier.padding(top = 4.dp)) { Text("Thử lại") }
                }
            }
        }
        // single / batch / ID card switch (own row: three labels do not fit beside the thumbnail on small phones)
        if (canBatch) Box(Modifier.fillMaxWidth().padding(top = 6.dp, start = 8.dp, end = 8.dp), contentAlignment = Alignment.Center) {
            Row(Modifier.horizontalScroll(rememberScrollState()).clip(RoundedCornerShape(50)).background(Color.White.copy(alpha = .16f)).padding(3.dp)) {
                listOf("single" to "Đơn", "batch" to "Hàng loạt", "card" to "Thẻ 2 mặt").forEach { (m, t) ->
                    val on = when (m) { "card" -> cardMode; "batch" -> batch; else -> !batch && !cardMode }
                    Text(t, color = if (on) Color.Black else Color.White, style = MaterialTheme.typography.labelLarge, maxLines = 1,
                        modifier = Modifier.clip(RoundedCornerShape(50)).background(if (on) Color.White else Color.Transparent)
                            .clickable { if (m == "card") setCard() else setBatch(m == "batch") }.padding(horizontal = 14.dp, vertical = 8.dp)
                            .testTag(when (m) { "batch" -> "modeBatch"; "card" -> "modeCard"; else -> "modeSingle" }))
                }
            }
        }
        // the last shot and "Xong"
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(64.dp), contentAlignment = Alignment.Center) {
                if (shots.isNotEmpty()) BadgedBox(badge = { Badge { Text("${shots.size}") } }) {
                    FileImage(shots.last(), 200, Modifier.size(56.dp).clip(RoundedCornerShape(8.dp)).border(2.dp, Color.White, RoundedCornerShape(8.dp)), ContentScale.Crop, "Ảnh vừa chụp")
                }
            }
            Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                if (!canBatch) Text("Chụp lại trang này", color = Color.White, style = MaterialTheme.typography.labelLarge)
                else if (cardMode) Text(if (shots.isEmpty()) "Mặt trước" else "Mặt sau", color = Color.White, style = MaterialTheme.typography.labelLarge)
            }
            Box(Modifier.size(64.dp), contentAlignment = Alignment.Center) {
                if (shots.isNotEmpty()) IconButton(finish, enabled = !saving, modifier = Modifier.size(56.dp).testTag("cameraDone"),
                    colors = IconButtonDefaults.filledIconButtonColors(containerColor = MaterialTheme.colorScheme.primary)) { Icon(Icons.Default.Check, "Xong", tint = MaterialTheme.colorScheme.onPrimary) }
            }
        }
        // bottom controls, above the navigation / gesture bar
        Row(
            Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.displayCutout)).padding(horizontal = 12.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                if (import != null) CamAction(Icons.Default.Image, "Nhập ảnh", "importImages") { import(arrayOf("image/*")) }
            }
            Box(
                Modifier.size(78.dp).clip(CircleShape).border(4.dp, Color.White, CircleShape).padding(7.dp).clip(CircleShape)
                    .background(if (busy || !ready) Color.Gray else Color.White).clickable(enabled = camera != null && ready && !busy && !saving) { shoot() }.testTag("shutter"),
            )
            Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                if (import != null) CamAction(Icons.Default.PictureAsPdf, "Nhập PDF", "importPdf") { import(arrayOf("application/pdf")) }
            }
        }
    }
}

@Composable
private fun CamAction(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, tag: String, onClick: () -> Unit) {
    Column(Modifier.clip(RoundedCornerShape(12.dp)).clickable(onClick = onClick).padding(horizontal = 10.dp, vertical = 6.dp).testTag(tag), horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(icon, null, tint = Color.White)
        Text(label, color = Color.White, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 2.dp))
    }
}

/** Pictures taken with the phone's own camera app: each comes back here, then "Chụp tiếp" or "Xong". */
@Composable
private fun SystemCameraBody(shots: List<File>, saving: Boolean, error: String?, shoot: () -> Unit, inApp: () -> Unit, close: () -> Unit, finish: () -> Unit) {
    Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            IconButton(close) { Icon(Icons.Default.Close, "Đóng", tint = Color.White) }
            Text("Chụp bằng app Camera của máy", color = Color.White, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
        }
        Box(Modifier.weight(1f).fillMaxWidth().padding(vertical = 12.dp), contentAlignment = Alignment.Center) {
            if (shots.isNotEmpty()) FileImage(shots.last(), 1200, Modifier.fillMaxSize(), ContentScale.Fit, "Ảnh vừa chụp")
            else Text(error ?: "Chụp trang giấy bằng app Camera, bấm dấu ✓ của app đó để đưa ảnh vào đây. Sau đó bạn chọn 4 góc trang và bộ lọc.",
                color = Color.White, textAlign = TextAlign.Center, modifier = Modifier.padding(24.dp))
        }
        if (shots.isNotEmpty()) Text("Đã chụp ${shots.size} trang", color = Color.White, modifier = Modifier.padding(bottom = 8.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilledTonalButton(shoot, Modifier.weight(1f).testTag("systemShoot")) { Text(if (shots.isEmpty()) "Mở camera" else "Chụp tiếp") }
            Button(finish, Modifier.weight(1f), enabled = shots.isNotEmpty() && !saving) { Text("Xong") }
        }
        androidx.compose.material3.TextButton(inApp) { Text("Dùng camera quét trong app", color = Color.White) }
    }
}
