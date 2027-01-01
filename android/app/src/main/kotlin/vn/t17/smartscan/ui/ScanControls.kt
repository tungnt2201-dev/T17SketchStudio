package vn.t17.smartscan.ui

import android.graphics.Bitmap
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.RestartAlt
import androidx.compose.material.icons.filled.ZoomOut
import androidx.compose.material3.AssistChip
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import vn.t17.scan.core.Pt
import vn.t17.scan.core.ScanParams
import vn.t17.scan.enhance.Bitmaps
import java.io.File
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.roundToInt

/** Short names of the cleaning modes for the filter strip. */
val MODE_SHORT = mapOf(
    "original" to "Gốc", "document" to "Tài liệu", "handwriting" to "Viết tay", "sketch" to "Bản vẽ",
    "bw" to "Đen trắng", "blueprint" to "Blueprint", "preserve" to "Giữ mực",
    "magic" to "Màu rực", "enhance" to "Tăng cường", "gray" to "Xám", "noshadow" to "Xóa bóng", "eco" to "Tiết kiệm mực",
)

/**
 * The original photo with the page outline (Smart Cut): drag a corner to move it, with a magnifier of the
 * corner being moved shown away from the finger. Two fingers (or a double tap) zoom into the photo to place a
 * corner exactly; zoomed in, one finger off the corners moves the photo.
 */
@Composable
fun CornerEditor(source: File?, corners: List<Pt>, onDrag: (Int, Double, Double) -> Unit, onDragEnd: () -> Unit, modifier: Modifier = Modifier) {
    val bmp by produceState<Bitmap?>(null, source, source?.lastModified()) { value = source?.let { withContext(Dispatchers.IO) { runCatching { Bitmaps.decode(it, if (Runtime.getRuntime().maxMemory() >= 256L shl 20) 2400 else 1600) }.getOrNull() } } }
    val b = bmp ?: run { Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }; return }
    val img = remember(b) { b.asImageBitmap() }
    val grab = with(LocalDensity.current) { 44.dp.toPx() }
    val primary = MaterialTheme.colorScheme.primary
    val zoom = remember(source) { ZoomState() }
    BoxWithConstraints(modifier.fillMaxSize().clipToBounds(), contentAlignment = Alignment.Center) {
        val bw = constraints.maxWidth.toFloat(); val bh = constraints.maxHeight.toFloat()
        val s = min(bw / b.width, bh / b.height)
        val iw = b.width * s; val ih = b.height * s
        val ox = (bw - iw) / 2; val oy = (bh - ih) / 2
        var active by remember { mutableIntStateOf(-1) }
        var finger by remember { mutableStateOf(Offset.Zero) }
        Image(img, "Ảnh gốc", Modifier.fillMaxSize().zoomed(zoom), contentScale = ContentScale.Fit)
        Canvas(Modifier.fillMaxSize().testTag("cropCanvas")
            .pointerInput(b, corners.size) {
                // one finger on a corner moves the corner (zoom gestures below see it consumed)
                awaitEachGesture {
                    zoom.size = size
                    val down = awaitFirstDown(requireUnconsumed = false)
                    var best = -1; var bd = grab
                    corners.forEachIndexed { i, p ->
                        val d = (zoom.toScreen(Offset(ox + p[0].toFloat() * iw, oy + p[1].toFloat() * ih)) - down.position).getDistance()
                        if (d < bd) { bd = d; best = i }
                    }
                    if (best < 0) return@awaitEachGesture
                    active = best; finger = down.position
                    down.consume()
                    while (true) {
                        val ev = awaitPointerEvent(PointerEventPass.Initial)
                        if (ev.changes.count { it.pressed } >= 2) break
                        val ch = ev.changes.firstOrNull { it.id == down.id } ?: break
                        if (!ch.pressed) break
                        ch.consume()
                        finger = ch.position
                        val c = zoom.toContent(ch.position)
                        onDrag(active, ((c.x - ox) / iw).toDouble(), ((c.y - oy) / ih).toDouble())
                    }
                    active = -1
                    onDragEnd()
                }
            }
            .zoomGestures(zoom)) {
            // outline and handles: in screen space, so they keep their size when zoomed
            val q = corners.map { zoom.toScreen(Offset(ox + it[0].toFloat() * iw, oy + it[1].toFloat() * ih)) }
            val frame = androidx.compose.ui.geometry.Rect(zoom.toScreen(Offset(ox, oy)), zoom.toScreen(Offset(ox + iw, oy + ih)))
            val outline = Path().apply { moveTo(q[0].x, q[0].y); q.drop(1).forEach { lineTo(it.x, it.y) }; this.close() }
            val shade = Path().apply { addRect(frame); addPath(outline); fillType = androidx.compose.ui.graphics.PathFillType.EvenOdd }
            drawPath(shade, Color.Black.copy(alpha = .45f))
            drawPath(outline, primary, style = Stroke(width = 3.dp.toPx()))
            q.forEachIndexed { i, p ->
                drawCircle(Color.White, radius = if (i == active) 16.dp.toPx() else 12.dp.toPx(), center = p)
                drawCircle(primary, radius = if (i == active) 16.dp.toPx() else 12.dp.toPx(), center = p, style = Stroke(3.dp.toPx()))
            }
            if (active >= 0) {
                val p = q[active]
                val r = 56.dp.toPx(); val mag = 3f
                val c = Offset(if (finger.x < size.width / 2) size.width - r - 8.dp.toPx() else r + 8.dp.toPx(), r + 8.dp.toPx())
                val circle = Path().apply { addOval(androidx.compose.ui.geometry.Rect(c, r)) }
                drawContext.canvas.save()
                drawContext.canvas.clipPath(circle)
                drawRect(Color.Black, c - Offset(r, r), androidx.compose.ui.geometry.Size(2 * r, 2 * r))
                val pc = zoom.toContent(p)
                val srcX = (pc.x - ox) / s; val srcY = (pc.y - oy) / s
                val half = r / (s * zoom.scale * mag)
                drawImage(img,
                    srcOffset = androidx.compose.ui.unit.IntOffset((srcX - half).roundToInt().coerceIn(0, b.width - 1), (srcY - half).roundToInt().coerceIn(0, b.height - 1)),
                    srcSize = androidx.compose.ui.unit.IntSize((2 * half).roundToInt().coerceAtLeast(1).coerceAtMost(b.width), (2 * half).roundToInt().coerceAtLeast(1).coerceAtMost(b.height)),
                    dstOffset = androidx.compose.ui.unit.IntOffset((c.x - r).roundToInt(), (c.y - r).roundToInt()),
                    dstSize = androidx.compose.ui.unit.IntSize((2 * r).roundToInt(), (2 * r).roundToInt()))
                drawContext.canvas.restore()
                drawCircle(primary, r, c, style = Stroke(2.dp.toPx()))
                drawLine(primary, c - Offset(10.dp.toPx(), 0f), c + Offset(10.dp.toPx(), 0f), 1.5f.dp.toPx())
                drawLine(primary, c - Offset(0f, 10.dp.toPx()), c + Offset(0f, 10.dp.toPx()), 1.5f.dp.toPx())
            }
        }
        if (zoom.zoomed) AssistChip(onClick = zoom::reset, label = { Text("${(zoom.scale * 10).roundToInt() / 10f}x · Thu nhỏ") },
            leadingIcon = { Icon(Icons.Default.ZoomOut, null) }, modifier = Modifier.align(Alignment.BottomCenter).padding(6.dp).testTag("cropZoomReset"))
    }
}

