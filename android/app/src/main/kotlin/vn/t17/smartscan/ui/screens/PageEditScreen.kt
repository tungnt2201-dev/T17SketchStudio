package vn.t17.smartscan.ui.screens

import android.graphics.Bitmap
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Redo
import androidx.compose.material.icons.automirrored.filled.RotateLeft
import androidx.compose.material.icons.automirrored.filled.RotateRight
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.AutoFixHigh
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CropFree
import androidx.compose.material.icons.filled.RestartAlt
import androidx.compose.material.icons.filled.TextFields
import androidx.compose.material3.AssistChip
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import vn.t17.scan.core.ScanCore
import vn.t17.scan.enhance.Bitmaps
import vn.t17.smartscan.ui.ConfirmDialog
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.roundToInt

/** One page: crop corners on the photo, rotation, cleaning mode and fine tuning, with live preview. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PageEditScreen(
    docId: String, pageId: String, back: () -> Unit, openOcr: (String, String) -> Unit,
    /** Smart Cut review of new pages (this one first): corners, then the filter, then the next page */
    queue: List<String> = emptyList(), next: (List<String>) -> Unit = {},
) {
    val review = queue.isNotEmpty()
    val vm: PageEditViewModel = viewModel(key = (if (review) "review-" else "edit-") + "$docId-$pageId") { PageEditViewModel(docId, pageId, review) }
    var tab by rememberSaveable { mutableIntStateOf(if (review) 0 else 1) }
    var sameFilter by rememberSaveable { mutableStateOf(PageEditViewModel.carry != null) }
    val total = remember { vn.t17.smartscan.App.instance.store.doc(docId)?.pages?.size ?: 0 }
    val goNext = {
        PageEditViewModel.carry = if (sameFilter) vm.job.mode to vm.job.params else null
        vm.apply { next(queue.drop(1)) }
    }
    var askDiscard by remember { mutableStateOf(false) }
    val leave = { if (vm.changed) askDiscard = true else back() }
    BackHandler(onBack = leave)
    Scaffold(
        contentWindowInsets = vn.t17.smartscan.ui.Safe.all,
        topBar = {
            TopAppBar(
                windowInsets = vn.t17.smartscan.ui.Safe.top,
                title = {
                    if (!review) Text("Sửa trang", maxLines = 1, overflow = TextOverflow.Ellipsis)
                    else Column {
                        Text(if (tab == 0) "Smart Cut: chọn 4 góc" else "Chọn bộ lọc", maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("Còn ${queue.size} ảnh mới" + (if (total > 0) " · tài liệu $total trang" else ""), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                    }
                },
                navigationIcon = { IconButton(onClick = leave) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Quay lại") } },
                actions = {
                    IconButton(onClick = vm::undo, enabled = vm.canUndo) { Icon(Icons.AutoMirrored.Filled.Undo, "Hoàn tác") }
                    IconButton(onClick = vm::redo, enabled = vm.canRedo) { Icon(Icons.AutoMirrored.Filled.Redo, "Làm lại") }
                    if (!review) {
                        IconButton(onClick = { vm.apply { openOcr(docId, pageId) } }) { Icon(Icons.Default.TextFields, "OCR trang này") }
                        TextButton(onClick = { vm.apply(back) }, Modifier.testTag("editDone")) { Icon(Icons.Default.Check, null); Text("Xong", Modifier.padding(start = 4.dp)) }
                    }
                },
            )
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
                listOf("Cắt & xoay", "Làm sạch").forEachIndexed { i, t ->
                    SegmentedButton(tab == i, { tab = i }, SegmentedButtonDefaults.itemShape(i, 2), Modifier.testTag("editTab$i")) { Text(t) }
                }
            }
            Box(Modifier.weight(1f).fillMaxWidth().padding(8.dp), contentAlignment = Alignment.Center) {
                if (tab == 0) CropView(vm) else PreviewView(vm)
            }
            Surface(tonalElevation = 2.dp) {
                Column(Modifier.fillMaxWidth().heightIn(max = (androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp * .36f).coerceIn(150f, 320f).dp).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp)) {
                    vm.error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                    if (tab == 0) CropControls(vm) else CleanControls(vm)
                }
            }
            if (review) Surface(tonalElevation = 4.dp) {
                Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
                    if (tab == 1 && queue.size > 1) Row(verticalAlignment = Alignment.CenterVertically) {
                        androidx.compose.material3.Checkbox(sameFilter, { sameFilter = it }, Modifier.testTag("sameFilter"))
                        Text("Dùng bộ lọc này cho các ảnh sau", style = MaterialTheme.typography.bodyMedium)
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (tab == 0) {
                            androidx.compose.material3.OutlinedButton(onClick = { vm.apply { next(emptyList()) } }, Modifier.testTag("reviewSkip")) { Text(if (queue.size > 1) "Bỏ qua tất cả" else "Bỏ qua") }
                            Box(Modifier.weight(1f))
                            androidx.compose.material3.Button(onClick = { tab = 1 }, Modifier.testTag("reviewToFilter")) { Text("Tiếp: chọn bộ lọc") }
                        } else {
                            androidx.compose.material3.OutlinedButton(onClick = { tab = 0 }, Modifier.testTag("reviewToCrop")) { Text("Về góc") }
                            Box(Modifier.weight(1f))
                            androidx.compose.material3.Button(onClick = goNext, Modifier.testTag("reviewNext")) {
                                Icon(Icons.Default.Check, null); Text(if (queue.size > 1) "Lưu, ảnh tiếp" else "Lưu, xong", Modifier.padding(start = 4.dp))
                            }
                        }
                    }
                }
            }
        }
    }
    if (askDiscard) ConfirmDialog("Bỏ thay đổi?", "Các chỉnh sửa trên trang này chưa được lưu.", "Bỏ thay đổi", onConfirm = back, onDismiss = { askDiscard = false })
}

