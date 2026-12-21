package vn.t17.smartscan

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import vn.t17.smartscan.ui.AppNav
import vn.t17.smartscan.ui.theme.T17Theme
import vn.t17.smartscan.ui.theme.isDarkTheme

class MainActivity : ComponentActivity() {
    /** Pictures / PDFs shared to the app or opened with it, waiting to be imported. */
    private var incoming by mutableStateOf<List<Uri>>(emptyList())

    override fun onCreate(savedInstanceState: Bundle?) {
        // edge-to-edge on every Android version (forced from Android 15): the UI pads itself with WindowInsets
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        vn.t17.smartscan.data.CrashLog.write("activity created (restored=${savedInstanceState != null})")
        if (savedInstanceState == null) incoming = urisOf(intent)
        val app = application as App
        setContent {
            val theme by app.settings.theme.state.collectAsStateWithLifecycle()
            val dynamic by app.settings.dynamicColor.state.collectAsStateWithLifecycle()
            val dark = isDarkTheme(theme, isSystemInDarkTheme())
            LaunchedEffect(dark) {
                enableEdgeToEdge(
                    statusBarStyle = if (dark) SystemBarStyle.dark(android.graphics.Color.TRANSPARENT) else SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT),
                    navigationBarStyle = if (dark) SystemBarStyle.dark(android.graphics.Color.TRANSPARENT) else SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT),
                )
            }
            T17Theme(theme, dynamic) {
                AppNav(incoming = incoming, onIncomingHandled = { incoming = emptyList() })
            }
        }
    }

    override fun onDestroy() {
        vn.t17.smartscan.data.CrashLog.write("activity destroyed (finishing=$isFinishing, config change=$isChangingConfigurations)")
        super.onDestroy()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val u = urisOf(intent)
        if (u.isNotEmpty()) incoming = u
    }

    @Suppress("DEPRECATION")
    private fun urisOf(i: Intent?): List<Uri> {
        i ?: return emptyList()
        return when (i.action) {
            Intent.ACTION_SEND -> listOfNotNull(if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableExtra(Intent.EXTRA_STREAM))
            Intent.ACTION_SEND_MULTIPLE -> (if (Build.VERSION.SDK_INT >= 33) i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableArrayListExtra(Intent.EXTRA_STREAM)) ?: emptyList()
            Intent.ACTION_VIEW -> listOfNotNull(i.data)
            else -> emptyList()
        }
    }
}
