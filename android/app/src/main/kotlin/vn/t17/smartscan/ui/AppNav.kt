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
import vn.t17.smartscan.ui.screens.CombineScreen
import vn.t17.smartscan.ui.screens.DocumentScreen
import vn.t17.smartscan.ui.screens.LibraryScreen
import vn.t17.smartscan.ui.screens.OcrScreen
import vn.t17.smartscan.ui.screens.PageEditScreen
import vn.t17.smartscan.ui.screens.PdfToolsScreen
import vn.t17.smartscan.ui.screens.PdfToolsViewModel
import vn.t17.smartscan.ui.screens.ReviewScreen
import vn.t17.smartscan.ui.screens.SettingsScreen

object Routes {
    const val LIBRARY = "library"
    const val SETTINGS = "settings"
    const val PDF = "pdf"
    fun camera(docId: String?, replace: String? = null, card: Boolean = false) = "camera?doc=" + (docId ?: "") + "&replace=" + (replace ?: "") + "&card=$card"
    /** several scans on one sheet: new from [pages], or [edit] an existing sheet */
    fun combine(docId: String, pages: List<String>, edit: String? = null, layout: String? = null) =
        "combine/$docId?pages=" + pages.joinToString(",") + "&edit=" + (edit ?: "") + "&layout=" + (layout ?: "")
    fun doc(id: String) = "doc/$id"
    fun page(docId: String, pageId: String) = "page/$docId/$pageId"
    fun ocr(docId: String, pageId: String) = "ocr/$docId/$pageId"
    /** Smart Cut review of new pages: corners first, then the filter, page after page */
    fun review(docId: String, pages: List<String>, fresh: Boolean = true, start: Int = 0) =
        "review/$docId?pages=" + pages.joinToString(",") + "&fresh=$fresh&start=$start"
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
                        runCatching { app.store.import(d.id, list) }
                        vn.t17.smartscan.data.Review.queueNew(d.id, emptySet(), fromPhone = true)
                        nav.navigate(Routes.doc(d.id))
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
                openCardCamera = { nav.navigate(Routes.camera(null, card = true)) },
                openPdfTools = { nav.navigate(Routes.PDF) },
                openSettings = { nav.navigate(Routes.SETTINGS) },
            )
        }
        composable(Routes.SETTINGS) { SettingsScreen(back = { nav.popBackStack() }) }
        composable(Routes.PDF) {
            PdfToolsScreen(back = { nav.popBackStack() }, openDoc = { id -> nav.navigate(Routes.doc(id)) { popUpTo(Routes.LIBRARY) } })
        }
        composable("camera?doc={doc}&replace={replace}&card={card}", arguments = listOf(
            navArgument("doc") { type = NavType.StringType; defaultValue = "" },
            navArgument("replace") { type = NavType.StringType; defaultValue = "" },
            navArgument("card") { type = NavType.BoolType; defaultValue = false },
        )) { e ->
            val docId = e.arguments?.getString("doc").orEmpty().ifEmpty { null }
            val replace = e.arguments?.getString("replace").orEmpty().ifEmpty { null }
            CameraScreen(docId = docId, replacePage = replace, card = e.arguments?.getBoolean("card") ?: false, back = { vn.t17.smartscan.data.CrashLog.write("camera: back"); nav.popBackStack() }, done = { id ->
                if (docId != null) nav.popBackStack() else nav.navigate(Routes.doc(id)) { popUpTo(Routes.LIBRARY) }
            })
        }
        composable("doc/{id}") { e ->
            val id = e.arguments?.getString("id")!!
            DocumentScreen(docId = id, back = { nav.popBackStack() }, openPage = { p -> nav.navigate(Routes.page(id, p)) },
                openReview = { ids, fresh, start -> nav.navigate(Routes.review(id, ids, fresh, start)) },
                openOcr = { p -> nav.navigate(Routes.ocr(id, p)) }, openCamera = { nav.navigate(Routes.camera(id)) },
                openCardCamera = { nav.navigate(Routes.camera(id, card = true)) },
                openCombine = { ids, edit, layout -> nav.navigate(Routes.combine(id, ids, edit, layout)) })
        }
        composable("page/{doc}/{page}") { e ->
            PageEditScreen(docId = e.arguments?.getString("doc")!!, pageId = e.arguments?.getString("page")!!, back = { nav.popBackStack() },
                openOcr = { d, p -> nav.navigate(Routes.ocr(d, p)) })
        }
        composable("review/{doc}?pages={pages}&fresh={fresh}&start={start}", arguments = listOf(
            navArgument("pages") { type = NavType.StringType; defaultValue = "" },
            navArgument("fresh") { type = NavType.BoolType; defaultValue = true },
            navArgument("start") { type = NavType.IntType; defaultValue = 0 },
        )) { e ->
            val docId = e.arguments?.getString("doc")!!
            val ids = e.arguments?.getString("pages").orEmpty().split(',').filter { it.isNotEmpty() }
            if (ids.isEmpty()) { androidx.compose.runtime.LaunchedEffect(Unit) { nav.popBackStack() }; return@composable }
            ReviewScreen(docId = docId, ids = ids, fresh = e.arguments?.getBoolean("fresh") ?: true, start = e.arguments?.getInt("start") ?: 0,
                back = { nav.popBackStack() },
                retake = { p -> nav.navigate(Routes.camera(docId, p)) },
                addPages = { nav.navigate(Routes.camera(docId)) },
                openOcr = { p -> nav.navigate(Routes.ocr(docId, p)) })
        }
        composable("combine/{doc}?pages={pages}&edit={edit}&layout={layout}", arguments = listOf(
            navArgument("pages") { type = NavType.StringType; defaultValue = "" },
            navArgument("edit") { type = NavType.StringType; defaultValue = "" },
            navArgument("layout") { type = NavType.StringType; defaultValue = "" },
        )) { e ->
            CombineScreen(docId = e.arguments?.getString("doc")!!, ids = e.arguments?.getString("pages").orEmpty().split(',').filter { it.isNotEmpty() },
                edit = e.arguments?.getString("edit").orEmpty().ifEmpty { null }, layout = e.arguments?.getString("layout").orEmpty().ifEmpty { null },
                back = { nav.popBackStack() })
        }
        composable("ocr/{doc}/{page}") { e ->
            OcrScreen(docId = e.arguments?.getString("doc")!!, pageId = e.arguments?.getString("page")!!, back = { nav.popBackStack() })
        }
    }
}
