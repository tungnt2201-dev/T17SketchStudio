package vn.t17.smartscan.ui

import android.net.Uri
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import kotlinx.coroutines.launch
import vn.t17.scan.export.Exporter
import vn.t17.smartscan.App
import vn.t17.smartscan.ui.screens.CameraScreen
import vn.t17.smartscan.ui.screens.DocumentScreen
import vn.t17.smartscan.ui.screens.LibraryScreen
import vn.t17.smartscan.ui.screens.OcrScreen
import vn.t17.smartscan.ui.screens.PageEditScreen
import vn.t17.smartscan.ui.screens.PdfToolsScreen
import vn.t17.smartscan.ui.screens.PdfToolsViewModel
import vn.t17.smartscan.ui.screens.SettingsScreen

object Routes {
    const val LIBRARY = "library"
    const val SETTINGS = "settings"
    const val PDF = "pdf"
    fun camera(docId: String?) = "camera?doc=" + (docId ?: "")
    fun doc(id: String) = "doc/$id"
    fun page(docId: String, pageId: String) = "page/$docId/$pageId"
    fun ocr(docId: String, pageId: String) = "ocr/$docId/$pageId"
}

@Composable
fun AppNav(incoming: List<Uri>, onIncomingHandled: () -> Unit) {
    val nav = rememberNavController()
    val scope = rememberCoroutineScope()
    val app = App.instance
    if (incoming.isNotEmpty()) {
        val pdfs = incoming.filter { (app.contentResolver.getType(it) ?: "") == "application/pdf" || (app.store.displayName(it) ?: "").lowercase().endsWith(".pdf") }
        AlertDialog(
            onDismissRequest = onIncomingHandled,
            title = { Text("Mở ${incoming.size} tệp") },
            text = { Text(if (pdfs.isNotEmpty()) "Đưa vào thư viện để làm sạch và OCR, hoặc mở PDF trong Công cụ PDF để sắp xếp, tách, gộp trang (giữ nguyên chất lượng)." else "Đưa ảnh vào thư viện thành một tài liệu mới để làm sạch và OCR.") },
            confirmButton = {
                TextButton(onClick = {
                    val list = incoming
                    onIncomingHandled()
                    scope.launch {
                        val d = app.store.create(Exporter.defaultName("Tài liệu"))
                        nav.navigate(Routes.doc(d.id))
                        runCatching { app.store.import(d.id, list) }
                    }
                }) { Text("Vào thư viện") }
            },
            dismissButton = {
                if (pdfs.isNotEmpty()) TextButton(onClick = { PdfToolsViewModel.pending = pdfs; onIncomingHandled(); nav.navigate(Routes.PDF) }) { Text("Công cụ PDF") }
                else TextButton(onClick = onIncomingHandled) { Text("Hủy") }
            },
        )
    }
    NavHost(nav, startDestination = Routes.LIBRARY) {
        composable(Routes.LIBRARY) {
            LibraryScreen(
                openDoc = { nav.navigate(Routes.doc(it)) },
                openCamera = { nav.navigate(Routes.camera(null)) },
                openPdfTools = { nav.navigate(Routes.PDF) },
                openSettings = { nav.navigate(Routes.SETTINGS) },
            )
        }
        composable(Routes.SETTINGS) { SettingsScreen(back = { nav.popBackStack() }) }
        composable(Routes.PDF) {
            PdfToolsScreen(back = { nav.popBackStack() }, openDoc = { id -> nav.navigate(Routes.doc(id)) { popUpTo(Routes.LIBRARY) } })
        }
        composable("camera?doc={doc}", arguments = listOf(navArgument("doc") { type = NavType.StringType; defaultValue = "" })) { e ->
            val docId = e.arguments?.getString("doc").orEmpty().ifEmpty { null }
            CameraScreen(docId = docId, back = { nav.popBackStack() }, done = { id ->
                if (docId != null) nav.popBackStack() else nav.navigate(Routes.doc(id)) { popUpTo(Routes.LIBRARY) }
            })
        }
        composable("doc/{id}") { e ->
            val id = e.arguments?.getString("id")!!
            DocumentScreen(docId = id, back = { nav.popBackStack() }, openPage = { p -> nav.navigate(Routes.page(id, p)) },
                openOcr = { p -> nav.navigate(Routes.ocr(id, p)) }, openCamera = { nav.navigate(Routes.camera(id)) })
        }
        composable("page/{doc}/{page}") { e ->
            PageEditScreen(docId = e.arguments?.getString("doc")!!, pageId = e.arguments?.getString("page")!!, back = { nav.popBackStack() },
                openOcr = { d, p -> nav.navigate(Routes.ocr(d, p)) })
        }
        composable("ocr/{doc}/{page}") { e ->
            OcrScreen(docId = e.arguments?.getString("doc")!!, pageId = e.arguments?.getString("page")!!, back = { nav.popBackStack() })
        }
    }
}
