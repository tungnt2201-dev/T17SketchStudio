package vn.t17.smartscan.ui.screens

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ChevronLeft
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.automirrored.filled.CallSplit
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import vn.t17.scan.core.Collage
import vn.t17.scan.enhance.Bitmaps
import vn.t17.smartscan.App
import vn.t17.smartscan.data.Combine
import vn.t17.smartscan.data.ScanPage
import vn.t17.smartscan.ui.BusyDialog
import vn.t17.smartscan.ui.FileImage
import vn.t17.smartscan.ui.Safe

/**
 * "Ghép vào 1 trang": several scans on one A4 sheet. New sheet from pages of the document ([ids]), or the
 * layout of an existing sheet ([edit]) changed again. Pieces must be cleaned first; the screen waits for them.
 */
class CombineViewModel(val docId: String, private val ids: List<String>, val edit: String?, layout0: String?) : ViewModel() {
    private val store = App.instance.store
    var parts by mutableStateOf<List<ScanPage>>(emptyList()); private set
    var layout by mutableStateOf(layout0 ?: "auto"); private set
    var landscape by mutableStateOf(false); private set
    var keep by mutableStateOf(false)
    var preview by mutableStateOf<Bitmap?>(null); private set
    var busy by mutableStateOf(false); private set
    var message by mutableStateOf<String?>(null)
    var tooMany by mutableStateOf(0); private set
    private var suggested = layout0 != null || edit != null
    private var job: Job? = null
    val waiting: Int get() = parts.count { !it.ready }

    init {
        val d = store.doc(docId)
        if (edit != null) d?.pages?.firstOrNull { it.id == edit }?.combo?.let { c -> parts = c.parts; layout = c.layout; landscape = c.landscape }
        else {
            val all = ids.mapNotNull { id -> d?.pages?.firstOrNull { it.id == id } }
            tooMany = (all.size - Collage.MAX_PIECES).coerceAtLeast(0)
            parts = all.take(Collage.MAX_PIECES)
        }
        // new sheet: follow the pieces while the cleaning queue finishes them
        if (edit == null) viewModelScope.launch {
            store.docs.collect { l ->
                val pages = l.firstOrNull { it.id == docId }?.pages ?: return@collect
                val byId = pages.associateBy { it.id }
                // pieces leave the document when the sheet is saved: keep showing them, never empty the screen
                if (busy) return@collect
                val next = parts.mapNotNull { byId[it.id] }
                if (next.size == parts.size && next != parts) { parts = next; render() }
            }
        }
        render()
    }

    fun chooseLayout(id: String) { layout = id; render() }
    fun chooseLandscape(b: Boolean) { landscape = b; render() }

    /** Moves piece [i] one place earlier (the first goes last). */
    fun moveEarlier(i: Int) {
        if (parts.size < 2) return
        val l = parts.toMutableList()
        if (i == 0) l.add(l.removeAt(0)) else l.add(i - 1, l.removeAt(i))
        parts = l
        render()
    }

    private fun render() {
        if (parts.isEmpty() || waiting > 0) return
        if (!suggested) {
            suggested = true
            layout = Collage.suggest(Combine.sizes(docId, parts), cardJobs = parts.all { it.job.aspect == "card" })
        }
        job?.cancel()
        job = viewModelScope.launch {
            delay(50)
            preview = runCatching { Combine.render(docId, parts, layout, landscape, 3.0) }.getOrElse { message = "Không vẽ được trang ghép: ${it.message}"; null }
        }
    }

    fun save(done: () -> Unit) {
        if (busy || parts.isEmpty() || waiting > 0) return
        busy = true
        viewModelScope.launch {
            try {
                Combine.save(docId, parts, layout, landscape, keep, edit, Bitmaps.processingSide(App.instance).coerceIn(1800, 3508))
                done()
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) {
                vn.t17.smartscan.data.CrashLog.write("combine", e)
                message = "Không ghép được: ${e.message}"
            } finally { busy = false }
        }
    }

