package vn.t17.smartscan.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.RotateLeft
import androidx.compose.material.icons.automirrored.filled.RotateRight
import androidx.compose.material.icons.filled.AddAPhoto
import androidx.compose.material.icons.filled.AutoFixHigh
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ChevronLeft
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Compare
import androidx.compose.material.icons.filled.Crop
import androidx.compose.material.icons.filled.CropFree
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.TextFields
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.ZoomOut
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.viewmodel.compose.viewModel
import vn.t17.scan.core.ScanCore
import vn.t17.smartscan.App
import vn.t17.smartscan.ui.ConfirmDialog
import vn.t17.smartscan.ui.CornerEditor
import vn.t17.smartscan.ui.FileImage
import vn.t17.smartscan.ui.MODE_SHORT
import vn.t17.smartscan.ui.ParamControls
import vn.t17.smartscan.ui.Safe
import vn.t17.smartscan.ui.ZoomState
import vn.t17.smartscan.ui.zoomGestures
import vn.t17.smartscan.ui.zoomed
import kotlin.math.roundToInt
import androidx.compose.ui.input.pointer.pointerInput

/**
 * Review after a scan: swipe between the pages, pick a filter from small renderings of this page,
 * hold "So sánh" to see the photo, Smart Cut corners, rotate, retake, read text, delete, ✓ saves all.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReviewScreen(
    docId: String, ids: List<String>, fresh: Boolean, start: Int,
    back: () -> Unit, retake: (String) -> Unit, addPages: () -> Unit, openOcr: (String) -> Unit,
) {
    val vm: ReviewViewModel = viewModel(key = "review-$docId-${ids.hashCode()}-$fresh") { ReviewViewModel(docId, ids, fresh, start) }
    val doc = App.instance.store.doc(docId)
    val snack = remember { SnackbarHostState() }
    var tuning by remember { mutableStateOf(false) }
    var askDiscard by remember { mutableStateOf(false) }
    var askDelete by remember { mutableStateOf(false) }
    var comparing by remember { mutableStateOf(false) }
    LaunchedEffect(vm.message) { vm.message?.let { snack.showSnackbar(it); vm.message = null } }
    // pages added from the camera while this screen waited in the back stack
    val owner = LocalLifecycleOwner.current
    androidx.compose.runtime.DisposableEffect(owner) {
        val o = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME) vm.takePending() }
        owner.lifecycle.addObserver(o)
        onDispose { owner.lifecycle.removeObserver(o) }
    }
    val leave = { if (vm.cropping) vm.finishCrop() else if (vm.changed) askDiscard = true else back() }
    BackHandler(onBack = leave)
    val item = vm.current
    if (item == null) { LaunchedEffect(Unit) { back() }; return }

    Scaffold(
        contentWindowInsets = Safe.all,
        snackbarHost = { SnackbarHost(snack) },
        topBar = {
            TopAppBar(
                windowInsets = Safe.top,
                title = {
                    Column {
                        Text(if (vm.cropping) "Smart Cut: chọn 4 góc" else (doc?.name ?: "Xem lại"), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (vm.cropping) Text("Kéo các góc trùng mép giấy", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                },
                navigationIcon = { IconButton(onClick = leave) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Quay lại") } },
                actions = {
                    if (vm.cropping) TextButton(vm::finishCrop, Modifier.testTag("cropDone")) { Icon(Icons.Default.Check, null); Text("Xong", Modifier.padding(start = 4.dp)) }
                    else TextButton({ vm.save(addPages) }, Modifier.testTag("reviewAdd")) { Icon(Icons.Default.AddAPhoto, null); Text("Thêm", Modifier.padding(start = 6.dp)) }
                },
            )
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            // the page: filtered preview (swipe for the next page), the photo while "So sánh" is held, or the corner frame
            Box(Modifier.weight(1f).fillMaxWidth().padding(8.dp), contentAlignment = Alignment.Center) {
                if (vm.cropping) CornerEditor(item.source, item.corners, vm::dragCorner, vm::dragEnd)
                else {
                    var drag by remember { mutableStateOf(0f) }
                    // pinch / double tap to zoom into the page just taken; swipe to the next page at 1x
                    val zoom = remember(item.id) { ZoomState() }
                    Box(Modifier.fillMaxSize().testTag("reviewPage").clip(RoundedCornerShape(0.dp)).pointerSwipe(
                        onDrag = { if (!zoom.zoomed) drag += it }, onEnd = {
                            if (drag < -120) vm.select(vm.index + 1) else if (drag > 120) vm.select(vm.index - 1)
                            drag = 0f
                        }).zoomGestures(zoom), contentAlignment = Alignment.Center) {
                        val b = vm.preview
                        val zm = Modifier.fillMaxSize().zoomed(zoom)
                        if (comparing) FileImage(item.source, 2400, zm, ContentScale.Fit, "Ảnh gốc")
                        else if (b != null && vm.previewOf == item.id) {
                            if (zoom.scale > 1.4f) LaunchedEffect(item.id, b) { vm.wantSharp() }
                            val hd = vm.sharp?.takeIf { vm.sharpOf == item.id && zoom.scale > 1.4f }
                            Image((hd ?: b).asImageBitmap(), "Trang đã lọc", zm.testTag("preview"), contentScale = ContentScale.Fit)
                        }
                        else FileImage(item.source, 1600, zm, ContentScale.Fit)
                        if (zoom.zoomed) AssistChip(onClick = zoom::reset, label = { Text("${(zoom.scale * 10).roundToInt() / 10f}x · Thu nhỏ") },
                            leadingIcon = { Icon(Icons.Default.ZoomOut, null) }, modifier = Modifier.align(Alignment.BottomCenter).padding(6.dp).testTag("zoomReset"))
                        if (vm.working) CircularProgressIndicator(Modifier.size(32.dp).align(Alignment.TopEnd).padding(4.dp))
                        if (comparing) Text("Ảnh gốc", color = Color.White, style = MaterialTheme.typography.labelLarge,
                            modifier = Modifier.align(Alignment.TopStart).padding(8.dp).clip(RoundedCornerShape(50)).background(Color.Black.copy(alpha = .6f)).padding(horizontal = 10.dp, vertical = 4.dp))
                    }
                }
            }
            if (vm.cropping) CropBar(vm) else {
                // page number + compare
                Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Spacer(Modifier.weight(1f))
                    Surface(shape = RoundedCornerShape(50), tonalElevation = 2.dp) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconButton({ vm.select(vm.index - 1) }, enabled = vm.index > 0) { Icon(Icons.Default.ChevronLeft, "Trang trước") }
                            Text("${vm.index + 1}/${vm.items.size}", style = MaterialTheme.typography.labelLarge, modifier = Modifier.testTag("reviewIndex"))
                            IconButton({ vm.select(vm.index + 1) }, enabled = vm.index < vm.items.size - 1, modifier = Modifier.testTag("reviewNextPage")) { Icon(Icons.Default.ChevronRight, "Trang sau") }
                        }
                    }
                    Box(Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
                        Surface(shape = RoundedCornerShape(50), tonalElevation = 2.dp,
                            modifier = Modifier.testTag("compare").pointerInputPress { comparing = it }) {
                            Row(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Default.Compare, null, Modifier.size(18.dp)); Text("So sánh", Modifier.padding(start = 6.dp), style = MaterialTheme.typography.labelLarge)
                            }
                        }
                    }
                }
                FilterStrip(vm) { tuning = true }
                if (vm.items.size > 1) Row(Modifier.padding(start = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(vm.applyAll, vm::applyToAll, Modifier.testTag("applyAll"))
                    Text("Áp dụng bộ lọc cho tất cả ${vm.items.size} trang", style = MaterialTheme.typography.bodyMedium)
                }
                // actions
                Surface(tonalElevation = 3.dp) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Row(Modifier.weight(1f).horizontalScroll(rememberScrollState())) {
                            Action(Icons.Default.PhotoCamera, "Chụp lại", "retake") { retake(item.id) }
                            Action(Icons.AutoMirrored.Filled.RotateRight, "Xoay", "rotate") { vm.rotate(90) }
                            Action(Icons.Default.Crop, "Cắt", "crop") { vm.cropping = true }
                            Action(Icons.Default.TextFields, "Đọc chữ", "reviewOcr") { vm.save { openOcr(item.id) } }
                            Action(Icons.Default.Delete, "Xóa", "reviewDelete") { askDelete = true }
                        }
                        FilledIconButton({ vm.save(back) }, enabled = !vm.saving, modifier = Modifier.padding(horizontal = 8.dp).size(56.dp).testTag("reviewSave")) {
                            Icon(Icons.Default.Check, "Lưu tất cả trang", Modifier.size(30.dp))
                        }
                    }
                }
            }
        }
    }
    if (tuning) ModalBottomSheet(onDismissRequest = { tuning = false }, contentWindowInsets = { Safe.bottom }) {
        val c = vm.current
        if (c != null) Column(Modifier.fillMaxWidth().heightIn(max = (LocalConfiguration.current.screenHeightDp * .6f).dp).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 4.dp)) {
            Text("Tinh chỉnh: ${ScanCore.MODE[c.job.mode]?.vi ?: ""}", style = MaterialTheme.typography.titleMedium)
            Text(ScanCore.MODE[c.job.mode]?.desc ?: "", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 4.dp))
            if (c.job.params.colour == "none") Text("Bộ lọc này giữ nguyên ảnh gốc: không có gì để chỉnh.", style = MaterialTheme.typography.bodyMedium)
            ParamControls(c.job.params, vm::params, vm::resetParams)
            Spacer(Modifier.height(16.dp))
        }
    }
    if (askDiscard) ConfirmDialog("Bỏ thay đổi bộ lọc?", "Các trang vẫn nằm trong tài liệu, chỉ bộ lọc và góc vừa chỉnh chưa được lưu.", "Bỏ thay đổi",
        onConfirm = back, onDismiss = { askDiscard = false })
    if (askDelete) ConfirmDialog("Xóa trang này?", "Trang ${vm.index + 1} bị xóa khỏi tài liệu.", "Xóa",
        onConfirm = { askDelete = false; vm.deleteCurrent(back) }, onDismiss = { askDelete = false })
}

/** One small rendering per filter of the current page; tap the chosen one again to fine-tune it. */
@Composable
private fun FilterStrip(vm: ReviewViewModel, tune: () -> Unit) {
    val c = vm.current ?: return
    LazyRow(Modifier.fillMaxWidth().padding(vertical = 6.dp).testTag("filterStrip"), horizontalArrangement = Arrangement.spacedBy(8.dp),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp)) {
        items(ScanCore.MODES, key = { it.id }) { m ->
            val chosen = c.job.mode == m.id
            val shape = RoundedCornerShape(10.dp)
            Column(Modifier.width(76.dp).clip(shape)
                .border(if (chosen) 2.dp else 1.dp, if (chosen) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant, shape)
                .background(if (chosen) MaterialTheme.colorScheme.primaryContainer else Color.Transparent)
                .clickable { if (chosen) tune() else vm.mode(m.id) }.testTag("filter_" + m.id),
                horizontalAlignment = Alignment.CenterHorizontally) {
                Box(Modifier.fillMaxWidth().height(84.dp).padding(4.dp), contentAlignment = Alignment.Center) {
                    val t = vm.thumbs[m.id]
                    if (t != null) Image(t.asImageBitmap(), null, Modifier.fillMaxSize().clip(RoundedCornerShape(6.dp)), contentScale = ContentScale.Crop)
                    else Box(Modifier.fillMaxSize().clip(RoundedCornerShape(6.dp)).background(MaterialTheme.colorScheme.surfaceVariant))
                    if (chosen) Icon(Icons.Default.Tune, "Tinh chỉnh", Modifier.align(Alignment.BottomEnd).size(22.dp).clip(RoundedCornerShape(50))
                        .background(MaterialTheme.colorScheme.primary).padding(3.dp), tint = MaterialTheme.colorScheme.onPrimary)
                }
                Text(MODE_SHORT[m.id] ?: m.label, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis,
                    textAlign = TextAlign.Center, modifier = Modifier.padding(bottom = 4.dp, start = 2.dp, end = 2.dp))
            }
        }
    }
}

