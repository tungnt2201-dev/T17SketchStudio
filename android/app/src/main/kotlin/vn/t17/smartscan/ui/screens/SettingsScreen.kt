package vn.t17.smartscan.ui.screens

import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.selection.selectable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.FileOpen
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import vn.t17.scan.core.ScanCore
import vn.t17.scan.ocr.CatalogPack
import vn.t17.scan.ocr.InstalledPack
import vn.t17.scan.ocr.ModelPacks
import vn.t17.smartscan.App
import vn.t17.smartscan.BuildConfig
import vn.t17.smartscan.data.Settings
import vn.t17.smartscan.ui.ConfirmDialog

/** Model packs: download (pinned + SHA-256), import .t17model, delete. */
class SettingsViewModel : ViewModel() {
    private val app = App.instance
    var installed by mutableStateOf(app.ocr.packs.installed()); private set
    var downloading by mutableStateOf<Pair<String, Float>?>(null); private set
    var message by mutableStateOf<String?>(null)
    var pendingPersonal by mutableStateOf<InstalledPack?>(null)
    private var job: Job? = null
    @Volatile private var stop = false

    private fun refresh() { installed = app.ocr.packs.installed(); app.ocr.close() }

    fun download(p: CatalogPack) {
        if (job?.isActive == true) return
        stop = false
        job = viewModelScope.launch {
            downloading = p.id to 0f
            try {
                withContext(Dispatchers.IO) { app.ocr.packs.download(p, { d, t -> downloading = p.id to (d.toFloat() / t) }, { stop }) }
                message = "Đã cài ${p.name}"
            } catch (e: Exception) {
                message = if (stop) "Đã hủy tải" else "Tải lỗi: ${e.message ?: "không có mạng?"}"
            } finally { downloading = null; refresh() }
        }
    }

    fun cancel() { stop = true }

    fun import(uri: Uri) {
        if (job?.isActive == true) return
        job = viewModelScope.launch {
            downloading = "import" to -1f
            try {
                val p = withContext(Dispatchers.IO) { app.contentResolver.openInputStream(uri)!!.use { app.ocr.packs.importT17Model(it) } }
                message = "Đã nhập ${p.name}"
                if (p.personal) pendingPersonal = p
            } catch (e: Exception) { message = "Không nhập được: ${e.message}" } finally { downloading = null; refresh() }
        }
    }

