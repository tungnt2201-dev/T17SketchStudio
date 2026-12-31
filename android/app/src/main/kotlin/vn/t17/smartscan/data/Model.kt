package vn.t17.smartscan.data

import org.json.JSONArray
import org.json.JSONObject
import vn.t17.scan.core.Pt
import vn.t17.scan.core.ScanCore
import vn.t17.scan.core.ScanJob
import vn.t17.scan.core.ScanParams
import vn.t17.scan.core.pt
import vn.t17.scan.ocr.OcrPage
import java.util.UUID

/** One page of a scan document: the original picture, how to clean it, the result and its OCR reading. */
data class ScanPage(
    val id: String = newId(),
    /** original photo / imported picture (file name inside the document folder) */
    val source: String,
    val job: ScanJob,
    /** cleaned full-size picture, made from source + job (null until processed) */
    val out: String? = null,
    val thumb: String? = null,
    /** signature of the job that made [out]: a different job means [out] is stale */
    val outSig: String? = null,
    val ocr: OcrPage? = null,
    val error: String? = null,
    /** set when this page was made by putting several scans on one sheet ("Ghép trang"): how, and from what */
    val combo: Combo? = null,
) {
    val sig: String get() = jobSig(job)
    val ready: Boolean get() = out != null && outSig == sig
}

/**
 * A sheet made of several scans: the layout (Collage.LAYOUTS), the sheet way up, and the pages it was made
 * from, kept whole (their photos, settings and cleaned pictures) so the layout can be changed or split again.
 */
data class Combo(val layout: String, val landscape: Boolean, val parts: List<ScanPage>)

/** Every picture file a page refers to, the pages it was made from included. */
fun ScanPage.files(): List<String> = listOfNotNull(source, out, thumb) + (combo?.parts?.flatMap { it.files() } ?: emptyList())

data class ScanDocument(
    val id: String = newId(),
    val name: String,
    val created: Long = System.currentTimeMillis(),
    val updated: Long = System.currentTimeMillis(),
    val pages: List<ScanPage> = emptyList(),
) {
    val cover: ScanPage? get() = pages.firstOrNull()
    val hasOcr: Boolean get() = pages.any { it.ocr != null }
    val ocrText: String get() = pages.mapNotNull { it.ocr?.text?.takeIf { t -> t.isNotBlank() } }.joinToString("\n\n")
}

fun newId(): String = UUID.randomUUID().toString().replace("-", "").substring(0, 12)

/* ---------------- JSON ---------------- */

private fun quadJson(q: List<Pt>?) = q?.let { JSONArray().apply { it.forEach { p -> put(JSONArray().put(p[0]).put(p[1])) } } }
private fun quadOf(a: JSONArray?) = a?.let { (0 until it.length()).map { i -> pt(it.getJSONArray(i).getDouble(0), it.getJSONArray(i).getDouble(1)) } }

fun paramsJson(p: ScanParams) = JSONObject().apply {
    put("flatten", p.flatten); put("crease", p.crease); put("clean", p.clean); put("denoise", p.denoise); put("despeckle", p.despeckle)
    put("boost", p.boost); put("sharpen", p.sharpen); put("sat", p.sat); put("colour", p.colour); put("pattern", p.pattern)
    put("patternStrength", p.patternStrength); put("threshold", p.threshold); put("blueprintColour", p.blueprintColour)
}

fun paramsOf(o: JSONObject?, mode: String): ScanParams {
    val d = (ScanCore.MODE[mode] ?: ScanCore.MODE.getValue("document")).params
    if (o == null) return d
    return ScanParams(
        o.optDouble("flatten", d.flatten), o.optDouble("crease", d.crease), o.optDouble("clean", d.clean), o.optDouble("denoise", d.denoise),
        o.optDouble("despeckle", d.despeckle), o.optDouble("boost", d.boost), o.optDouble("sharpen", d.sharpen), o.optDouble("sat", d.sat),
        o.optString("colour", d.colour), o.optString("pattern", d.pattern), o.optDouble("patternStrength", d.patternStrength),
        o.optDouble("threshold", d.threshold), o.optInt("blueprintColour", d.blueprintColour),
    )
}

