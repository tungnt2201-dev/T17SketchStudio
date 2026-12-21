package vn.t17.scan.ocr

import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.zip.ZipInputStream

/** One file of a downloadable model pack (pinned URL + SHA-256, never trusted without the hash). */
class PackFile(val name: String, val role: String, val url: String, val sha256: String, val size: Long)

class CatalogPack(
    val id: String, val name: String, val version: String, val description: String, val license: String,
    val files: List<PackFile>,
) { val size get() = files.sumOf { it.size } }

/** An installed VietOCR-type model pack. personal = licence allows personal / internal use only. */
class InstalledPack(val id: String, val name: String, val version: String, val license: String, val personal: Boolean, val dir: File) {
    val encoder get() = File(dir, "encoder.onnx")
    val decoder get() = File(dir, "decoder.onnx")
    val vocab get() = File(dir, "vocab.json")
    val size get() = (dir.listFiles() ?: emptyArray()).sumOf { it.length() }
}

class PackException(message: String) : Exception(message)

/**
 * OCR model packs: big models are not inside the APK. They are downloaded once from the project's
 * model-packs branch (commit-pinned, SHA-256 checked) or imported from a .t17model file of T17 Sketch Studio.
 */
class ModelPacks(private val root: File) {
    companion object {
        /** model-packs branch of T17 Sketch Studio, pinned to a commit: a file there is never replaced. */
        const val GH = "https://raw.githubusercontent.com/tungnt2201-dev/T17SketchStudio/f68e077972c80edfd697a0d0dd9aba58b062354e/"
        val CATALOG = listOf(
            CatalogPack(
                "t17.handwriting-vi", "VietOCR tiếng Việt (chữ viết tay + chữ in)", "1.0.0",
                "Đọc từng dòng chữ tiếng Việt có dấu, cả viết tay. Khoảng 40 MB, tải một lần, chạy offline.",
                "Apache-2.0 (VietOCR, pbcquoc/vietocr)",
                listOf(
                    PackFile("vietocr_vgg_transformer_enc.w8.onnx", "encoder", GH + "handwriting-vi/1.0.0/vietocr_vgg_transformer_enc.w8.onnx", "9a6e6361dec608d75f6141714368ee014246720ebbf2a70a824762acd408ae59", 29366394),
                    PackFile("vietocr_vgg_transformer_dec.w8.onnx", "decoder", GH + "handwriting-vi/1.0.0/vietocr_vgg_transformer_dec.w8.onnx", "e20006f9ff3446e595e35669c9d3c3bfee2831660a216bcda87bca9914570a61", 11115180),
                    PackFile("vocab.json", "vocab", GH + "handwriting-vi/1.0.0/vocab.json", "e1f16fc4561b11487b6d131a8f780cbdb571d6b63e9be3be87697e77488a3d5b", 762),
                ),
            ),
        )
        private val OPEN = Regex("apache|\\bmit\\b|bsd|cc[- ]by(?![- ]nc)|mpl|cc0", RegexOption.IGNORE_CASE)
        private val PERSONAL = Regex("personal|internal|do not redistribute|cá nhân|nội bộ|không phát hành", RegexOption.IGNORE_CASE)

        fun sha256(f: File): String = f.inputStream().use { sha256(it) }
        fun sha256(input: InputStream): String {
            val md = MessageDigest.getInstance("SHA-256")
            val buf = ByteArray(1 shl 16)
            while (true) { val n = input.read(buf); if (n < 0) break; md.update(buf, 0, n) }
            return md.digest().joinToString("") { "%02x".format(it) }
        }
    }

    private val packsDir get() = File(root, "packs").apply { mkdirs() }

    fun installed(): List<InstalledPack> = (packsDir.listFiles() ?: emptyArray()).filter { File(it, "pack.json").isFile }.mapNotNull { d ->
        runCatching {
            val o = JSONObject(File(d, "pack.json").readText())
            InstalledPack(o.getString("id"), o.getString("name"), o.getString("version"), o.optString("license"), o.optBoolean("personal"), d)
        }.getOrNull()
    }.filter { it.encoder.isFile && it.decoder.isFile && it.vocab.isFile }.sortedBy { if (it.id == "t17.handwriting-vi") 0 else 1 }

    fun remove(p: InstalledPack) { p.dir.deleteRecursively() }

    private fun writeMeta(dir: File, id: String, name: String, version: String, license: String, personal: Boolean) {
        File(dir, "pack.json").writeText(JSONObject().put("id", id).put("name", name).put("version", version).put("license", license).put("personal", personal).toString(1))
    }

    private fun roleFile(dir: File, role: String) = File(dir, when (role) { "encoder" -> "encoder.onnx"; "decoder" -> "decoder.onnx"; else -> "vocab.json" })

