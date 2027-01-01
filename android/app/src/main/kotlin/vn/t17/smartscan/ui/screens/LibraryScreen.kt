package vn.t17.smartscan.ui.screens

import android.text.format.DateUtils
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CallMerge
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.SelectAll
import androidx.compose.material.icons.filled.DocumentScanner
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.FileOpen
import androidx.compose.material.icons.filled.Badge
import vn.t17.smartscan.data.files
import androidx.compose.material.icons.filled.PictureAsPdf
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.TextSnippet
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import vn.t17.scan.export.Exporter
import vn.t17.smartscan.App
import vn.t17.smartscan.data.ScanDocument
import vn.t17.smartscan.ui.ConfirmDialog
import vn.t17.smartscan.ui.EmptyState
import vn.t17.smartscan.ui.FileImage
import vn.t17.smartscan.ui.ProgressBanner
import vn.t17.smartscan.ui.TextInputDialog

val IMPORT_TYPES = arrayOf("image/jpeg", "image/png", "image/webp", "application/pdf")

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun LibraryScreen(openDoc: (String) -> Unit, openCamera: () -> Unit, openPdfTools: () -> Unit, openSettings: () -> Unit, openCardCamera: () -> Unit = {}) {
    val app = App.instance
    val store = app.store
    val docs by store.docs.collectAsStateWithLifecycle()
    val work by store.work.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val snack = remember { SnackbarHostState() }
    var query by rememberSaveable { mutableStateOf("") }
    var searching by rememberSaveable { mutableStateOf(false) }
    var selected by remember { mutableStateOf(setOf<String>()) }
    var confirmDelete by remember { mutableStateOf(false) }
    var renaming by remember { mutableStateOf<ScanDocument?>(null) }
    var importing by remember { mutableStateOf<Pair<Int, Int>?>(null) }
    val selecting = selected.isNotEmpty()
    var crashed by remember { mutableStateOf(vn.t17.smartscan.data.CrashLog.crashedLastTime()) }
    val ctx = androidx.compose.ui.platform.LocalContext.current
    if (crashed) androidx.compose.material3.AlertDialog(
        onDismissRequest = { vn.t17.smartscan.data.CrashLog.clearCrashFlag(); crashed = false },
        title = { Text("Lần trước app bị dừng do lỗi") },
        text = { Text("Bạn có thể gửi nhật ký lỗi (chỉ có tên máy, phiên bản Android và dòng báo lỗi, không có ảnh hay chữ) để sửa nhanh hơn.") },
        confirmButton = { androidx.compose.material3.TextButton({ crashed = false; vn.t17.smartscan.data.CrashLog.share(ctx) }) { Text("Gửi nhật ký") } },
        dismissButton = { androidx.compose.material3.TextButton({ vn.t17.smartscan.data.CrashLog.clearCrashFlag(); crashed = false }) { Text("Bỏ qua") } },
    )
    BackHandler(selecting || searching) { if (selecting) selected = emptySet() else { searching = false; query = "" } }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        scope.launch {
            val d = store.create(Exporter.defaultName("Tài liệu"))
            importing = 0 to uris.size
            try {
                store.import(d.id, uris) { a, b -> importing = a to b }
                vn.t17.smartscan.data.Review.queueNew(d.id, emptySet(), fromPhone = true)
                openDoc(d.id)
            } catch (e: Exception) {
                snack.showSnackbar(e.message ?: "Không nhập được tệp")
            } finally { importing = null }
        }
    }

    val shown = docs.filter { query.isBlank() || it.name.contains(query.trim(), true) || it.ocrText.contains(query.trim(), true) }
    val scroll = TopAppBarDefaults.pinnedScrollBehavior()
    Scaffold(
        contentWindowInsets = vn.t17.smartscan.ui.Safe.all,
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        topBar = {
            when {
                selecting -> TopAppBar(
                windowInsets = vn.t17.smartscan.ui.Safe.top,
                    title = { Text("Đã chọn ${selected.size}") },
                    navigationIcon = { IconButton({ selected = emptySet() }) { Icon(Icons.Default.Close, "Bỏ chọn") } },
                    actions = {
                        if (selected.size == 1) IconButton({ renaming = docs.firstOrNull { it.id in selected } }) { Icon(Icons.Default.Edit, "Đổi tên") }
                        if (selected.size >= 2) IconButton({
                            scope.launch {
                                val list = docs.filter { it.id in selected }.sortedBy { it.created }
                                val first = list.first()
                                // merge: pages of the others are moved into the first document
                                for (o in list.drop(1)) {
                                    for (p in o.pages) for (name in p.files()) {
                                        val src = java.io.File(store.dir(o), name)
                                        if (src.isFile) src.copyTo(java.io.File(store.dir(first), name), true)
                                    }
                                }
                                store.update(first.id) { d -> d.copy(pages = d.pages + list.drop(1).flatMap { it.pages }) }
                                store.delete(list.drop(1).map { it.id })
                                selected = emptySet()
                                snack.showSnackbar("Đã gộp ${list.size} tài liệu vào \"${first.name}\"")
                            }
                        }) { Icon(Icons.Default.CallMerge, "Gộp tài liệu") }
                        IconButton({ selected = if (selected.size == docs.size) emptySet() else docs.map { it.id }.toSet() }, Modifier.testTag("selectAll")) {
                            Icon(Icons.Default.SelectAll, if (selected.size == docs.size) "Bỏ chọn tất cả" else "Chọn tất cả")
                        }
                        IconButton({ confirmDelete = true }, Modifier.testTag("deleteSelected")) { Icon(Icons.Default.Delete, "Xóa") }
                    },
                    scrollBehavior = scroll,
                )
                searching -> TopAppBar(
                windowInsets = vn.t17.smartscan.ui.Safe.top,
                    title = {
                        TextField(query, { query = it }, placeholder = { Text("Tìm theo tên hoặc chữ đã OCR") }, singleLine = true,
                            colors = TextFieldDefaults.colors(focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent),
                            modifier = Modifier.fillMaxWidth().testTag("search"))
                    },
                    navigationIcon = { IconButton({ searching = false; query = "" }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Đóng tìm kiếm") } },
                    scrollBehavior = scroll,
                )
                else -> TopAppBar(
                windowInsets = vn.t17.smartscan.ui.Safe.top,
                    title = { Text("T17 Smart Scan") },
                    actions = {
                        IconButton({ searching = true }) { Icon(Icons.Default.Search, "Tìm kiếm") }
                        IconButton(openPdfTools, Modifier.testTag("pdfTools")) { Icon(Icons.Default.PictureAsPdf, "Công cụ PDF") }
                        IconButton(openSettings, Modifier.testTag("settings")) { Icon(Icons.Default.Settings, "Cài đặt") }
                    },
                    scrollBehavior = scroll,
                )
            }
        },
        floatingActionButton = {
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                SmallFloatingActionButton(onClick = openCardCamera, modifier = Modifier.testTag("scanCard")) { Icon(Icons.Default.Badge, "Quét thẻ 2 mặt (CCCD, bằng lái) vào 1 trang") }
                SmallFloatingActionButton(onClick = { picker.launch(IMPORT_TYPES) }, modifier = Modifier.testTag("import")) { Icon(Icons.Default.FileOpen, "Nhập ảnh hoặc PDF") }
                ExtendedFloatingActionButton(
                    onClick = openCamera, icon = { Icon(Icons.Default.DocumentScanner, null) }, text = { Text("Quét") },
                    modifier = Modifier.testTag("scan"),
                )
            }
        },
        snackbarHost = { SnackbarHost(snack) },
    ) { pad ->
        Box(Modifier.fillMaxSize().padding(pad)) {
            if (docs.isEmpty() && importing == null) {
                EmptyState(Icons.Default.DocumentScanner, "Chưa có tài liệu", "Bấm \"Quét\" để chụp giấy tờ bằng camera, hoặc nhập ảnh / PDF có sẵn trong máy. Mọi xử lý chạy ngay trên điện thoại, không cần mạng.")
            } else {
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(150.dp),
                    contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 160.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.fillMaxSize().testTag("library"),
                ) {
                    val banner = importing?.let { Triple("Đang nhập tệp", it.first, it.second) } ?: work?.let { Triple(it.label, it.done, it.total) }
                    if (banner != null) item(span = { GridItemSpan(maxLineSpan) }) { ProgressBanner(banner.first, banner.second, banner.third) }
                    if (shown.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) { Text("Không có tài liệu nào khớp \"$query\"", Modifier.padding(16.dp)) }
                    items(shown, key = { it.id }) { d ->
                        DocCard(d, selected = d.id in selected, selecting = selecting,
                            onClick = { if (selecting) selected = if (d.id in selected) selected - d.id else selected + d.id else openDoc(d.id) },
                            onLongClick = { selected = selected + d.id })
                    }
                }
            }
        }
    }
    if (confirmDelete) ConfirmDialog(
        "Xóa ${selected.size} tài liệu?", "Ảnh gốc, bản đã làm sạch và kết quả OCR của tài liệu sẽ bị xóa khỏi điện thoại. Không thể hoàn tác.", "Xóa",
        onConfirm = { val ids = selected; selected = emptySet(); scope.launch { store.delete(ids) } }, onDismiss = { confirmDelete = false },
    )
    renaming?.let { d -> TextInputDialog("Đổi tên tài liệu", d.name, "Tên", onConfirm = { n -> scope.launch { store.rename(d.id, n) }; selected = emptySet() }, onDismiss = { renaming = null }) }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun DocCard(d: ScanDocument, selected: Boolean, selecting: Boolean, onClick: () -> Unit, onLongClick: () -> Unit) {
    val store = App.instance.store
    Card(
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).combinedClickable(onClick = onClick, onLongClick = onLongClick).testTag("doc"),
        colors = CardDefaults.cardColors(containerColor = if (selected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainerLow),
    ) {
        Box {
            val cover = d.cover
            FileImage(cover?.let { store.file(d.id, it.thumb ?: it.source) }, 360, Modifier.fillMaxWidth().aspectRatio(.77f).padding(8.dp).clip(RoundedCornerShape(10.dp)), ContentScale.Crop, d.name)
            if (selecting) Icon(Icons.Default.CheckCircle, null, Modifier.align(Alignment.TopEnd).padding(14.dp).size(26.dp),
                tint = if (selected) MaterialTheme.colorScheme.primary else Color.White.copy(alpha = .8f))
        }
        Column(Modifier.padding(start = 12.dp, end = 12.dp, bottom = 12.dp)) {
            Text(d.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("${d.pages.size} trang · " + DateUtils.getRelativeTimeSpanString(d.updated, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS),
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, modifier = Modifier.weight(1f))
                if (d.hasOcr) Icon(Icons.Default.TextSnippet, "Đã OCR", Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
            }
        }
    }
}