fun jobJson(j: ScanJob) = JSONObject().apply {
    put("mode", j.mode); put("quad", quadJson(j.quad) ?: JSONObject.NULL); put("autoCrop", j.autoCrop); put("deskew", j.deskew)
    put("aspect", j.aspect); put("rotate", j.rotate); put("angle", j.angle); put("skew", j.skew ?: JSONObject.NULL)
    put("crop", j.crop?.let { c -> JSONArray().apply { c.forEach { put(it) } } } ?: JSONObject.NULL)
    put("params", paramsJson(j.params))
    if (j.curve != "auto") put("curve", j.curve)
}

fun jobOf(o: JSONObject): ScanJob {
    val mode = o.optString("mode", "document")
    return ScanJob(
        mode = mode, quad = if (o.isNull("quad")) null else quadOf(o.optJSONArray("quad")), autoCrop = o.optBoolean("autoCrop", true),
        deskew = o.optBoolean("deskew", true), aspect = o.optString("aspect", "auto"), rotate = o.optInt("rotate", 0), angle = o.optDouble("angle", 0.0),
        skew = if (o.isNull("skew") || !o.has("skew")) null else o.getDouble("skew"),
        crop = if (o.isNull("crop") || !o.has("crop")) null else o.getJSONArray("crop").let { a -> DoubleArray(a.length()) { a.getDouble(it) } },
        params = paramsOf(o.optJSONObject("params"), mode),
        curve = o.optString("curve", "auto"),
    )
}

/** Stable signature of everything that changes the cleaned picture. */
fun jobSig(j: ScanJob): String = jobJson(j).toString().hashCode().toUInt().toString(16)

fun pageJson(p: ScanPage): JSONObject = JSONObject().apply {
    put("id", p.id); put("source", p.source); put("job", jobJson(p.job))
    p.out?.let { put("out", it) }; p.thumb?.let { put("thumb", it) }; p.outSig?.let { put("outSig", it) }; p.error?.let { put("error", it) }
    p.ocr?.let { put("ocr", it.toJson()) }
    p.combo?.let { c -> put("combo", JSONObject().put("layout", c.layout).put("landscape", c.landscape).put("parts", JSONArray().apply { c.parts.forEach { put(pageJson(it)) } })) }
}

private fun comboOf(o: JSONObject?): Combo? = o?.let { c ->
    val a = c.optJSONArray("parts") ?: return null
    Combo(c.optString("layout", "auto"), c.optBoolean("landscape", false), (0 until a.length()).map { pageOf(a.getJSONObject(it)) })
}

fun pageOf(o: JSONObject): ScanPage = ScanPage(
    o.getString("id"), o.getString("source"), jobOf(o.getJSONObject("job")),
    o.optString("out").ifEmpty { null }, o.optString("thumb").ifEmpty { null }, o.optString("outSig").ifEmpty { null },
    o.optJSONObject("ocr")?.let { runCatching { OcrPage.fromJson(it) }.getOrNull() }, o.optString("error").ifEmpty { null },
    runCatching { comboOf(o.optJSONObject("combo")) }.getOrNull(),
)

fun docJson(d: ScanDocument) = JSONObject().apply {
    put("schema", "t17.smartscan.doc/1"); put("id", d.id); put("name", d.name); put("created", d.created); put("updated", d.updated)
    put("pages", JSONArray().apply { d.pages.forEach { put(pageJson(it)) } })
}

fun docOf(o: JSONObject): ScanDocument {
    val a = o.getJSONArray("pages")
    return ScanDocument(o.getString("id"), o.getString("name"), o.optLong("created"), o.optLong("updated"), (0 until a.length()).map { pageOf(a.getJSONObject(it)) })
}
