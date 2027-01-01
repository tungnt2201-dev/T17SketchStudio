package vn.t17.scan.ocr

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ModelPacksTest {
    private val vocab = "{\"chars\":\"aAbB0123456789 \"}"

    private fun pack(license: String, id: String = "test.pack", badHash: Boolean = false): ByteArray {
        val files = mapOf("m_enc.onnx" to byteArrayOf(1, 2, 3), "m_dec.onnx" to byteArrayOf(4, 5, 6), "vocab.json" to vocab.toByteArray())
        val m = JSONObject().put("id", id).put("name", "Test").put("version", "1.0").put("runtime", "onnx").put("license", license)
            .put("models", JSONArray().apply { listOf("m_enc.onnx", "m_dec.onnx").forEach { put(JSONObject().put("path", it).put("sha256", if (badHash) "00" else ModelPacks.sha256(ByteArrayInputStream(files.getValue(it))))) } })
            .put("assets", JSONArray().put(JSONObject().put("path", "vocab.json").put("sha256", ModelPacks.sha256(ByteArrayInputStream(files.getValue("vocab.json"))))))
        val bos = ByteArrayOutputStream()
        ZipOutputStream(bos).use { z ->
            z.putNextEntry(ZipEntry("manifest.json")); z.write(m.toString().toByteArray()); z.closeEntry()
            files.forEach { (n, b) -> z.putNextEntry(ZipEntry(if (n == "vocab.json") "files/$n" else "files/$n")); z.write(b); z.closeEntry() }
        }
        return bos.toByteArray()
    }

    private fun vocabOk() = runCatching { VietOcrVocab.parse(vocab) }.isSuccess

    @Test fun licenceDecidesPersonalUse() {
        assumeTrue(vocabOk())
        val mp = ModelPacks(Files.createTempDirectory("packs").toFile())
        assertFalse(mp.importT17Model(ByteArrayInputStream(pack("Apache-2.0", "open.pack"))).personal)
        assertTrue(mp.importT17Model(ByteArrayInputStream(pack("", "nolicence.pack"))).personal, "unknown licence = personal only")
        assertTrue(mp.importT17Model(ByteArrayInputStream(pack("CC BY-NC 4.0", "nc.pack"))).personal)
        assertTrue(mp.importT17Model(ByteArrayInputStream(pack("Apache-2.0", "x.hat2023"))).personal, "HAT2023 models are personal only")
        assertEquals(4, mp.installed().size)
        assertFailsWith<PackException> { mp.importT17Model(ByteArrayInputStream(pack("MIT", "bad.pack", badHash = true))) }
    }

    /** The real fine-tuned HAT2023 pack (private file, never in the repo): must import as personal only. */
    @Test fun realHat2023PackIsPersonal() {
        val f = File("/mnt/project-files/ocr-handwriting/t17.handwriting-vi-hat2023-0.1.0.t17model")
        assumeTrue(f.isFile)
        val mp = ModelPacks(Files.createTempDirectory("packs").toFile())
        val p = f.inputStream().use { mp.importT17Model(it) }
        assertTrue(p.personal)
        assertEquals("t17.handwriting-vi-hat2023", p.id)
        p.dir.deleteRecursively()
    }
}
