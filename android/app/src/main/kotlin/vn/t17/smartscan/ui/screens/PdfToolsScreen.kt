package vn.t17.smartscan.ui.screens

import android.content.Intent
import android.graphics.Bitmap
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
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
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Redo
import androidx.compose.material.icons.automirrored.filled.RotateLeft
import androidx.compose.material.icons.automirrored.filled.RotateRight
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.AddPhotoAlternate
import androidx.compose.material.icons.filled.CallSplit
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Checklist
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.DocumentScanner
import androidx.compose.material.icons.filled.FileOpen
import androidx.compose.material.icons.filled.IosShare
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PictureAsPdf
import androidx.compose.material.icons.filled.Save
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
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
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
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import sh.calvin.reorderable.ReorderableItem
import sh.calvin.reorderable.rememberReorderableLazyGridState
import vn.t17.scan.export.Exporter
import vn.t17.scan.pdf.PageRef
import vn.t17.smartscan.ui.BusyDialog
import vn.t17.smartscan.ui.ConfirmDialog
import vn.t17.smartscan.ui.EmptyState

/** PDF page manager: open / merge PDFs, thumbnails, drag to reorder, rotate, delete, insert, split, save. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PdfToolsScreen(back: () -> Unit, openDoc: (String) -> Unit) {
    val vm: PdfToolsViewModel = viewModel()
    val ctx = LocalContext.current
    val snack = remember { SnackbarHostState() }
    var selecting by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf(setOf<Long>()) }
    var confirmDelete by remember { mutableStateOf(false) }
    var confirmLeave by remember { mutableStateOf(false) }
    var splitting by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var saveName by remember { mutableStateOf("") }
    var insertAt by remember { mutableStateOf<Int?>(null) }
    LaunchedEffect(vm.message) { vm.message?.let { snack.showSnackbar(it); vm.message = null } }
    val toast = { s: String -> Toast.makeText(ctx, s, Toast.LENGTH_SHORT).show() }
    val keys = if (selecting && selected.isNotEmpty()) selected else null
    val baseName = Exporter.safeName(vm.title + if (vm.names.size == 1) "_sua" else "")
    val openPdf = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { if (it.isNotEmpty()) vm.open(it) }
    val addImages = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { if (it.isNotEmpty()) vm.open(it, insertAt) }
    val createFile = rememberLauncherForActivityResult(CreateFile()) { uri -> if (uri != null) vm.save(uri, keys) { toast(it) } }
    val startShare = { i: Intent -> ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    val leave = { if (vm.pages.isNotEmpty()) confirmLeave = true else back() }
    BackHandler(enabled = true) { if (selecting) { selecting = false; selected = emptySet() } else leave() }

    var order by remember(vm.pages) { mutableStateOf(vm.pages) }
    val gridState = rememberLazyGridState()
    val reorder = rememberReorderableLazyGridState(gridState) { from, to -> order = order.toMutableList().apply { add(to.index, removeAt(from.index)) } }

    Scaffold(
        contentWindowInsets = vn.t17.smartscan.ui.Safe.all,
        snackbarHost = { SnackbarHost(snack) },
        topBar = {
            if (selecting) TopAppBar(
                windowInsets = vn.t17.smartscan.ui.Safe.top,
                title = { Text(if (selected.isEmpty()) "Chọn trang" else "Đã chọn ${selected.size}") },
                navigationIcon = { IconButton({ selecting = false; selected = emptySet() }) { Icon(Icons.Default.Close, "Thoát chọn") } },
                actions = {
                    TextButton({ selected = if (selected.size == vm.pages.size) emptySet() else vm.pages.map { it.key }.toSet() }) { Text(if (selected.size == vm.pages.size) "Bỏ chọn" else "Chọn hết") }
                },
            ) else TopAppBar(
                windowInsets = vn.t17.smartscan.ui.Safe.top,
                title = { Column { Text(vm.title, maxLines = 1); if (vm.pages.isNotEmpty()) Text("${vm.pages.size} trang", style = MaterialTheme.typography.labelMedium) } },
                navigationIcon = { IconButton(leave) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Quay lại") } },
                actions = {
                    IconButton(vm::undo, enabled = vm.canUndo) { Icon(Icons.AutoMirrored.Filled.Undo, "Hoàn tác") }
                    IconButton(vm::redo, enabled = vm.canRedo) { Icon(Icons.AutoMirrored.Filled.Redo, "Làm lại") }
                    Box {
                        IconButton({ menu = true }) { Icon(Icons.Default.MoreVert, "Thêm") }
                        DropdownMenu(menu, { menu = false }) {
                            DropdownMenuItem({ Text("Mở / gộp thêm PDF") }, { menu = false; openPdf.launch(arrayOf("application/pdf")) }, leadingIcon = { Icon(Icons.Default.FileOpen, null) })
                            DropdownMenuItem({ Text("Chèn ảnh vào cuối") }, { menu = false; insertAt = null; addImages.launch(arrayOf("image/*")) }, leadingIcon = { Icon(Icons.Default.AddPhotoAlternate, null) })
                            DropdownMenuItem({ Text("Đảo ngược thứ tự trang") }, { menu = false; vm.reverse() }, enabled = vm.pages.size > 1)
                            DropdownMenuItem({ Text("Đưa vào thư viện để làm sạch / OCR") }, {
                                menu = false; vm.toLibrary(keys, vm.title) { id -> openDoc(id) }
                            }, enabled = vm.pages.isNotEmpty(), leadingIcon = { Icon(Icons.Default.DocumentScanner, null) })
                            DropdownMenuItem({ Text("Đóng tất cả") }, { menu = false; vm.clear() }, enabled = vm.pages.isNotEmpty(), leadingIcon = { Icon(Icons.Default.Close, null) })
                        }
                    }
                },
            )
        },
        bottomBar = {
            if (vm.pages.isNotEmpty()) BottomAppBar(
                windowInsets = vn.t17.smartscan.ui.Safe.bottom,
                actions = {
                    if (selecting) {
                        val none = selected.isEmpty()
                        IconButton({ vm.rotate(selected, -90) }, enabled = !none) { Icon(Icons.AutoMirrored.Filled.RotateLeft, "Xoay trái") }
                        IconButton({ vm.rotate(selected, 90) }, enabled = !none, modifier = Modifier.testTag("pdfRotate")) { Icon(Icons.AutoMirrored.Filled.RotateRight, "Xoay phải") }
                        IconButton({ vm.duplicate(selected) }, enabled = !none) { Icon(Icons.Default.ContentCopy, "Nhân bản") }
                        IconButton({ splitting = true }, enabled = !none) { Icon(Icons.Default.CallSplit, "Tách trang đã chọn") }
                        IconButton({ confirmDelete = true }, enabled = !none, modifier = Modifier.testTag("pdfDelete")) { Icon(Icons.Default.Delete, "Xóa trang") }
                    } else {
                        IconButton({ selecting = true }, modifier = Modifier.testTag("pdfSelect")) { Icon(Icons.Default.Checklist, "Chọn trang") }
                        IconButton({ splitting = true }, modifier = Modifier.testTag("pdfSplit")) { Icon(Icons.Default.CallSplit, "Tách PDF") }
                        IconButton({ vm.share(null, baseName, startShare) }) { Icon(Icons.Default.IosShare, "Chia sẻ") }
                    }
                },
                floatingActionButton = {
                    FloatingActionButton({ saveName = baseName }, modifier = Modifier.testTag("pdfSave")) { Icon(Icons.Default.Save, "Lưu PDF") }
                },
            )
        },
    ) { pad ->
        if (vm.pages.isEmpty()) {
            EmptyState(Icons.Default.PictureAsPdf, "Quản lý trang PDF", "Mở một hoặc nhiều PDF để sắp xếp, xoay, xóa, chèn, tách hoặc gộp trang. Chất lượng trang được giữ nguyên.",
                Modifier.padding(pad)) {
                androidx.compose.material3.Button({ openPdf.launch(arrayOf("application/pdf")) }, Modifier.testTag("pdfOpen")) {
                    Icon(Icons.Default.FileOpen, null); Text("Mở PDF", Modifier.padding(start = 8.dp))
                }
            }
            return@Scaffold
        }
        Column(Modifier.fillMaxSize().padding(pad)) {
            Text(if (selecting) "Chạm để chọn trang" else "Giữ và kéo để đổi thứ tự · chạm để chọn",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
            LazyVerticalGrid(
                columns = GridCells.Adaptive(120.dp), state = gridState, contentPadding = PaddingValues(12.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.fillMaxSize().testTag("pdfPages"),
            ) {
                items(order, key = { it.key }) { p ->
                    val number = order.indexOf(p) + 1
                    ReorderableItem(reorder, key = p.key) { dragging ->
                        PdfTile(vm, p, number, dragging, p.key in selected,
                            onClick = { if (!selecting) selecting = true; selected = if (p.key in selected) selected - p.key else selected + p.key },
                            handle = Modifier.longPressDraggableHandle(onDragStopped = { vm.reorder(order.map { it.key }) }))
                    }
                }
            }
        }
    }
    vm.busy?.let { BusyDialog(it.label, it.done, it.total, onCancel = vm::cancel) }
    if (confirmDelete) ConfirmDialog("Xóa ${selected.size} trang?", "Tệp gốc không bị thay đổi. Có thể hoàn tác.", "Xóa",
        onConfirm = { vm.delete(selected); selected = emptySet() }, onDismiss = { confirmDelete = false })
    if (confirmLeave) ConfirmDialog("Đóng Công cụ PDF?", "Các thay đổi chưa lưu ra tệp sẽ mất.", "Đóng", onConfirm = back, onDismiss = { confirmLeave = false })
    if (saveName.isNotEmpty()) SaveDialog(saveName, if (keys != null) selected.size else vm.pages.size, onSave = { n -> createFile.launch("$n.pdf" to "application/pdf") }, onDismiss = { saveName = "" })
    if (splitting) SplitDialog(vm, selected, baseName, onDismiss = { splitting = false }, startShare = startShare, toast = toast)
}

@Composable
private fun PdfTile(vm: PdfToolsViewModel, p: PageRef, number: Int, dragging: Boolean, selected: Boolean, onClick: () -> Unit, handle: Modifier) {
    val bmp by produceState<Bitmap?>(null, p.file, p.index, p.image, p.rotate) { value = vm.thumb(p, 320) }
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = if (selected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainerLow,
        modifier = Modifier.graphicsLayer { scaleX = if (dragging) 1.05f else 1f; scaleY = scaleX }.shadow(if (dragging) 12.dp else 0.dp, RoundedCornerShape(12.dp))
            .then(handle).clip(RoundedCornerShape(12.dp)).clickable(onClick = onClick).testTag("pdfPage").semantics { contentDescription = "Trang PDF $number" },
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.fillMaxWidth().aspectRatio(.75f).padding(8.dp), contentAlignment = Alignment.Center) {
                val b = bmp
                if (b != null) Image(b.asImageBitmap(), null, Modifier.fillMaxSize().border(1.dp, MaterialTheme.colorScheme.outlineVariant), contentScale = ContentScale.Fit)
                else CircularProgressIndicator(Modifier.size(24.dp))
                if (selected) Icon(Icons.Default.CheckCircle, null, Modifier.align(Alignment.TopEnd).size(26.dp), tint = MaterialTheme.colorScheme.primary)
            }
            Text("$number" + if (p.image != null) " · ảnh" else "", style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(bottom = 6.dp))
        }
    }
}

@Composable
private fun SaveDialog(initial: String, count: Int, onSave: (String) -> Unit, onDismiss: () -> Unit) {
    var name by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Lưu PDF ($count trang)") },
        text = { OutlinedTextField(name, { name = it }, label = { Text("Tên tệp") }, suffix = { Text(".pdf") }, singleLine = true, modifier = Modifier.fillMaxWidth()) },
        confirmButton = { TextButton({ onSave(Exporter.safeName(name)); onDismiss() }, enabled = name.isNotBlank()) { Text("Chọn nơi lưu") } },
        dismissButton = { TextButton(onDismiss) { Text("Hủy") } },
    )
}

@Composable
private fun SplitDialog(vm: PdfToolsViewModel, selected: Set<Long>, baseName: String, onDismiss: () -> Unit, startShare: (Intent) -> Unit, toast: (String) -> Unit) {
    var mode by remember { mutableStateOf(if (selected.isNotEmpty()) "selected" else "ranges") }
    var ranges by remember { mutableStateOf("") }
    var name by remember { mutableStateOf(baseName) }
    var error by remember { mutableStateOf<String?>(null) }
    var groups by remember { mutableStateOf<List<List<PageRef>>?>(null) }
    val tree = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        val g = groups
        if (uri != null && g != null) { vm.split(g, uri, name, startShare) { toast(it) }; onDismiss() }
    }
    fun build(): List<List<PageRef>>? = try { vm.groups(mode, ranges, selected).also { error = null } } catch (e: Exception) { error = e.message; null }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Tách PDF") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                listOf(
                    "selected" to "Trang đã chọn thành 1 tệp, phần còn lại 1 tệp",
                    "ranges" to "Theo khoảng trang (ví dụ 1-3, 4-6, 9)",
                    "every" to "Mỗi tệp N trang",
                    "each" to "Mỗi trang một tệp (${vm.pages.size} tệp)",
                ).forEach { (k, t) ->
                    Row(Modifier.fillMaxWidth().selectable(mode == k, enabled = k != "selected" || selected.isNotEmpty(), role = Role.RadioButton) { mode = k }.padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(mode == k, null, enabled = k != "selected" || selected.isNotEmpty())
                        Text(t, Modifier.padding(start = 8.dp))
                    }
                }
                if (mode == "ranges" || mode == "every") OutlinedTextField(ranges, { ranges = it }, singleLine = true, modifier = Modifier.fillMaxWidth().testTag("splitRanges"),
                    label = { Text(if (mode == "ranges") "Khoảng trang" else "Số trang mỗi tệp") }, isError = error != null)
                OutlinedTextField(name, { name = it }, singleLine = true, label = { Text("Tên tệp") }, suffix = { Text("_01.pdf") }, modifier = Modifier.fillMaxWidth())
                error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
            }
        },
        confirmButton = {
            TextButton({ build()?.let { groups = it; tree.launch(null) } }, Modifier.testTag("splitSave")) { Text("Lưu vào thư mục") }
        },
        dismissButton = {
            Row {
                TextButton({ build()?.let { vm.split(it, null, name, startShare) { m -> toast(m) }; onDismiss() } }) { Text("Chia sẻ") }
                TextButton(onDismiss) { Text("Hủy") }
            }
        },
    )
}