@Composable
private fun CropBar(vm: ReviewViewModel) {
    Surface(tonalElevation = 3.dp) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp)) {
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AssistChip(onClick = vm::autoDetect, label = { Text("Tự tìm mép") }, leadingIcon = { Icon(Icons.Default.AutoFixHigh, null) })
                AssistChip(onClick = vm::fullPage, label = { Text("Cả ảnh") }, leadingIcon = { Icon(Icons.Default.CropFree, null) })
                AssistChip(onClick = { vm.rotate(-90) }, label = { Text("Xoay trái") }, leadingIcon = { Icon(Icons.AutoMirrored.Filled.RotateLeft, null) })
                AssistChip(onClick = { vm.rotate(90) }, label = { Text("Xoay phải") }, leadingIcon = { Icon(Icons.AutoMirrored.Filled.RotateRight, null) })
            }
            Button(vm::finishCrop, Modifier.fillMaxWidth().padding(top = 6.dp).testTag("cropNext")) { Text("Tiếp: chọn bộ lọc") }
        }
    }
}

@Composable
private fun Action(icon: ImageVector, label: String, tag: String, onClick: () -> Unit) {
    Column(Modifier.width(68.dp).clip(RoundedCornerShape(12.dp)).clickable(onClick = onClick).padding(vertical = 6.dp).testTag(tag),
        horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(icon, null)
        Text(label, style = MaterialTheme.typography.labelSmall, maxLines = 1, modifier = Modifier.padding(top = 2.dp))
    }
}

/** Horizontal swipe between pages. */
private fun Modifier.pointerSwipe(onDrag: (Float) -> Unit, onEnd: () -> Unit) = this.then(
    Modifier.pointerInputCompat { detectHorizontalDragGestures(onDragEnd = onEnd, onDragCancel = onEnd) { ch, dx -> ch.consume(); onDrag(dx) } })

/** true while pressed (hold to compare). */
private fun Modifier.pointerInputPress(onChange: (Boolean) -> Unit) = this.then(
    Modifier.pointerInputCompat { detectTapGestures(onPress = { onChange(true); tryAwaitRelease(); onChange(false) }) })

private fun Modifier.pointerInputCompat(block: suspend androidx.compose.ui.input.pointer.PointerInputScope.() -> Unit) =
    this.then(Modifier.pointerInput(Unit, block))