    fun remove(p: InstalledPack) {
        viewModelScope.launch {
            withContext(Dispatchers.IO) { app.ocr.close(); app.ocr.packs.remove(p) }
            if (app.settings.ocrEngine.value == "pack:" + p.id) app.settings.ocrEngine.set("auto")
            refresh(); message = "Đã xóa ${p.name}"
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(back: () -> Unit) {
    val vm: SettingsViewModel = viewModel()
    val s = App.instance.settings
    val snack = remember { SnackbarHostState() }
    var removing by remember { mutableStateOf<InstalledPack?>(null) }
    var showLicenses by remember { mutableStateOf(false) }
    LaunchedEffect(vm.message) { vm.message?.let { snack.showSnackbar(it); vm.message = null } }
    val importer = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { it?.let(vm::import) }
    Scaffold(
        contentWindowInsets = vn.t17.smartscan.ui.Safe.all,
        snackbarHost = { SnackbarHost(snack) },
        topBar = { TopAppBar(windowInsets = vn.t17.smartscan.ui.Safe.top, title = { Text("Cài đặt") }, navigationIcon = { IconButton(back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Quay lại") } }) },
    ) { pad ->
        LazyColumn(Modifier.fillMaxSize().testTag("settingsList"), contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = pad.calculateTopPadding() + 8.dp, bottom = pad.calculateBottomPadding() + 24.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)) {
            item { Header("Giao diện") }
            item { Choice(s.theme, listOf("system" to "Theo hệ thống", "light" to "Sáng", "dark" to "Tối")) }
            if (Build.VERSION.SDK_INT >= 31) item { Toggle("Màu theo hình nền (Material You)", s.dynamicColor) }
            item { Header("Quét tài liệu") }
            item {
                Text("Chế độ làm sạch mặc định", style = MaterialTheme.typography.labelLarge)
                Choice(s.defaultMode, ScanCore.MODES.map { it.id to it.vi })
            }
            item {
                Toggle("Lấy góc trang bằng AI (chạy trên máy; mô hình 6,7 MB tự tải một lần khi có mạng)", s.aiCorners)
                Text("Mô hình nhỏ nhận ra đúng tờ giấy cần quét (kể cả giấy nằm chồng trên giấy trắng khác), rồi app nắn góc theo mép thật.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            item { Toggle("Tự chụp khi khung trang đứng yên", s.autoCapture) }
            item { Toggle("Mở màn Xem lại (bộ lọc, Smart Cut) ngay sau khi chụp / nhập", s.reviewCorners) }
            item {
                Toggle("Smart Cut bắt buộc: luôn mở khung 4 góc cho mọi ảnh", s.alwaysCorners)
                Text("Tắt (mặc định): khung 4 góc chỉ tự mở với ảnh nhập từ máy, hoặc khi app không chắc mép trang lúc chụp.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            item { Toggle("Chụp bằng app Camera của máy (khi camera trong app không chạy trên máy này)", s.systemCamera) }
            item { Header("Nhận dạng chữ (OCR)") }
            item {
                val choices = remember(vm.installed) { App.instance.ocr.choices() }
                Choice(s.ocrEngine, choices.map { it.id to it.label })
            }
            item {
                Text("Gói mô hình (cài thêm, chạy hoàn toàn offline)", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 8.dp))
                Text("Tesseract tiếng Việt + tiếng Anh có sẵn trong app. Mô hình VietOCR đọc chữ viết tay tốt hơn nhiều, cần tải một lần (~40 MB) rồi dùng offline.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            ModelPacks.CATALOG.forEach { p ->
                item(key = "cat-" + p.id) { CatalogCard(vm, p) }
            }
            vm.installed.filter { i -> ModelPacks.CATALOG.none { it.id == i.id } }.forEach { p ->
                item(key = "inst-" + p.id) { InstalledCard(p) { removing = p } }
            }
            item {
                OutlinedButton({ importer.launch(arrayOf("application/zip", "application/octet-stream", "*/*")) }, Modifier.fillMaxWidth(), enabled = vm.downloading == null) {
                    Icon(Icons.Default.FileOpen, null); Text("Nhập gói .t17model từ máy", Modifier.padding(start = 8.dp))
                }
                if (vm.downloading?.first == "import") LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 4.dp))
            }
            item { Header("Xuất tệp") }
            item {
                val q by s.jpegQuality.state.collectAsState()
                Text("Chất lượng ảnh JPEG: $q", style = MaterialTheme.typography.labelLarge)
                Slider(q.toFloat(), { s.jpegQuality.set(it.toInt()) }, valueRange = 60f..98f)
            }
            item { Text("Khổ giấy PDF", style = MaterialTheme.typography.labelLarge); Choice(s.pdfPageSize, listOf("A4" to "A4", "LETTER" to "Letter", "IMAGE" to "Theo kích thước ảnh")) }
            item { Text("Độ phân giải ảnh trong PDF", style = MaterialTheme.typography.labelLarge); Choice(s.pdfDpi, listOf(150 to "150 dpi (nhẹ)", 200 to "200 dpi", 300 to "300 dpi (nét, nặng)")) }
            item { Header("Dữ liệu trên máy") }
            item { DataSection() }
            item { Header("Thông tin") }
            item {
                val ctx = androidx.compose.ui.platform.LocalContext.current
                OutlinedButton({ vn.t17.smartscan.data.CrashLog.share(ctx) }, Modifier.fillMaxWidth().testTag("shareLog")) {
                    Text("Gửi nhật ký lỗi (để báo lỗi, không có ảnh hay chữ của bạn)")
                }
            }
            item {
                Text("T17 Smart Scan & OCR ${BuildConfig.VERSION_NAME}", style = MaterialTheme.typography.bodyLarge)
                Text("Không cần đăng nhập, không quảng cáo, không gửi ảnh đi đâu: mọi xử lý chạy trên máy. Mạng chỉ dùng khi bạn bấm tải gói mô hình.",
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                TextButton({ showLicenses = true }) { Text("Giấy phép mã nguồn mở") }
            }
        }
    }
    removing?.let { p -> ConfirmDialog("Xóa gói ${p.name}?", "Có thể tải hoặc nhập lại sau.", "Xóa", onConfirm = { vm.remove(p) }, onDismiss = { removing = null }) }
    vm.pendingPersonal?.let { p ->
        AlertDialog(onDismissRequest = { vm.pendingPersonal = null }, icon = { Icon(Icons.Default.Warning, null) },
            title = { Text("Mô hình chỉ dùng cá nhân") },
            text = { Text("Gói \"${p.name}\" có giấy phép chưa rõ hoặc hạn chế (${p.license.ifBlank { "không ghi" }}). Chỉ dùng trong phạm vi cá nhân / nội bộ, không chia sẻ hay phát hành lại tệp mô hình này.") },
            confirmButton = { TextButton({ vm.pendingPersonal = null }) { Text("Đã hiểu") } })
    }
    if (showLicenses) AlertDialog(onDismissRequest = { showLicenses = false }, title = { Text("Giấy phép") },
        text = { Text(LICENSES, style = MaterialTheme.typography.bodySmall) }, confirmButton = { TextButton({ showLicenses = false }) { Text("Đóng") } })
}

private const val LICENSES = """• Tesseract OCR + tessdata_fast (vie, eng): Apache-2.0
• Tesseract4Android (adaptech-cz): Apache-2.0
• VietOCR (pbcquoc/vietocr), mô hình vgg_transformer: Apache-2.0
• ONNX Runtime: MIT
• ncnn (Tencent): BSD-3-Clause
• DocQuadNet-256, mô hình lấy góc trang của MakeACopy (Christian Kierdorf): Apache-2.0. Trọng số được chuyển sang fp16 cho app này.
• PdfBox-Android (TomRoush), Apache PDFBox: Apache-2.0
• AndroidX, Jetpack Compose, CameraX, Material 3: Apache-2.0
• Reorderable (Calvin-LL): Apache-2.0
• Kotlin, kotlinx.coroutines: Apache-2.0
• Thuật toán Smart Scan: chuyển từ T17 Sketch Studio"""

@Composable
private fun CatalogCard(vm: SettingsViewModel, p: CatalogPack) {
    val inst = vm.installed.firstOrNull { it.id == p.id }
    var removing by remember { mutableStateOf(false) }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(p.name, style = MaterialTheme.typography.titleSmall)
            Text(p.description, style = MaterialTheme.typography.bodySmall)
            Text("Giấy phép: ${p.license} · ${"%.1f".format(p.size / 1048576.0)} MB", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            val d = vm.downloading
            when {
                d?.first == p.id -> {
                    LinearProgressIndicator(progress = { d.second }, modifier = Modifier.fillMaxWidth())
                    TextButton(vm::cancel) { Text("Hủy tải (${(d.second * 100).toInt()}%)") }
                }
                inst != null -> Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Đã cài ${inst.version}", Modifier.weight(1f), color = MaterialTheme.colorScheme.primary)
                    IconButton({ removing = true }) { Icon(Icons.Default.Delete, "Xóa gói") }
                }
                else -> FilledTonalButton({ vm.download(p) }, enabled = d == null, modifier = Modifier.testTag("download_" + p.id)) {
                    Icon(Icons.Default.Download, null); Text("Tải về", Modifier.padding(start = 8.dp))
                }
            }
        }
    }
    if (removing && inst != null) ConfirmDialog("Xóa ${p.name}?", "Có thể tải lại sau.", "Xóa", onConfirm = { vm.remove(inst) }, onDismiss = { removing = false })
}

@Composable
private fun InstalledCard(p: InstalledPack, onRemove: () -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(p.name, style = MaterialTheme.typography.titleSmall)
                Text("Phiên bản ${p.version} · ${"%.1f".format(p.size / 1048576.0)} MB", style = MaterialTheme.typography.labelSmall)
                if (p.personal) Text("Chỉ dùng cá nhân / nội bộ, không phát hành lại", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.error)
            }
            IconButton(onRemove) { Icon(Icons.Default.Delete, "Xóa gói") }
        }
    }
}

@Composable
private fun Header(t: String) {
    Column(Modifier.padding(top = 14.dp)) {
        HorizontalDivider()
        Text(t, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 10.dp))
    }
}

@Composable
private fun Toggle(label: String, pref: Settings.Pref<Boolean>) {
    val v by pref.state.collectAsState()
    Row(Modifier.fillMaxWidth().clickable { pref.set(!v) }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f))
        Switch(v, { pref.set(it) })
    }
}

@Composable
private fun <T> Choice(pref: Settings.Pref<T>, options: List<Pair<T, String>>) {
    val v by pref.state.collectAsState()
    Column {
        options.forEach { (k, t) ->
            Row(Modifier.fillMaxWidth().selectable(v == k, role = Role.RadioButton) { pref.set(k) }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                RadioButton(v == k, null)
                Text(t, Modifier.padding(start = 10.dp))
            }
        }
    }
}

/** Space used by the app, and clean-ups: old documents, temporary files, everything. */
@Composable
private fun DataSection() {
    val store = App.instance.store
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val docs by store.docs.collectAsState()
    var usage by remember { mutableStateOf<Pair<Long, Long>?>(null) }
    var ask by remember { mutableStateOf<String?>(null) }
    var days by remember { mutableStateOf(30) }
    LaunchedEffect(docs) { usage = store.usage() }
    fun mb(b: Long) = if (b < 1_000_000) "%.1f MB".format(b / 1e6) else "%.0f MB".format(b / 1e6)
    val old = remember(docs, days) { store.olderThan(days) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(usage?.let { (d, c) -> "${docs.size} tài liệu · ${mb(d)} · bộ nhớ tạm ${mb(c)}" } ?: "Đang tính dung lượng…",
            style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag("dataUsage"))
        Text("Xóa tài liệu không mở hay sửa trong", style = MaterialTheme.typography.labelLarge)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(7, 30, 90, 365).forEach { d -> androidx.compose.material3.FilterChip(days == d, { days = d }, { Text(if (d == 365) "1 năm" else "$d ngày") }) }
        }
        OutlinedButton({ ask = "old" }, Modifier.fillMaxWidth().testTag("deleteOld"), enabled = old.isNotEmpty()) {
            Icon(Icons.Default.Delete, null); Text(if (old.isEmpty()) "Không có tài liệu cũ hơn $days ngày" else "Xóa ${old.size} tài liệu cũ hơn $days ngày", Modifier.padding(start = 8.dp))
        }
        OutlinedButton({ ask = "cache" }, Modifier.fillMaxWidth().testTag("clearCache")) {
            Text("Xóa bộ nhớ tạm (file xuất, ảnh xem trước)")
        }
        androidx.compose.material3.Button({ ask = "all" }, Modifier.fillMaxWidth().testTag("deleteAll"), enabled = docs.isNotEmpty(),
            colors = androidx.compose.material3.ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error, contentColor = MaterialTheme.colorScheme.onError)) {
            Icon(Icons.Default.Delete, null); Text("Xóa tất cả tài liệu", Modifier.padding(start = 8.dp))
        }
        Text("Gói mô hình OCR và cài đặt được giữ lại. Muốn xóa gói, dùng nút xóa ở từng gói phía trên.",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    when (ask) {
        "old" -> ConfirmDialog("Xóa ${old.size} tài liệu cũ?", "Các tài liệu không mở hay sửa trong $days ngày qua sẽ bị xóa khỏi điện thoại (ảnh gốc, trang đã làm sạch, chữ đã đọc). Không thể hoàn tác.", "Xóa",
            onConfirm = { ask = null; scope.launch { store.delete(old.map { it.id }); usage = store.usage() } }, onDismiss = { ask = null })
        "cache" -> ConfirmDialog("Xóa bộ nhớ tạm?", "Tài liệu không bị ảnh hưởng.", "Xóa",
            onConfirm = { ask = null; scope.launch { store.clearCache(); usage = store.usage() } }, onDismiss = { ask = null })
        "all" -> ConfirmDialog("Xóa tất cả ${docs.size} tài liệu?", "Toàn bộ ảnh, trang đã làm sạch và chữ đã đọc trong app sẽ bị xóa khỏi điện thoại. Không thể hoàn tác.", "Xóa tất cả",
            onConfirm = { ask = null; scope.launch { store.delete(docs.map { it.id }); store.clearCache(); usage = store.usage() } }, onDismiss = { ask = null })
    }
}