@Composable
private fun PreviewView(vm: PageEditViewModel) {
    val b = vm.preview
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        if (b != null) Image(b.asImageBitmap(), "Xem trước trang đã làm sạch", Modifier.fillMaxSize().testTag("preview"), contentScale = ContentScale.Fit)
        if (vm.working) CircularProgressIndicator(Modifier.size(40.dp).align(if (b == null) Alignment.Center else Alignment.TopEnd).padding(4.dp))
    }
}

@Composable
private fun CropView(vm: PageEditViewModel) = vn.t17.smartscan.ui.CornerEditor(vm.source, vm.corners, vm::dragCorner, vm::dragEnd)

@Composable
private fun CropControls(vm: PageEditViewModel) {
    val j = vm.job
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        AssistChip(onClick = vm::autoDetect, label = { Text("Tự tìm mép") }, leadingIcon = { Icon(Icons.Default.AutoFixHigh, null) })
        AssistChip(onClick = vm::fullPage, label = { Text("Cả ảnh") }, leadingIcon = { Icon(Icons.Default.CropFree, null) })
        AssistChip(onClick = { vm.rotate(-90) }, label = { Text("Xoay trái") }, leadingIcon = { Icon(Icons.AutoMirrored.Filled.RotateLeft, null) }, modifier = Modifier.testTag("rotL"))
        AssistChip(onClick = { vm.rotate(90) }, label = { Text("Xoay phải") }, leadingIcon = { Icon(Icons.AutoMirrored.Filled.RotateRight, null) })
    }
    Text("Nghiêng thêm: ${"%.1f".format(j.angle)}°", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 8.dp))
    Slider(j.angle.toFloat(), { vm.angle((it * 2).roundToInt() / 2.0, false) }, valueRange = -15f..15f, onValueChangeFinished = { vm.angle(vm.job.angle, true) })
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("Tự nắn thẳng dòng chữ", Modifier.weight(1f))
        Switch(j.deskew, vm::deskew)
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("Làm phẳng trang cong (sách, giấy cong)")
            Text("Tự nhận ra mép trên / dưới bị cong rồi trải phẳng trang", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(j.curve != "off", vm::curve, Modifier.testTag("curveSwitch"))
    }
    Text("Khổ trang", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 4.dp))
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        listOf("auto" to "Tự động", "a4" to "A4", "letter" to "Letter", "legal" to "Legal", "free" to "Theo góc kéo").forEach { (k, t) ->
            FilterChip(j.aspect == k, { vm.aspect(k) }, { Text(t) })
        }
    }
}

@Composable
private fun CleanControls(vm: PageEditViewModel) {
    val j = vm.job
    val p = j.params
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        ScanCore.MODES.forEach { m -> FilterChip(j.mode == m.id, { vm.mode(m.id) }, { Text(m.vi) }, Modifier.testTag("mode_" + m.id)) }
    }
    Text(ScanCore.MODE[j.mode]?.desc ?: "", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 4.dp))
    vn.t17.smartscan.ui.ParamControls(p, { np, d -> vm.params(np, d) }, vm::resetParams)
}

