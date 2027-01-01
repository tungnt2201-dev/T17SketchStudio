package vn.t17.smartscan.ui.screens

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.IosShare
import androidx.compose.material.icons.filled.Save
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import vn.t17.scan.export.ExportFormat
import vn.t17.scan.export.Exporter

/** ACTION_CREATE_DOCUMENT with the MIME type chosen at launch time (the stock contract fixes it). */
class CreateFile : ActivityResultContract<Pair<String, String>, Uri?>() {
    override fun createIntent(context: Context, input: Pair<String, String>) = Intent(Intent.ACTION_CREATE_DOCUMENT)
        .addCategory(Intent.CATEGORY_OPENABLE).setType(input.second).putExtra(Intent.EXTRA_TITLE, input.first)
    override fun parseResult(resultCode: Int, intent: Intent?): Uri? = if (resultCode == Activity.RESULT_OK) intent?.data else null
}

/**
 * Export of a document (or the selected pages): format, file name, then save with the system file
 * picker (any folder, SD card, Drive...) or share. Several JPG / PNG pages go into a picked folder.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ExportSheet(vm: DocumentViewModel, docName: String, selectedCount: Int, ids: Set<String>?, onDismiss: () -> Unit, startShare: (Intent) -> Unit) {
    val ctx = LocalContext.current
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var format by rememberSaveable { mutableStateOf(ExportFormat.SEARCHABLE_PDF) }
    var name by rememberSaveable { mutableStateOf(Exporter.safeName(docName)) }
    val pages = remember(ids) { vm.exportPages(ids) }
    val total = vm.doc.value?.pages?.count { ids == null || it.id in ids } ?: 0
    val noOcr = pages.count { it.ocr == null }
    val fileName = Exporter.safeName(name)
    val toast = { s: String -> Toast.makeText(ctx, s, Toast.LENGTH_SHORT).show() }
    val createFile = rememberLauncherForActivityResult(CreateFile()) { uri ->
        if (uri != null) vm.exportTo(uri, format, ids, fileName) { toast(it); onDismiss() }
    }
    val pickFolder = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { tree ->
        if (tree != null) vm.exportToFolder(tree, format, ids, fileName) { toast(it); onDismiss() }
    }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).navigationBarsPadding().padding(bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(if (selectedCount > 0) "Xuất $selectedCount trang đã chọn" else "Xuất tài liệu ($total trang)", style = MaterialTheme.typography.titleLarge)
            if (pages.size < total) Text("${total - pages.size} trang chưa làm sạch xong sẽ không có trong tệp.", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            ExportFormat.entries.forEach { f ->
                Row(Modifier.fillMaxWidth().selectable(f == format, role = Role.RadioButton) { format = f }.padding(vertical = 4.dp).testTag("fmt_" + f.name),
                    verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(f == format, null)
                    Column(Modifier.padding(start = 8.dp)) {
                        Text(f.label)
                        val hint = when (f) {
                            ExportFormat.SEARCHABLE_PDF -> if (noOcr > 0) "$noOcr trang chưa OCR: lớp chữ của các trang đó sẽ trống" else "Tìm, chọn và sao chép được chữ trong PDF"
                            ExportFormat.TXT -> if (noOcr > 0) "$noOcr trang chưa OCR: app sẽ đọc chữ trước" else "Chữ nhận dạng của các trang, theo thứ tự"
                            ExportFormat.DOCX -> (if (noOcr > 0) "$noOcr trang chưa OCR: app sẽ đọc chữ trước. " else "") + "Mở và sửa bằng Word; bảng có kẻ ô thành bảng Word"
                            ExportFormat.XLSX -> (if (noOcr > 0) "$noOcr trang chưa OCR: app sẽ đọc chữ trước. " else "") + "Mỗi trang một sheet; ô trong bảng thành ô Excel, số thành số"
                            ExportFormat.JPG, ExportFormat.PNG -> if (pages.size > 1) "Mỗi trang một ảnh, lưu vào thư mục bạn chọn" else "Một ảnh"
                            ExportFormat.PDF -> "Chỉ có ảnh trang, nhẹ và tương thích mọi nơi"
                        }
                        Text(hint, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            OutlinedTextField(name, { name = it }, label = { Text("Tên tệp") }, singleLine = true, modifier = Modifier.fillMaxWidth().testTag("exportName"),
                suffix = { Text(if (format.multiFile && pages.size > 1) "_001.${format.ext}" else ".${format.ext}") })
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedButton(onClick = { vm.share(format, ids, fileName, startShare) }, Modifier.weight(1f).testTag("exportShare"), enabled = pages.isNotEmpty()) {
                    Icon(Icons.Default.IosShare, null); Text("Chia sẻ", Modifier.padding(start = 8.dp))
                }
                Button(onClick = {
                    if (format.multiFile && pages.size > 1) pickFolder.launch(null) else createFile.launch("$fileName.${format.ext}" to format.mime)
                }, Modifier.weight(1f).testTag("exportSave"), enabled = pages.isNotEmpty()) {
                    Icon(if (format.multiFile && pages.size > 1) Icons.Default.FolderOpen else Icons.Default.Save, null)
                    Text(if (format.multiFile && pages.size > 1) "Chọn thư mục" else "Lưu vào…", Modifier.padding(start = 8.dp))
                }
            }
        }
    }
}
