package vn.t17.scan.ocr

import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ViTextTest {
    @Test fun syllables() {
        for (w in listOf("người", "đường", "nghiêng", "quyển", "giấy", "gì", "khuya", "Việt", "ạ")) assertTrue(ViText.isSyllable(w.lowercase()), w)
        for (w in listOf("ngưòi", "kan", "gha", "cuyên", "bct", "tạc".replace("ạ", "à"))) assertFalse(ViText.isSyllable(w), w)
    }

    @Test fun corrections() {
        assertEquals("người", ViText.correctToken("nguời").text) // horn dropped by the OCR
        assertEquals("Người", ViText.correctToken("Nguời").text)
        assertEquals("ODF", ViText.correctToken("ODF").text) // abbreviation kept
        assertEquals("zoom", ViText.correctToken("zoom").text) // foreign word kept
        assertEquals("02/12/2026", ViText.correctLine("O2/l2/2026").text)
        assertEquals("85m", ViText.fixNumber("85m"))
        val r = ViText.correctLine("Công ty xác nhận ông Nguyễn, sinh ngày 15/O8/199O.")
        assertEquals("Công ty xác nhận ông Nguyễn, sinh ngày 15/08/1990.", r.text)
        assertEquals(1, r.changes.size)
    }

    @Test fun nfc() {
        val nfd = java.text.Normalizer.normalize("Hạnh phúc", java.text.Normalizer.Form.NFD)
        assertEquals("Hạnh phúc", ViText.nfc(nfd))
        assertEquals("Hạnh phúc", ViText.correctLine(nfd).text)
    }
}