    fun split(done: () -> Unit) {
        val id = edit ?: return
        viewModelScope.launch { Combine.split(docId, id); done() }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CombineScreen(docId: String, ids: List<String>, edit: String?, layout: String?, back: () -> Unit) {
    val vm: CombineViewModel = viewModel(key = "combine-$docId-${ids.hashCode()}-$edit") { CombineViewModel(docId, ids, edit, layout) }
    val snack = remember { SnackbarHostState() }
    LaunchedEffect(vm.message) { vm.message?.let { snack.showSnackbar(it); vm.message = null } }
    LaunchedEffect(vm.tooMany) { if (vm.tooMany > 0) snack.showSnackbar("Một trang ghép tối đa ${Collage.MAX_PIECES} bản: bỏ bớt ${vm.tooMany} bản cuối") }
    if (vm.parts.isEmpty()) { LaunchedEffect(Unit) { back() }; return }
    Scaffold(
        contentWindowInsets = Safe.all,
        snackbarHost = { SnackbarHost(snack) },
        topBar = {
            TopAppBar(
                windowInsets = Safe.top,
                title = { Text(if (edit != null) "Sửa trang ghép" else "Ghép ${vm.parts.size} bản vào 1 trang") },
                navigationIcon = { IconButton(back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Quay lại") } },
                actions = {
                    TextButton({ vm.save(back) }, enabled = vm.waiting == 0 && !vm.busy, modifier = Modifier.testTag("combineSave")) {
                        Icon(Icons.Default.Check, null); Text("Lưu", Modifier.padding(start = 4.dp))
                    }
                },
            )
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            // the sheet as it will print
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerHighest).padding(16.dp), contentAlignment = Alignment.Center) {
                val a = if (vm.landscape) (Collage.A4_H / Collage.A4_W).toFloat() else (Collage.A4_W / Collage.A4_H).toFloat()
                Box(Modifier.aspectRatio(a, matchHeightConstraintsFirst = maxWidth / maxHeight > a).shadow(6.dp).background(Color.White)
                    .testTag("combinePreview").semantics { contentDescription = "Trang ghép" }, contentAlignment = Alignment.Center) {
                    val b = vm.preview
                    if (vm.waiting > 0) Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        CircularProgressIndicator()
                        Text("Đang làm sạch các bản scan (còn ${vm.waiting})…", color = Color.DarkGray, modifier = Modifier.padding(top = 12.dp))
                    } else if (b != null) Image(b.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
                    else CircularProgressIndicator()
                }
            }
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Collage.LAYOUTS.forEach { (id, label) ->
                    FilterChip(vm.layout == id, { vm.chooseLayout(id) }, { Text(label) }, Modifier.testTag("layout_$id"))
                }
            }
            Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(!vm.landscape, { vm.chooseLandscape(false) }, { Text("A4 dọc") }, Modifier.testTag("sheetPortrait"))
                FilterChip(vm.landscape, { vm.chooseLandscape(true) }, { Text("A4 ngang") }, Modifier.testTag("sheetLandscape"))
                if (edit == null) Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                    Checkbox(vm.keep, { vm.keep = it }, Modifier.testTag("keepOriginals"))
                    Text("Giữ cả các trang gốc", style = MaterialTheme.typography.bodyMedium)
                }
            }
            if (vm.layout == "card") Text("Thẻ in đúng cỡ thật 85,6 × 54 mm khi xuất PDF khổ A4.", style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp, vertical = 2.dp))
            // the pieces in order; the arrow moves one earlier
            LazyRow(contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.testTag("combinePieces")) {
                items(vm.parts.size, key = { vm.parts[it].id }) { i ->
                    val p = vm.parts[i]
                    Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.surfaceContainerLow) {
                        Row(Modifier.padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
                            Box {
                                FileImage(App.instance.store.file(docId, p.thumb ?: p.source), 200,
                                    Modifier.size(54.dp).clip(RoundedCornerShape(6.dp)).border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(6.dp)), ContentScale.Fit)
                                Text("${i + 1}", color = Color.White, style = MaterialTheme.typography.labelSmall,
                                    modifier = Modifier.align(Alignment.TopStart).padding(2.dp).clip(RoundedCornerShape(50)).background(Color.Black.copy(alpha = .6f)).padding(horizontal = 5.dp))
                            }
                            if (vm.parts.size > 1) IconButton({ vm.moveEarlier(i) }, Modifier.size(36.dp).testTag("movePiece_$i")) { Icon(Icons.Default.ChevronLeft, "Đưa bản ${i + 1} lên trước") }
                        }
                    }
                }
            }
            if (edit != null) OutlinedButton({ vm.split(back) }, Modifier.fillMaxWidth().padding(horizontal = 12.dp).padding(bottom = 8.dp).testTag("combineSplit")) {
                Icon(Icons.AutoMirrored.Filled.CallSplit, null); Text("Tách lại thành ${vm.parts.size} trang riêng", Modifier.padding(start = 8.dp))
            }
        }
    }
    if (vm.busy) BusyDialog("Đang ghép trang", 0, 0)
}
