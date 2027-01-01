package vn.t17.smartscan.ui

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.IntSize

/**
 * Zoom of a picture on screen: 1-6x, moved by [ox]/[oy] (screen px), around the centre of the view.
 * [toContent] / [toScreen] convert between the screen and the unzoomed picture.
 */
@Stable
class ZoomState {
    var scale by mutableFloatStateOf(1f)
    var ox by mutableFloatStateOf(0f)
    var oy by mutableFloatStateOf(0f)
    var size = IntSize.Zero
    val zoomed get() = scale > 1.02f

    fun reset() { scale = 1f; ox = 0f; oy = 0f }

    private fun clamp() {
        val w = size.width.toFloat(); val h = size.height.toFloat()
        ox = ox.coerceIn(-w * (scale - 1) / 2, w * (scale - 1) / 2); oy = oy.coerceIn(-h * (scale - 1) / 2, h * (scale - 1) / 2)
        if (scale <= 1.001f) { scale = 1f; ox = 0f; oy = 0f }
    }

    /** Zoom by [z] keeping the picture point under [at] (screen) where it is, then move by [pan]. */
    fun apply(z: Float, at: Offset, pan: Offset) {
        val c = toContent(at)
        scale = (scale * z).coerceIn(1f, 6f)
        val s = toScreen(c)
        ox += at.x - s.x + pan.x; oy += at.y - s.y + pan.y
        clamp()
    }

    /** Double tap: zoom in 2.5x at the tap, or back to the whole picture. */
    fun toggle(at: Offset) = if (zoomed) reset() else apply(2.5f, at, Offset.Zero)

    fun toContent(p: Offset): Offset {
        val cx = size.width / 2f; val cy = size.height / 2f
        return Offset((p.x - cx - ox) / scale + cx, (p.y - cy - oy) / scale + cy)
    }

    fun toScreen(p: Offset): Offset {
        val cx = size.width / 2f; val cy = size.height / 2f
        return Offset((p.x - cx) * scale + cx + ox, (p.y - cy) * scale + cy + oy)
    }
}

/** The picture inside: drawn zoomed. */
fun Modifier.zoomed(z: ZoomState) = this.graphicsLayer { scaleX = z.scale; scaleY = z.scale; translationX = z.ox; translationY = z.oy }

/**
 * Two fingers zoom and move; when zoomed in, one finger moves the picture too (so a swipe to the next page
 * only works at 1x); double tap zooms in / out. Events it uses are consumed.
 */
fun Modifier.zoomGestures(z: ZoomState, oneFingerPan: Boolean = true) = this
    .pointerInput(z) {
        var lastUp = 0L; var lastPos = Offset.Zero
        awaitEachGesture {
            z.size = size
            val down = awaitFirstDown(requireUnconsumed = false)
            val t0 = down.uptimeMillis; var now = t0; var moved = down.isConsumed; var multi = false
            do {
                val ev = awaitPointerEvent(PointerEventPass.Initial)
                now = ev.changes.first().uptimeMillis
                val n = ev.changes.count { it.pressed }
                // a corner being dragged (or another handler) took this finger
                if (n == 1 && ev.changes.any { it.isConsumed }) { moved = true; continue }
                if (n >= 2) {
                    multi = true
                    z.apply(ev.calculateZoom(), ev.calculateCentroid(useCurrent = true), ev.calculatePan())
                    ev.changes.forEach { it.consume() }
                } else if (n == 1 && z.zoomed && oneFingerPan && !multi) {
                    val p = ev.calculatePan()
                    if (moved || p.getDistance() > 0f) {
                        val ch = ev.changes.first { it.pressed }
                        if (moved || (ch.position - down.position).getDistance() > viewConfiguration.touchSlop) {
                            moved = true
                            z.apply(1f, ch.position, p)
                            ev.changes.forEach { it.consume() }
                        }
                    }
                } else if (n == 1) {
                    val ch = ev.changes.first { it.pressed }
                    if ((ch.position - down.position).getDistance() > viewConfiguration.touchSlop) moved = true
                }
            } while (ev.changes.any { it.pressed })
            // a quick tap: double tap when the previous one was just before, at about the same place
            if (!moved && !multi && now - t0 < 400) {
                if (now - lastUp < 450 && (down.position - lastPos).getDistance() < viewConfiguration.touchSlop * 3) { z.toggle(down.position); lastUp = 0L }
                else { lastUp = now; lastPos = down.position }
            } else lastUp = 0L
        }
    }
