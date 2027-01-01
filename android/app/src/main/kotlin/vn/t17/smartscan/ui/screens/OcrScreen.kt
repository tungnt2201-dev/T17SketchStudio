package vn.t17.smartscan.ui.screens

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.border
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.width
import androidx.compose.ui.graphics.Color
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.IosShare
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.outlined.Circle
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import vn.t17.scan.enhance.Bitmaps
import vn.t17.scan.ocr.OcrLine
import vn.t17.scan.ocr.OcrPage
import vn.t17.smartscan.App
import vn.t17.smartscan.ui.BusyDialog
import vn.t17.smartscan.ui.ConfirmDialog
import vn.t17.smartscan.ui.EmptyState
import kotlin.math.min

fun copyText(ctx: Context, text: String) {
    (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("OCR", text))
}

/** OCR of one page: picture with the line boxes, the lines to review and edit, engine choice, copy and share. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OcrScreen(docId: String, pageId: String, back: () -> Unit) {
    val vm: OcrViewModel = viewModel(key = "ocr-$docId-$pageId") { OcrViewModel(docId, pageId) }
    val page by vm.page.collectAsStateWithLifecycle()
    val ctx = LocalContext.current
    val snack = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    var selected by remember { mutableIntStateOf(-1) }
    var menu by remember { mutableStateOf(false) }
    var editAll by remember { mutableStateOf(false) }
    var askClear by remember { mutableStateOf(false) }
    var showTable by remember { mutableStateOf(false) }
    val list = rememberLazyListState()
    val ocr = page?.ocr
    LaunchedEffect(vm.message) { vm.message?.let { snack.showSnackbar(it); vm.message = null } }
    // first visit: read the page right away
    LaunchedEffect(page?.ready) { if (page?.ready == true && page?.ocr == null && vm.busy == null) vm.run() }
    Scaffold(
        contentWindowInsets = vn.t17.smartscan.ui.Safe.all,
        snackbarHost = { SnackbarHost(snack) },
        topBar = {
            TopAppBar(
                windowInsets = vn.t17.smartscan.ui.Safe.top,
                title = { Text("Nhận dạng chữ", maxLines = 1) },
                navigationIcon = { IconButton(onClick = back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Quay lại") } },
                actions = {
                    if (ocr != null) {
                        IconButton(onClick = { copyText(ctx, ocr.text); scope.launch { snack.showSnackbar("Đã sao chép ${ocr.lines.size} dòng") } }, Modifier.testTag("ocrCopy")) { Icon(Icons.Default.ContentCopy, "Sao chép tất cả") }
                        IconButton(onClick = { ctx.startActivity(App.instance.exporter.shareText(ocr.text).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }) { Icon(Icons.Default.IosShare, "Chia sẻ văn bản") }
                    }
                    IconButton(onClick = { menu = true }) { Icon(Icons.Default.MoreVert, "Thêm") }
                    DropdownMenu(menu, { menu = false }) {
                        DropdownMenuItem({ Text("Sửa toàn bộ văn bản") }, { menu = false; editAll = true }, enabled = ocr != null, leadingIcon = { Icon(Icons.Default.Edit, null) })
                        DropdownMenuItem({ Text("Xác nhận tất cả dòng") }, { menu = false; vm.confirmAll() }, enabled = ocr != null, leadingIcon = { Icon(Icons.Default.DoneAll, null) })
                        DropdownMenuItem({ Text("Xóa kết quả OCR") }, { menu = false; askClear = true }, enabled = ocr != null)
                    }
                },
            )
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad).consumeWindowInsets(pad).imePadding()) {
            EngineBar(vm)
            if (page == null) { EmptyState(Icons.Default.Edit, "Không còn trang này", "Trang đã bị xóa."); return@Column }
            Box(Modifier.weight(.42f).fillMaxWidth().padding(horizontal = 8.dp)) {
                PageWithBoxes(vm.imageFile(page), ocr, selected) { i ->
                    selected = i
                    scope.launch { list.animateScrollToItem(i) }
                }
            }
            if (ocr == null) {
                Box(Modifier.weight(.58f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                    Text(if (page?.ready == true) "Bấm Đọc để nhận dạng chữ" else "Trang đang được làm sạch…", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            } else {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(if (ocr.layout == "table") "Bảng · ${ocr.engineLabel}" else "${ocr.lines.size} dòng · ${ocr.engineLabel}", style = MaterialTheme.typography.labelLarge, modifier = Modifier.weight(1f))
                    if (ocr.layout == "table") TextButton({ showTable = true }, Modifier.testTag("ocrTable")) { Text("Xem bảng") }
                    if (ocr.lowCount > 0) Text("${ocr.lowCount} dòng cần xem lại", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.error)
                }
                LazyColumn(Modifier.weight(.58f).fillMaxWidth().testTag("ocrLines"), state = list, contentPadding = PaddingValues(start = 12.dp, end = 12.dp, bottom = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    itemsIndexed(ocr.lines, key = { _, l -> l.id }) { i, l ->
                        LineRow(ocr, l, i == selected, onFocus = { selected = i }, onEdit = { vm.edit(i, it) }, onConfirm = { vm.confirm(i, it) })
                    }
                }
            }
        }
    }
    vm.busy?.let { BusyDialog(it.label, it.done, it.total, onCancel = vm::cancel) }
    if (editAll && ocr != null) TextAllDialog(ocr.text, onSave = vm::setAll, onDismiss = { editAll = false })
    if (showTable && ocr != null) TableDialog(ocr.text) { showTable = false }
    if (askClear) ConfirmDialog("Xóa kết quả OCR?", "Các dòng đã sửa trên trang này cũng bị xóa.", "Xóa", onConfirm = vm::clear, onDismiss = { askClear = false })
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun EngineBar(vm: OcrViewModel) {
    var open by remember { mutableStateOf(false) }
    val cur = vm.choices.firstOrNull { it.id == vm.engine } ?: vm.choices.first()
    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        ExposedDropdownMenuBox(open, { open = it }, Modifier.weight(1f)) {
            OutlinedTextField(cur.label, {}, readOnly = true, singleLine = true, label = { Text("Bộ đọc") },
                supportingText = { Text(if (vm.engine == "auto") "Sẽ dùng: " + vm.resolvedLabel() else cur.detail, maxLines = 1) },
                trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
                modifier = Modifier.fillMaxWidth().menuAnchor(MenuAnchorType.PrimaryNotEditable).testTag("engine"))
            ExposedDropdownMenu(open, { open = false }) {
                vm.choices.forEach { c ->
                    DropdownMenuItem({ Column { Text(c.label); Text(c.detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) } },
                        { vm.engine = c.id; open = false })
                }
            }
        }
        Button(onClick = vm::run, Modifier.padding(start = 8.dp).testTag("ocrRun"), enabled = vm.busy == null) {
            Icon(Icons.Default.PlayArrow, null); Text("Đọc", Modifier.padding(start = 4.dp))
        }
    }
    // layout: plain text, or a ruled table as a Markdown table (| a | b |)
    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("Bố cục", style = MaterialTheme.typography.labelLarge)
        listOf("auto" to "Tự động", "text" to "Văn bản", "table" to "Bảng").forEach { (id, label) ->
            androidx.compose.material3.FilterChip(vm.layout == id, { vm.chooseLayout(id) }, { Text(label) }, Modifier.testTag("layout_$id"))
        }
    }
}

/** A Markdown table read from the page, shown as a grid. */
@Composable
private fun TableDialog(markdown: String, onDismiss: () -> Unit) {
    val rows = markdown.lines().filter { it.trim().startsWith("|") && !it.trim().matches(Regex("^\\|(\\s*-{3,}\\s*\\|)+$")) }
        .map { r -> r.trim().removePrefix("|").removeSuffix("|").split(Regex("(?<!\\\\)\\|")).map { it.trim().replace("\\|", "|") } }
    androidx.compose.material3.AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Bảng (${rows.size} dòng)") },
        text = {
            val cols = rows.maxOfOrNull { it.size } ?: 0
            Column(Modifier.horizontalScroll(rememberScrollState()).verticalScroll(rememberScrollState())) {
                rows.forEachIndexed { i, r ->
                    Row {
                        for (c in 0 until cols) Box(Modifier.width(if (c == 0) 64.dp else 140.dp).border(.5.dp, MaterialTheme.colorScheme.outlineVariant)
                            .background(if (i == 0) MaterialTheme.colorScheme.surfaceVariant else Color.Transparent).padding(6.dp)) {
                            Text(r.getOrElse(c) { "" }, style = if (i == 0) MaterialTheme.typography.labelLarge else MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onDismiss) { Text("Đóng") } },
    )
}

@Composable
private fun PageWithBoxes(file: java.io.File?, ocr: OcrPage?, selected: Int, onTap: (Int) -> Unit) {
    val bmp by produceState<Bitmap?>(null, file?.absolutePath, file?.lastModified()) {
        value = file?.let { withContext(Dispatchers.IO) { runCatching { Bitmaps.decode(it, 1600) }.getOrNull() } }
    }
    val b = bmp ?: return
    val primary = MaterialTheme.colorScheme.primary
    val error = MaterialTheme.colorScheme.error
    val ok = MaterialTheme.colorScheme.tertiary
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val bw = constraints.maxWidth.toFloat(); val bh = constraints.maxHeight.toFloat()
        val s = min(bw / b.width, bh / b.height)
        val iw = b.width * s; val ih = b.height * s
        val ox = (bw - iw) / 2; val oy = (bh - ih) / 2
        Image(b.asImageBitmap(), "Trang", Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
        if (ocr != null) Canvas(Modifier.fillMaxSize().pointerInput(ocr) {
            detectTapGestures { o ->
                val x = (o.x - ox) / iw; val y = (o.y - oy) / ih
                val i = ocr.lines.indexOfFirst { val r = it.bbox; x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h }
                if (i >= 0) onTap(i)
            }
        }) {
            ocr.lines.forEachIndexed { i, l ->
                val r = l.bbox
                val c = when { i == selected -> primary; ocr.isLow(l) -> error; l.status != "auto" -> ok; else -> primary.copy(alpha = .55f) }
                drawRect(c.copy(alpha = if (i == selected) .18f else .07f), Offset(ox + r.x.toFloat() * iw, oy + r.y.toFloat() * ih), Size(r.w.toFloat() * iw, r.h.toFloat() * ih))
                drawRect(c, Offset(ox + r.x.toFloat() * iw, oy + r.y.toFloat() * ih), Size(r.w.toFloat() * iw, r.h.toFloat() * ih), style = Stroke(if (i == selected) 2.5f.dp.toPx() else 1.dp.toPx()))
            }
        }
    }
}

@Composable
private fun LineRow(ocr: OcrPage, l: OcrLine, selected: Boolean, onFocus: () -> Unit, onEdit: (String) -> Unit, onConfirm: (Boolean) -> Unit) {
    var text by remember(l.id, l.text) { mutableStateOf(l.text) }
    val low = ocr.isLow(l)
    Row(verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(text, { text = it }, Modifier.weight(1f).onFocusChanged { f ->
            if (f.isFocused) onFocus() else if (text != l.text) onEdit(text)
        }, isError = low, textStyle = MaterialTheme.typography.bodyLarge,
            supportingText = if (low) ({ Text("Độ tin cậy thấp ${(l.conf * 100).toInt()}%: kiểm tra lại") }) else if (l.status == "edited") ({ Text("Đã sửa") }) else null,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { if (text != l.text) onEdit(text) else onConfirm(true) }))
        IconButton(onClick = { if (text != l.text) onEdit(text) else onConfirm(l.status == "auto") }) {
            if (l.status != "auto") Icon(Icons.Default.CheckCircle, "Đã xác nhận", tint = MaterialTheme.colorScheme.tertiary)
            else Icon(Icons.Outlined.Circle, "Xác nhận dòng này", tint = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline)
        }
    }
}

@Composable
private fun TextAllDialog(initial: String, onSave: (String) -> Unit, onDismiss: () -> Unit) {
    var text by remember { mutableStateOf(initial) }
    androidx.compose.material3.AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Sửa toàn bộ văn bản") },
        text = { OutlinedTextField(text, { text = it }, Modifier.fillMaxWidth(), minLines = 8, maxLines = 16) },
        confirmButton = { TextButton({ onSave(text); onDismiss() }) { Text("Lưu") } },
        dismissButton = { TextButton(onDismiss) { Text("Hủy") } },
    )
}