/** Colour choice and the fine-tuning sliders of a cleaning mode. */
@Composable
fun ParamControls(p: ScanParams, set: (ScanParams, Boolean) -> Unit, reset: () -> Unit) {
    if (p.colour == "none") return
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        listOf("colour" to "Màu", "gray" to "Xám", "bw" to "Đen trắng", "blueprint" to "Blueprint").forEach { (k, t) ->
            FilterChip(p.colour == k, { set(p.copy(colour = k), true) }, { Text(t) })
        }
        Box(Modifier.width(8.dp))
        AssistChip(onClick = reset, label = { Text("Mặc định") }, leadingIcon = { Icon(Icons.Default.RestartAlt, null) })
    }
    Tune("Khử bóng, cân sáng", p.flatten, 0.0..1.2) { v, d -> set(p.copy(flatten = v), d) }
    Tune("Làm phẳng nếp gấp", p.crease, 0.0..1.0) { v, d -> set(p.copy(crease = v), d) }
    Tune("Làm trắng nền, xóa vết bẩn", p.clean, 0.0..1.0) { v, d -> set(p.copy(clean = v), d) }
    Tune("Khử nhiễu", p.denoise, 0.0..1.0) { v, d -> set(p.copy(denoise = v), d) }
    Tune("Xóa đốm nhỏ", p.despeckle, 0.0..1.0) { v, d -> set(p.copy(despeckle = v), d) }
    Tune("Đậm nét chữ", p.boost, 0.0..1.0) { v, d -> set(p.copy(boost = v), d) }
    Tune("Sắc nét", p.sharpen, 0.0..1.0) { v, d -> set(p.copy(sharpen = v), d) }
    if (p.colour == "colour") Tune("Độ đậm màu mực", p.sat, 0.0..1.6) { v, d -> set(p.copy(sat = v), d) }
    if (p.colour == "bw") Tune("Ngưỡng đen trắng", p.threshold, 0.0..1.0) { v, d -> set(p.copy(threshold = v), d) }
    Text("Dòng kẻ / ô ly / lưới của giấy", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 6.dp))
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        listOf("auto" to "Tự nhận biết", "on" to "Luôn xóa", "off" to "Giữ lại").forEach { (k, t) -> FilterChip(p.pattern == k, { set(p.copy(pattern = k), true) }, { Text(t) }) }
    }
    if (p.pattern != "off") Tune("Mức xóa dòng kẻ", p.patternStrength, 0.0..1.0) { v, d -> set(p.copy(patternStrength = v), d) }
}

@Composable
private fun Tune(label: String, value: Double, range: ClosedFloatingPointRange<Double>, set: (Double, Boolean) -> Unit) {
    var cur by remember(value) { mutableStateOf(value) }
    Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        Text("${(cur * 100).roundToInt()}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    Slider(cur.toFloat(), { cur = it.toDouble(); if (abs(it - value) > .005) set(it.toDouble(), false) },
        valueRange = range.start.toFloat()..range.endInclusive.toFloat(), onValueChangeFinished = { set(cur, true) })
}