    /** Downloads and verifies a catalog pack. progress(done, total) in bytes; cancelled() stops it. */
    fun download(p: CatalogPack, progress: (Long, Long) -> Unit = { _, _ -> }, cancelled: () -> Boolean = { false }): InstalledPack {
        val tmp = File(packsDir, ".tmp-" + p.id).apply { deleteRecursively(); mkdirs() }
        var done = 0L
        try {
            for (f in p.files) {
                val out = roleFile(tmp, f.role)
                val c = URL(f.url).openConnection() as HttpURLConnection
                c.connectTimeout = 20000; c.readTimeout = 30000
                try {
                    if (c.responseCode != 200) throw PackException("Máy chủ trả về ${c.responseCode} cho ${f.name}")
                    val md = MessageDigest.getInstance("SHA-256")
                    c.inputStream.use { inp ->
                        out.outputStream().use { o ->
                            val buf = ByteArray(1 shl 16)
                            while (true) {
                                if (cancelled()) throw PackException("Đã hủy tải")
                                val n = inp.read(buf)
                                if (n < 0) break
                                o.write(buf, 0, n); md.update(buf, 0, n)
                                done += n
                                progress(done, p.size)
                            }
                        }
                    }
                    val h = md.digest().joinToString("") { "%02x".format(it) }
                    if (h != f.sha256) throw PackException("Sai mã kiểm tra SHA-256 của ${f.name}: tệp tải về bị hỏng")
                } finally { c.disconnect() }
            }
            writeMeta(tmp, p.id, p.name, p.version, p.license, false)
            val dest = File(packsDir, p.id)
            dest.deleteRecursively()
            if (!tmp.renameTo(dest)) throw PackException("Không ghi được gói mô hình")
            return installed().first { it.id == p.id }
        } finally { tmp.deleteRecursively() }
    }

    /**
     * Imports a .t17model (zip: manifest.json, files/<encoder>.onnx, files/<decoder>.onnx, files/vocab.json) of
     * a VietOCR-type model. The SHA-256 listed in the manifest is checked for every file it names.
     */
    fun importT17Model(input: InputStream): InstalledPack {
        val tmp = File(packsDir, ".tmp-import").apply { deleteRecursively(); mkdirs() }
        try {
            var manifest: JSONObject? = null
            val got = HashMap<String, File>()
            ZipInputStream(input.buffered()).use { z ->
                while (true) {
                    val e = z.nextEntry ?: break
                    if (e.isDirectory) continue
                    val name = e.name.substringAfterLast('/')
                    if (e.name.contains("..")) continue
                    when {
                        name == "manifest.json" -> manifest = JSONObject(z.readBytes().toString(Charsets.UTF_8))
                        name.endsWith(".onnx") || name == "vocab.json" -> {
                            val f = File(tmp, "in-$name")
                            f.outputStream().use { z.copyTo(it) }
                            got[name] = f
                        }
                    }
                }
            }
            val m = manifest ?: throw PackException("Tệp không có manifest.json: không phải gói .t17model")
            val runtime = m.optString("runtime")
            if (runtime != "onnx") throw PackException("Gói này dùng runtime \"$runtime\": app Android chỉ nhận mô hình VietOCR (ONNX)")
            val listed = ArrayList<Pair<String, String>>()
            for (key in listOf("models", "assets")) m.optJSONArray(key)?.let { a -> for (i in 0 until a.length()) { val o = a.getJSONObject(i); listed.add(o.getString("path").substringAfterLast('/') to o.optString("sha256")) } }
            for ((n, h) in listed) {
                val f = got[n] ?: throw PackException("Thiếu tệp $n trong gói")
                if (h.isNotEmpty() && sha256(f) != h) throw PackException("Sai mã kiểm tra SHA-256 của $n")
            }
            val enc = got.entries.firstOrNull { it.key.endsWith(".onnx") && Regex("enc", RegexOption.IGNORE_CASE).containsMatchIn(it.key) }?.value
                ?: throw PackException("Không thấy mô hình encoder (.onnx) trong gói")
            val dec = got.entries.firstOrNull { it.key.endsWith(".onnx") && Regex("dec", RegexOption.IGNORE_CASE).containsMatchIn(it.key) }?.value
                ?: throw PackException("Không thấy mô hình decoder (.onnx) trong gói")
            val voc = got["vocab.json"] ?: throw PackException("Không thấy vocab.json trong gói")
            VietOcrVocab.parse(voc.readText()) // must parse
            val id = m.getString("id"); val version = m.optString("version", "0")
            val license = m.optString("license")
            // unknown or restricted licence (e.g. models trained on HAT2023) = personal / internal use only
            val personal = PERSONAL.containsMatchIn(license) || PERSONAL.containsMatchIn(m.optString("description")) ||
                id.contains("hat2023", ignoreCase = true) || !OPEN.containsMatchIn(license)
            val dest = File(packsDir, id).apply { deleteRecursively(); mkdirs() }
            check(enc.renameTo(File(dest, "encoder.onnx")) && dec.renameTo(File(dest, "decoder.onnx")) && voc.renameTo(File(dest, "vocab.json"))) { "rename" }
            writeMeta(dest, id, m.optString("name", id), version, license, personal)
            return installed().first { it.id == id }
        } finally { tmp.deleteRecursively() }
    }

    fun open(p: InstalledPack, threads: Int = 2): VietOcr = VietOcr(OnnxVietOcrSession(p.encoder, p.decoder, threads), VietOcrVocab.parse(p.vocab.readText()))
}
