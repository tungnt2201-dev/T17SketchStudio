package vn.t17.smartscan.ui.screens

import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Redo
import androidx.compose.material.icons.automirrored.filled.RotateLeft
import androidx.compose.material.icons.automirrored.filled.RotateRight
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.AddAPhoto
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.DragIndicator
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.FileOpen
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.ViewAgenda
import androidx.compose.material.icons.filled.IosShare
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Checklist
import androidx.compose.material.icons.filled.Style
import androidx.compose.material.icons.filled.TextFields
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.BottomAppBar
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import sh.calvin.reorderable.ReorderableItem
import sh.calvin.reorderable.rememberReorderableLazyGridState
import vn.t17.scan.core.ScanCore
import vn.t17.smartscan.App
import vn.t17.smartscan.data.ScanPage
import vn.t17.smartscan.ui.BusyDialog
import vn.t17.smartscan.ui.ConfirmDialog
import vn.t17.smartscan.ui.EmptyState
import vn.t17.smartscan.ui.FileImage
import vn.t17.smartscan.ui.ProgressBanner
import vn.t17.smartscan.ui.TextInputDialog

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun DocumentScreen(docId: String, back: () -> Unit, openPage: (String) -> Unit, openOcr: (String) -> Unit, openCamera: () -> Unit, openReview: (List<String>, Boolean, Int) -> Unit = { _, _, _ -> }) {
    val vm: DocumentViewModel = viewModel(key = "doc-$docId") { DocumentViewModel(docId) }
    val doc by vm.doc.collectAsStateWithLifecycle()
    val work by App.instance.store.work.collectAsStateWithLifecycle()
    val ctx = LocalContext.current
    val snack = remember { SnackbarHostState() }
    var selecting by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf(setOf<String>()) }
    var confirmDelete by remember { mutableStateOf(false) }
    var renaming by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var exporting by remember { mutableStateOf(false) }
    var modePick by remember { mutableStateOf(false) }
    // new photos: Smart Cut corner frame (then the filter) for each of them first
    val review by vn.t17.smartscan.data.Review.pending.collectAsStateWithLifecycle()
    LaunchedEffect(review) { vn.t17.smartscan.data.Review.take(docId)?.let { PageEditViewModel.carry = null; openReview(it, true, 0) } }
    val view by App.instance.settings.docView.state.collectAsStateWithLifecycle()
    var addMenu by remember { mutableStateOf(false) }
    var visible by remember { mutableStateOf(0) }
    LaunchedEffect(vm.message) { vm.message?.let { snack.showSnackbar(it); vm.message = null } }
    BackHandler(selecting) { selecting = false; selected = emptySet() }

    val d = doc
    if (d == null) { LaunchedEffect(Unit) { back() }; return }
    // local order while dragging; committed (one undo step) when the drag ends
    var order by remember(d.pages) { mutableStateOf(d.pages) }
    val gridState = rememberLazyGridState()
    val reorder = rememberReorderableLazyGridState(gridState) { from, to ->
        order = order.toMutableList().apply { add(to.index, removeAt(from.index)) }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { if (it.isNotEmpty()) vm.import(it) }
    val target = if (selecting && selected.isNotEmpty()) selected else d.pages.map { it.id }.toSet()

    Scaffold(
        contentWindowInsets = vn.t17.smartscan.ui.Safe.all,
        topBar = {
            if (selecting) TopAppBar(
                windowInsets = vn.t17.smartscan.ui.Safe.top,
                title = { Text(if (selected.isEmpty()) "Chọn trang" else "Đã chọn ${selected.size}") },
                navigationIcon = { IconButton({ selecting = false; selected = emptySet() }) { Icon(Icons.Default.Close, "Thoát chọn") } },
                actions = {
                    TextButton({ selected = if (selected.size == d.pages.size) emptySet() else d.pages.map { it.id }.toSet() }) { Text(if (selected.size == d.pages.size) "Bỏ chọn" else "Chọn hết") }
                },
            ) else TopAppBar(
                windowInsets = vn.t17.smartscan.ui.Safe.top,
                title = { Text(d.name, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.clickable { renaming = true }) },
                navigationIcon = { IconButton(back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Quay lại") } },
                actions = {
                    IconButton(vm::undo, enabled = vm.canUndo, modifier = Modifier.testTag("undo")) { Icon(Icons.AutoMirrored.Filled.Undo, "Hoàn tác") }
                    IconButton(vm::redo, enabled = vm.canRedo, modifier = Modifier.testTag("redo")) { Icon(Icons.AutoMirrored.Filled.Redo, "Làm lại") }
                    IconButton({ App.instance.settings.docView.set(if (view == "grid") "scroll" else "grid") }, modifier = Modifier.testTag("viewToggle")) {
                        Icon(if (view == "grid") Icons.Default.ViewAgenda else Icons.Default.GridView, if (view == "grid") "Xem kiểu cuộn" else "Xem kiểu lưới (sắp xếp trang)")
                    }
                    Box {
                        IconButton({ menu = true }) { Icon(Icons.Default.MoreVert, "Thêm") }
                        DropdownMenu(menu, { menu = false }) {
                            DropdownMenuItem({ Text("Đổi tên") }, { menu = false; renaming = true }, leadingIcon = { Icon(Icons.Default.Edit, null) })
                            DropdownMenuItem({ Text("Chọn trang") }, { menu = false; selecting = true }, leadingIcon = { Icon(Icons.Default.Checklist, null) })
                            DropdownMenuItem({ Text("Nhập ảnh / PDF") }, { menu = false; picker.launch(IMPORT_TYPES) }, leadingIcon = { Icon(Icons.Default.FileOpen, null) })
                            DropdownMenuItem({ Text("OCR lại tất cả trang") }, { menu = false; vm.ocrAll(null, again = true) }, leadingIcon = { Icon(Icons.Default.TextFields, null) })
                        }
                    }
                },
            )
        },
        bottomBar = {
            BottomAppBar(
                windowInsets = vn.t17.smartscan.ui.Safe.bottom,
                actions = {
                    if (selecting) {
                        val none = selected.isEmpty()
                        IconButton({ vm.rotate(selected, -90) }, enabled = !none) { Icon(Icons.AutoMirrored.Filled.RotateLeft, "Xoay trái") }
                        IconButton({ vm.rotate(selected, 90) }, enabled = !none) { Icon(Icons.AutoMirrored.Filled.RotateRight, "Xoay phải") }
                        IconButton({ modePick = true }, enabled = !none) { Icon(Icons.Default.Style, "Chế độ làm sạch") }
                        IconButton({ vm.duplicate(selected) }, enabled = !none) { Icon(Icons.Default.ContentCopy, "Nhân bản") }
                        IconButton({ confirmDelete = true }, enabled = !none, modifier = Modifier.testTag("deletePages")) { Icon(Icons.Default.Delete, "Xóa trang") }
                    } else {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                            Box {
                                DocAction(Icons.Default.AddAPhoto, "Thêm", "addPages") { addMenu = true }
                                DropdownMenu(addMenu, { addMenu = false }) {
                                    DropdownMenuItem({ Text("Chụp thêm trang") }, { addMenu = false; openCamera() }, leadingIcon = { Icon(Icons.Default.AddAPhoto, null) }, modifier = Modifier.testTag("addCamera"))
                                    DropdownMenuItem({ Text("Nhập ảnh / PDF") }, { addMenu = false; picker.launch(IMPORT_TYPES) }, leadingIcon = { Icon(Icons.Default.FileOpen, null) })
                                }
                            }
                            DocAction(Icons.Default.Edit, "Sửa", "editPages") { if (d.pages.isNotEmpty()) openReview(d.pages.map { it.id }, false, visible.coerceIn(0, d.pages.size - 1)) }
                            DocAction(Icons.Default.TextFields, "Đọc chữ", "ocrAll") { vm.ocrAll(null) }
                            DocAction(Icons.Default.Checklist, "Chọn", "selectPages") { selecting = true }
                            DocAction(Icons.Default.IosShare, "Xuất", "export") { exporting = true }
                        }
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snack) },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            work?.let { ProgressBanner(it.label, it.done, it.total, Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp)) }
            if (d.pages.isEmpty()) EmptyState(Icons.Default.AddAPhoto, "Tài liệu trống", "Chụp hoặc nhập trang để bắt đầu.")
            else if (view == "grid" || selecting) Text(
                if (selecting) "Chạm để chọn trang" else "Chạm trang để chỉnh · giữ và kéo để đổi thứ tự",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
            )
            if (view != "grid" && !selecting) ScrollPages(docId, d.pages, onVisible = { visible = it }, onAdd = openCamera,
                onOpen = { i -> openReview(d.pages.map { it.id }, false, i) })
            else LazyVerticalGrid(
                columns = GridCells.Adaptive(140.dp), state = gridState,
                contentPadding = PaddingValues(12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.fillMaxSize().testTag("pages"),
            ) {
                items(order, key = { it.id }) { p ->
                    val index = order.indexOf(p)
                    ReorderableItem(reorder, key = p.id) { dragging ->
                        PageTile(
                            docId, p, index + 1, dragging, selecting, p.id in selected,
                            onClick = { if (selecting) selected = if (p.id in selected) selected - p.id else selected + p.id else openPage(p.id) },
                            onOcr = { openOcr(p.id) },
                            handle = Modifier.longPressDraggableHandle(onDragStopped = { vm.reorder(order.map { it.id }) }),
                        )
                    }
                }
            }
        }
    }
    vm.busy?.let { BusyDialog(it.label, it.done, it.total, onCancel = vm::cancel) }
    if (confirmDelete) ConfirmDialog("Xóa ${selected.size} trang?", "Có thể hoàn tác ngay sau khi xóa (nút Hoàn tác).", "Xóa",
        onConfirm = { vm.delete(selected); selected = emptySet() }, onDismiss = { confirmDelete = false })
    if (renaming) TextInputDialog("Đổi tên tài liệu", d.name, "Tên", onConfirm = vm::rename, onDismiss = { renaming = false })
    if (modePick) AlertDialog(
        onDismissRequest = { modePick = false },
        title = { Text("Chế độ làm sạch cho ${selected.size} trang") },
        text = {
            Column {
                ScanCore.MODES.forEach { m ->
                    Text(m.vi, Modifier.fillMaxWidth().clickable { vm.setMode(selected, m.id); modePick = false }.padding(vertical = 12.dp))
                }
            }
        },
        confirmButton = { TextButton({ modePick = false }) { Text("Đóng") } },
    )
    if (exporting) ExportSheet(
        vm = vm, docName = d.name, selectedCount = if (selecting) selected.size else 0,
        ids = if (selecting && selected.isNotEmpty()) target else null,
        onDismiss = { exporting = false },
        startShare = { ctx.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) },
    )
}

@Composable
private fun PageTile(docId: String, p: ScanPage, number: Int, dragging: Boolean, selecting: Boolean, selected: Boolean, onClick: () -> Unit, onOcr: () -> Unit, handle: Modifier) {
    val store = App.instance.store
    val elevation = if (dragging) 12.dp else 0.dp
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = if (selected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainerLow,
        modifier = Modifier.graphicsLayer { scaleX = if (dragging) 1.04f else 1f; scaleY = scaleX }.shadow(elevation, RoundedCornerShape(14.dp))
            .then(handle).clip(RoundedCornerShape(14.dp)).clickable(onClick = onClick).testTag("page")
            .semantics { contentDescription = "Trang $number" },
    ) {
        Column {
            Box(Modifier.fillMaxWidth().aspectRatio(.75f).padding(8.dp)) {
                val f = store.file(docId, if (p.ready) p.thumb else null) ?: store.file(docId, p.source)
                FileImage(f, 360, Modifier.fillMaxSize().clip(RoundedCornerShape(8.dp)).border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(8.dp)), ContentScale.Fit)
                if (!p.ready && p.error == null) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .25f)), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(28.dp)) }
                if (p.error != null) Icon(Icons.Default.ErrorOutline, p.error, Modifier.align(Alignment.Center).size(36.dp), tint = MaterialTheme.colorScheme.error)
                if (selecting) Icon(Icons.Default.CheckCircle, null, Modifier.align(Alignment.TopEnd).padding(4.dp).size(26.dp),
                    tint = if (selected) MaterialTheme.colorScheme.primary else Color.Gray.copy(alpha = .7f))
            }
            Row(Modifier.fillMaxWidth().padding(start = 10.dp, end = 4.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.DragIndicator, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("$number", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(start = 4.dp).weight(1f))
                Text(ScanCore.MODE[p.job.mode]?.label ?: "", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                IconButton(onOcr, Modifier.size(36.dp)) {
                    Icon(Icons.Default.TextFields, if (p.ocr != null) "Xem chữ OCR" else "OCR trang này", Modifier.size(18.dp),
                        tint = if (p.ocr != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

@Composable
private fun DocAction(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, tag: String, onClick: () -> Unit) {
    Column(Modifier.clip(RoundedCornerShape(12.dp)).clickable(onClick = onClick).padding(horizontal = 8.dp, vertical = 4.dp).testTag(tag),
        horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(icon, null)
        Text(label, style = MaterialTheme.typography.labelSmall, maxLines = 1, modifier = Modifier.padding(top = 2.dp))
    }
}

/**
 * The pages one under another, as they will print: pinch with two fingers to zoom (1-5x, then move with two
 * fingers), double tap to zoom in or out, tap a page to edit it, "+ Thêm trang" at the end.
 */
@Composable
private fun ScrollPages(docId: String, pages: List<ScanPage>, onVisible: (Int) -> Unit, onAdd: () -> Unit, onOpen: (Int) -> Unit) {
    val store = App.instance.store
    val list = androidx.compose.foundation.lazy.rememberLazyListState()
    var scale by remember { mutableStateOf(1f) }
    var ox by remember { mutableStateOf(0f) }
    var oy by remember { mutableStateOf(0f) }
    LaunchedEffect(list) { androidx.compose.runtime.snapshotFlow { list.firstVisibleItemIndex }.collect { onVisible(it.coerceAtMost(pages.size - 1)) } }
    androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxSize().clip(RoundedCornerShape(0.dp))) {
        val w = constraints.maxWidth.toFloat(); val h = constraints.maxHeight.toFloat()
        fun clamp() { ox = ox.coerceIn(-w * (scale - 1) / 2, w * (scale - 1) / 2); oy = oy.coerceIn(-h * (scale - 1) / 2, h * (scale - 1) / 2) }
        androidx.compose.foundation.lazy.LazyColumn(
            state = list,
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxSize().testTag("scrollPages")
                .pointerInput(Unit) {
                    // two fingers: zoom + move; one finger stays with the list (scroll)
                    awaitEachGesture {
                        awaitFirstDown(requireUnconsumed = false)
                        do {
                            val ev = awaitPointerEvent(androidx.compose.ui.input.pointer.PointerEventPass.Initial)
                            if (ev.changes.count { it.pressed } >= 2) {
                                val z = ev.calculateZoom(); val p = ev.calculatePan()
                                scale = (scale * z).coerceIn(1f, 5f); ox += p.x; oy += p.y; clamp()
                                ev.changes.forEach { it.consume() }
                            }
                        } while (ev.changes.any { it.pressed })
                    }
                }
                .pointerInput(Unit) {
                    detectTapGestures(onDoubleTap = { o ->
                        if (scale > 1.05f) { scale = 1f; ox = 0f; oy = 0f } else { scale = 2.5f; ox = (w / 2 - o.x) * (scale - 1); oy = (h / 2 - o.y) * (scale - 1); clamp() }
                    })
                }
                .graphicsLayer { scaleX = scale; scaleY = scale; translationX = ox; translationY = oy },
        ) {
            items(pages.size, key = { pages[it].id }) { i ->
                val p = pages[i]
                val f = store.file(docId, if (p.ready) p.out else null) ?: store.file(docId, p.source)
                val aspect = remember(f?.name) { f?.let { runCatching { vn.t17.scan.enhance.Bitmaps.size(it) }.getOrNull() }?.let { (a, b) -> if (a > 0 && b > 0) a.toFloat() / b else null } ?: .72f }
                Box(Modifier.fillMaxWidth().aspectRatio(aspect).clip(RoundedCornerShape(6.dp)).border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(6.dp))
                    .testTag("scrollPage").semantics { contentDescription = "Trang ${i + 1}" }) {
                    FileImage(f, 1600, Modifier.fillMaxSize(), ContentScale.Fit)
                    if (!p.ready && p.error == null) CircularProgressIndicator(Modifier.align(Alignment.TopEnd).padding(8.dp).size(22.dp), strokeWidth = 2.dp)
                    Text("${i + 1}/${pages.size}", style = MaterialTheme.typography.labelMedium, color = Color.White,
                        modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp).clip(RoundedCornerShape(50)).background(Color.Black.copy(alpha = .55f)).padding(horizontal = 8.dp, vertical = 2.dp))
                }
            }
            item(key = "add") {
                Box(Modifier.fillMaxWidth().padding(bottom = 8.dp).clip(RoundedCornerShape(12.dp))
                    .border(1.5.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(12.dp)).clickable(onClick = onAdd).padding(vertical = 28.dp).testTag("addPageTile"),
                    contentAlignment = Alignment.Center) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.AddAPhoto, null, tint = MaterialTheme.colorScheme.primary)
                        Text("Thêm trang", Modifier.padding(start = 8.dp), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleSmall)
                    }
                }
            }
        }
    }
}
