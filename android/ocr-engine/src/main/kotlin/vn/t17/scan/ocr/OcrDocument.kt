package vn.t17.scan.ocr

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * What OCR read on one page, plus the review state the user adds (port of scan/ocr-doc.js, schema t17.ocr/1).
 * status: auto (as read) · edited (changed by the user) · confirmed (checked by the user, text unchanged).
 * Re-running OCR keeps every line the user edited or confirmed (matched by position).
 */
data class OcrLine(
    val id: String, val text: String, val bbox: NBox, val conf: Double, val status: String = "auto",
    val raw: String? = null, val words: List<OcrWord> = emptyList(), val rot: Int = 0,
)

data class OcrPage(
    val engine: String, val engineLabel: String, val lines: List<OcrLine>, val ms: Long, val at: Long,
    val lowBelow: Double, val layout: String = "lines",
) {
    val text: String get() = lines.joinToString("\n") { it.text }
    val conf: Double get() = if (lines.isEmpty()) 0.0 else lines.sumOf { it.conf } / lines.size
    fun isLow(l: OcrLine) = l.status == "auto" && (l.conf < lowBelow || l.words.any { it.conf < lowBelow * .75 })
    val lowCount get() = lines.count { isLow(it) }
    val edited get() = lines.any { it.status == "edited" }

    fun edit(i: Int, text: String): OcrPage {
        val l = lines.getOrNull(i) ?: return this
        val t = ViText.nfc(text)
        if (t == l.text) return if (l.status == "auto") confirm(i) else this
        val ws = t.trim().split(Regex("\\s+"))
        val words = if (l.words.size == ws.size) l.words.mapIndexed { k, w -> if (w.text != ws[k]) w.copy(text = ws[k], conf = 1.0) else w } else emptyList()
        return copy(lines = lines.toMutableList().also { it[i] = l.copy(text = t, status = "edited", words = words) })
    }

    fun confirm(i: Int, on: Boolean = true): OcrPage {
        val l = lines.getOrNull(i) ?: return this
        val st = if (on) (if (l.status == "auto") "confirmed" else l.status) else (if (l.status == "confirmed") "auto" else l.status)
        return copy(lines = lines.toMutableList().also { it[i] = l.copy(status = st) })
    }

    fun withText(all: String): OcrPage {
        // whole-text edit: line by line where the count matches, else one block per line of text
        val ts = all.split("\n")
        if (ts.size == lines.size) { var p = this; ts.forEachIndexed { i, t -> if (t != lines[i].text) p = p.edit(i, t) }; return p }
        val box = if (lines.isEmpty()) NBox(0.0, 0.0, 1.0, 1.0) else NBox(lines.minOf { it.bbox.x }, lines.minOf { it.bbox.y },
            lines.maxOf { it.bbox.x + it.bbox.w } - lines.minOf { it.bbox.x }, lines.maxOf { it.bbox.y + it.bbox.h } - lines.minOf { it.bbox.y })
        val n = ts.size.coerceAtLeast(1)
        return copy(lines = ts.mapIndexed { i, t -> OcrLine(newId(), ViText.nfc(t), NBox(box.x, box.y + box.h * i / n, box.w, box.h / n), 1.0, "edited") })
    }

    fun toJson(): JSONObject = JSONObject().apply {
        put("schema", SCHEMA); put("engine", engine); put("engineLabel", engineLabel); put("ms", ms); put("at", at); put("lowBelow", lowBelow); put("layout", layout)
        put("lines", JSONArray().apply { lines.forEach { put(lineJson(it)) } })
    }

    companion object {
        const val SCHEMA = "t17.ocr/1"
        fun newId() = "L" + UUID.randomUUID().toString().substring(0, 8)
        private fun boxJson(b: NBox) = JSONArray().put(b.x).put(b.y).put(b.w).put(b.h)
        private fun boxOf(a: JSONArray) = NBox(a.getDouble(0), a.getDouble(1), a.getDouble(2), a.getDouble(3))
        private fun lineJson(l: OcrLine) = JSONObject().apply {
            put("id", l.id); put("text", l.text); put("bbox", boxJson(l.bbox)); put("conf", l.conf); put("status", l.status); put("rot", l.rot)
            l.raw?.let { put("raw", it) }
            put("words", JSONArray().apply { l.words.forEach { w -> put(JSONObject().put("text", w.text).put("conf", w.conf).put("bbox", boxJson(w.bbox))) } })
        }

        fun fromJson(o: JSONObject): OcrPage {
            val ls = o.getJSONArray("lines")
            return OcrPage(o.getString("engine"), o.optString("engineLabel", o.getString("engine")), (0 until ls.length()).map { k ->
                val l = ls.getJSONObject(k)
                val ws = l.optJSONArray("words") ?: JSONArray()
                OcrLine(l.getString("id"), l.getString("text"), boxOf(l.getJSONArray("bbox")), l.getDouble("conf"), l.optString("status", "auto"),
                    if (l.has("raw")) l.getString("raw") else null,
                    (0 until ws.length()).map { j -> val w = ws.getJSONObject(j); OcrWord(w.getString("text"), w.getDouble("conf"), boxOf(w.getJSONArray("bbox"))) },
                    l.optInt("rot", 0))
            }, o.optLong("ms"), o.optLong("at"), o.optDouble("lowBelow", .6), o.optString("layout", "lines"))
        }

        fun fromReading(r: PageReading, engine: String, label: String, lowBelow: Double) = OcrPage(engine, label,
            r.detections.filter { it.text.isNotBlank() }.map { d -> OcrLine(newId(), ViText.nfc(d.text), d.bbox, d.confidence, "auto", d.raw, d.words, d.rot) },
            r.ms, System.currentTimeMillis(), lowBelow, r.layout)

        private fun iou(a: NBox, b: NBox): Double {
            val x0 = maxOf(a.x, b.x); val y0 = maxOf(a.y, b.y); val x1 = minOf(a.x + a.w, b.x + b.w); val y1 = minOf(a.y + a.h, b.y + b.h)
            val i = maxOf(0.0, x1 - x0) * maxOf(0.0, y1 - y0)
            return if (i > 0) i / (a.w * a.h + b.w * b.h - i) else 0.0
        }

        private fun match(a: NBox, b: NBox): Double {
            val v = iou(a, b)
            if (v >= .4) return v
            val yo = minOf(a.y + a.h, b.y + b.h) - maxOf(a.y, b.y); val xo = minOf(a.x + a.w, b.x + b.w) - maxOf(a.x, b.x)
            return if (yo > minOf(a.h, b.h) * .6 && xo > minOf(a.w, b.w) * .5) .35 else 0.0
        }

        /** Re-run: lines the user edited or confirmed win over the new reading. */
        fun carryOver(next: OcrPage, prev: OcrPage?): OcrPage {
            if (prev == null) return next
            val lines = next.lines.toMutableList()
            val used = HashSet<Int>()
            val orphans = ArrayList<OcrLine>()
            for (o in prev.lines) {
                if (o.status == "auto") continue
                var k = -1; var s = 0.0
                lines.forEachIndexed { i, m -> if (!used.contains(i)) { val v = match(o.bbox, m.bbox); if (v > s) { s = v; k = i } } }
                if (k >= 0) { used.add(k); lines[k] = lines[k].copy(id = o.id, text = o.text, status = o.status, words = if (o.status == "edited") o.words else lines[k].words) }
                else orphans.add(o)
            }
            return next.copy(lines = (lines + orphans).sortedWith(compareBy({ it.bbox.y }, { it.bbox.x })))
        }
    }
}
