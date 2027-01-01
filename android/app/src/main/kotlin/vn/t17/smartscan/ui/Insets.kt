package vn.t17.smartscan.ui

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.runtime.Composable

/**
 * Insets for bars and screen content: system bars AND the camera cut-out (on tablets in landscape or
 * with a corner cut-out the cut-out is taller than the status bar; plain systemBars would let it cover buttons).
 */
object Safe {
    val top: WindowInsets @Composable get() = WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)
    val bottom: WindowInsets @Composable get() = WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)
    val all: WindowInsets @Composable get() = WindowInsets.safeDrawing
}
