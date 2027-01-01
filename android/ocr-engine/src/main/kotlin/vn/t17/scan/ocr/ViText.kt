package vn.t17.scan.ocr

import java.text.Normalizer
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.min

/**
 * Vietnamese text tools for OCR output (offline, no data required; better with the optional lexicon).
 * Port of vision/vi-text.js 1.0.0 (T17 Sketch Studio):
 *  - nfc(): one Unicode form (NFC) everywhere;
 *  - syllable grammar: onset + rhyme + tone, from Vietnamese orthography rules;
 *  - correctToken(): a token that is not a possible Vietnamese syllable is replaced by the closest possible
 *    syllable when the change is small (tone / hat mark, look-alike letter);
 *  - correctLine(): token-wise, keeps punctuation, numbers, ALL-CAPS abbreviations, foreign words, and fixes
 *    O/0 l/1 inside numbers.
 */
object ViText {
    const val VERSION = "1.0.0-android"

    fun nfc(s: String?): String = Normalizer.normalize(s ?: "", Normalizer.Form.NFC)
    private fun nfd(s: String): String = Normalizer.normalize(s, Normalizer.Form.NFD)

    // tones: 0 ngang, 1 huyền, 2 sắc, 3 hỏi, 4 ngã, 5 nặng
    private val TONE_MARK = mapOf('\u0300' to 1, '\u0301' to 2, '\u0309' to 3, '\u0303' to 4, '\u0323' to 5)
    private val MARK_OF = arrayOf("", "\u0300", "\u0301", "\u0309", "\u0303", "\u0323")

    data class Toned(val base: String, val tone: Int, val pos: Int)

    fun splitTone(w: String): Toned? {
        val d = nfd(nfc(w))
        var tone = 0; var pos = -1; var k = -1
        val base = StringBuilder()
        for (ch in d) {
            val t = TONE_MARK[ch]
            if (t != null) {
                if (tone != 0 && tone != t) return null
                tone = t; pos = k
                continue
            }
            base.append(ch)
            if (ch !in '\u0300'..'\u036f') k++
        }
        return Toned(nfc(base.toString()), tone, pos)
    }

    val ONSETS = listOf("ngh", "ng", "nh", "ch", "gh", "gi", "kh", "ph", "qu", "th", "tr", "b", "c", "d", "đ", "g", "h", "k", "l", "m", "n", "p", "r", "s", "t", "v", "x", "")
    val RHYMES = ("a ai ao au ay ac ach am an ang anh ap at ăc ăm ăn ăng ăp ăt âc âm ân âng âp ât âu ây " +
        "e eo ec em en eng ep et ê êch êm ên ênh êp êt êu " +
        "i ia ich im in inh ip it iu iêc iêm iên iêng iêp iêt iêu " +
        "o oa oac oach oai oam oan oang oanh oao oap oat oay oc oe oen oeo oet oi om on ong op ot ooc oong oăc oăm oăn oăng oăt " +
        "ô ôc ôi ôm ôn ông ôp ôt ơ ơi ơm ơn ơp ơt " +
        "u ua uân uâng uât uây uc uê uêch uênh ui um un ung up ut uơ uy uya uych uyên uyêt uynh uyt uyu uôc uôi uôm uôn uông uôt " +
        "ư ưa ưc ưi ưm ưn ưng ưt ưu ươc ươi ươm ươn ương ươp ươt ươu y yêm yên yêt yêu ynh yt ych êng").split(" ")
    private val RHYME_SET = RHYMES.toHashSet()
    private val STOP = Regex("(p|t|c|ch)$")
    private val FRONT = Regex("^[ieêy]")

    /** Is (onset, rhyme, tone) a possible Vietnamese syllable? */
    fun okSplit(on: String, rh: String, tone: Int): Boolean {
        if (!RHYME_SET.contains(rh)) return false
        if (STOP.containsMatchIn(rh) && tone != 2 && tone != 5) return false
        if (on == "k" || on == "gh" || on == "ngh") { if (!FRONT.containsMatchIn(rh)) return false }
        else if ((on == "c" || on == "ng" || (on == "g" && !rh.startsWith("i"))) && FRONT.containsMatchIn(rh)) return false
        if (Regex("^y(nh|t|ch)$").matches(rh) && on != "qu" && on != "h" && on != "kh" && on != "t" && on != "th") return false
        if (rh == "êng" && on != "gi") return false
        if (on == "qu") { if (Regex("^[uư]").containsMatchIn(rh) || rh.startsWith("o")) return false }
        else if (Regex("^u[aâeêyơ]").containsMatchIn(rh) && on == "q") return false
        if (on == "gi" && rh.startsWith("i") && rh != "i" && rh != "iêng" && rh != "iêt" && rh != "iêu" && rh != "iên" && rh != "iêm") return false
        if (on == "c" && Regex("^u[yêơâ]").containsMatchIn(rh)) return false
        return true
    }

    private fun parse(base: String): List<Pair<String, String>> {
        val b = base.lowercase()
        val out = ArrayList<Pair<String, String>>()
        for (on in ONSETS) {
            if (!b.startsWith(on)) continue
            var rh = b.substring(on.length)
            if (on == "gi" && rh == "") rh = "i"
            out.add(on to rh)
        }
        return out
    }

    private val BASE_LETTERS = Regex("^[a-zăâđêôơư]+$", RegexOption.IGNORE_CASE)

    fun isSyllable(w: String): Boolean {
        val s = splitTone(w) ?: return false
        if (s.base.isEmpty() || !BASE_LETTERS.matches(s.base)) return false
        return parse(s.base).any { (on, rh) -> okSplit(on, rh, s.tone) }
    }

    private const val V = "aăâeêioôơuưy"

    private fun tonePos(on: String, rh: String): Int {
        val vs = rh.indices.filter { V.indexOf(rh[it]) >= 0 }
        if (vs.isEmpty()) return -1
        val hat = vs.filter { "ăâêôơư".indexOf(rh[it]) >= 0 }
        if (hat.isNotEmpty()) return on.length + hat.last()
        val last = vs.last()
        val coda = last < rh.length - 1
        if (coda || vs.size == 1) return on.length + last
        if (vs.size == 3) return on.length + vs[1]
        if (Regex("^(oa|oe|uy)").containsMatchIn(rh)) return on.length + vs[1]
        return on.length + vs[0]
    }

    fun render(on: String, rh: String, tone: Int): String {
        val s = on + rh
        if (tone == 0) return s
        val p = tonePos(on, rh)
        if (p < 0) return s
        return nfc(s.substring(0, p + 1) + MARK_OF[tone]) + s.substring(p + 1)
    }

    class Syl(val on: String, val rh: String, val tone: Int, val base: String, val text: String, val rank: Int? = null)

    private val ALL: List<Syl> by lazy {
        val out = ArrayList<Syl>()
        for (on in ONSETS) for (rh in RHYMES) for (t in 0 until 6) if (okSplit(on, rh, t)) out.add(Syl(on, rh, t, on + rh, render(on, rh, t)))
        out
    }

    /* ---------------- weighted edit distance on toneless bases ---------------- */
    private val HAT = mapOf('a' to 'a', 'ă' to 'a', 'â' to 'a', 'e' to 'e', 'ê' to 'e', 'o' to 'o', 'ô' to 'o', 'ơ' to 'o', 'u' to 'u', 'ư' to 'u', 'd' to 'd', 'đ' to 'd', 'i' to 'i', 'y' to 'i')
    private val LOOKS: Set<String> = listOf("nu", "nh", "hb", "ce", "oa", "au", "li", "lt", "it", "rv", "gq", "mn", "co", "eo", "vu", "yg", "nr", "ad", "hk", "ij", "tf", "sx", "gy", "bl", "nm")
        .flatMap { listOf(it, it.reversed()) }.toSet()

    private fun subCost(a: Char, b: Char): Double {
        if (a == b) return 0.0
        val ha = HAT[a]
        if (ha != null && ha == HAT[b]) return .35
        if (LOOKS.contains("$a$b")) return .7
        return 1.0
    }

    private fun dist(a: String, b: String, cap: Double): Double {
        val n = a.length; val m = b.length
        if (abs(n - m) > cap + 1) return 99.0
        var prev = DoubleArray(m + 1) { it * .9 }
        var cur = DoubleArray(m + 1)
        for (i in 1..n) {
            cur[0] = i * .9
            var best = cur[0]
            for (j in 1..m) {
                var v = minOf(prev[j] + .9, cur[j - 1] + .9, prev[j - 1] + subCost(a[i - 1], b[j - 1]))
                if (i > 1 && j > 1) {
                    val two = a.substring(i - 2, i); val one = b[j - 1]
                    if ((two == "rn" && one == 'm') || (two == "cl" && one == 'd') || (two == "ii" && one == 'u') || (two == "in" && one == 'm'))
                        v = min(v, prev[j - 1] - subCost(a[i - 1], b[j - 1]) + .6)
                }
                cur[j] = v
                if (v < best) best = v
            }
            if (best > cap + .5) return 99.0
            val t = prev; prev = cur; cur = t
        }
        return prev[m]
    }

    /* ---------------- lexicon (optional) ---------------- */
    @Volatile private var LEX: Map<String, Int>? = null
    @Volatile private var CAND: List<Syl>? = null
    private val LEX_WORD = Regex("^[a-zàáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]+$")

    /** Word list, most frequent first. Returns the number of syllables kept. */
    fun setLexicon(words: List<String>): Int {
        val m = LinkedHashMap<String, Int>()
        var r = 0
        for (w0 in words) {
            val w = nfc(w0).trim().lowercase()
            if (w.isEmpty() || m.containsKey(w) || !LEX_WORD.matches(w)) continue
            m[w] = r++
        }
        LEX = if (m.isEmpty()) null else m
        CAND = null
        return m.size
    }

    fun hasLexicon() = !LEX.isNullOrEmpty()

    private fun candidates(): List<Syl> {
        CAND?.let { return it }
        val lex = LEX
        val c = ALL.map { s -> Syl(s.on, s.rh, s.tone, s.base, s.text, lex?.get(s.text)) }.filter { lex == null || it.rank != null }
        CAND = c
        return c
    }

    private fun prior(c: Syl): Double = if (LEX == null) 0.0 else log10(10.0 + (c.rank ?: 0)) * .12

    private fun caseLike(src: String, out: String): String {
        if (src == src.uppercase() && src != src.lowercase() && src.length > 1) return out.uppercase()
        val f = src.firstOrNull() ?: return out
        if (f == f.uppercaseChar() && f != f.lowercaseChar()) return out.replaceFirstChar { it.uppercaseChar() }
        return out
    }

    data class TokenFix(val text: String, val changed: Boolean, val cost: Double = 0.0, val why: String = "")

    private val LETTERS = Regex("^\\p{L}+$")
    private val FOREIGN = Regex("[fjwz]", RegexOption.IGNORE_CASE)
    private val VI_MARKS = Regex("[ăâđêôơư\\u0300-\\u036f]", RegexOption.IGNORE_CASE)
    private val HORN1 = Regex("u(?=o\\u031B[\\u0300-\\u0323]*[cmnpti])")
    private val HORN2 = Regex("(u\\u031B)o(?!\\u031B)(?=[\\u0300-\\u0323]*[cmnpti])")

    fun correctToken(tok: String): TokenFix {
        val src = nfc(tok)
        if (src.isEmpty() || !LETTERS.matches(src)) return TokenFix(src, false)
        val low = src.lowercase()
        if (isSyllable(low)) return TokenFix(src, false) // a possible syllable is never changed
        if (src.length > 1 && src == src.uppercase()) return TokenFix(src, false) // abbreviation
        if (FOREIGN.containsMatchIn(src) && !VI_MARKS.containsMatchIn(nfd(src))) return TokenFix(src, false) // foreign word
        // "uơ"/"ưo" before a final consonant only exists as "ươ": the horn the OCR dropped
        val horn = nfc(HORN2.replace(HORN1.replace(nfd(low), "u\u031B"), "$1o\u031B"))
        if (horn != low && isSyllable(horn)) return TokenFix(caseLike(src, horn), true, .1, "horn")
        val s = splitTone(low)
        val len = (s?.base ?: low).length
        if (len > 7) return TokenFix(src, false)
        val cap = if (len <= 2) .5 else if (len <= 3) .8 else 1.1
        val r = nearest(low, cap) ?: return TokenFix(src, false)
        return TokenFix(caseLike(src, r.first), true, r.second, "syllable")
    }

    private val TONE_STRIP = Regex("[\\u0300\\u0301\\u0303\\u0309\\u0323]")

    private fun nearest(low: String, cap: Double): Pair<String, Double>? {
        val s = splitTone(low) ?: Toned(nfc(TONE_STRIP.replace(nfd(low), "")), 0, -1)
        var best: Triple<String, Double, Double>? = null
        var second = Double.POSITIVE_INFINITY
        for (c in candidates()) {
            var d = dist(s.base, c.base, cap)
            if (d > cap) continue
            d += if (c.tone == s.tone) 0.0 else .3
            val score = d + prior(c)
            if (d > cap) continue
            val b = best
            if (b == null || score < b.third) { if (b != null) second = min(second, b.third); best = Triple(c.text, d, score) }
            else second = min(second, score)
        }
        val b = best ?: return null
        if (second - b.third < .05 && b.second > .35) return null // ambiguous: leave it for the user
        return b.first to b.second
    }

    private val NUMFIX = mapOf('O' to '0', 'o' to '0', 'D' to '0', 'Q' to '0', 'l' to '1', 'I' to '1', '|' to '1', 'i' to '1', 'S' to '5', 's' to '5', 'B' to '8', 'Z' to '2', 'z' to '2', 'g' to '9', 'q' to '9')
    private val UNIT_FORM = Regex("^\\d+[a-zA-Z]{1,3}$")
    private val UNIT = Regex("(m|cm|mm|km|kg|g|m2|đ|h|ha|l|ml|k)$", RegexOption.IGNORE_CASE)

    /** "O2" -> "02", "2O" -> "20", "l5" -> "15" when the token is mostly digits. */
    fun fixNumber(t: String): String {
        val d = t.count { it.isDigit() }
        val L = t.count { it in 'A'..'Z' || it in 'a'..'z' || it == '|' }
        if (d == 0 || d < L || L > 2) return t
        if (UNIT_FORM.matches(t) && UNIT.containsMatchIn(t)) return t // units: 85m, 20cm
        return t.map { if (it in "OoDQlI|SsBZzgq") NUMFIX[it] ?: it else it }.joinToString("")
    }

    data class Change(val from: String, val to: String, val index: Int)
    data class LineFix(val text: String, val changes: List<Change>)

    private val TOKEN = Regex("^([^\\p{L}\\p{N}]*)([\\p{L}\\p{N}|]+(?:[.,:/\\-][\\p{L}\\p{N}]+)*)([^\\p{L}\\p{N}]*)$")
    private val SPACE_SPLIT = Regex("(?<=\\s)(?=\\S)|(?<=\\S)(?=\\s)")

    /** Corrects one OCR line. */
    fun correctLine(line: String, words: Boolean = true): LineFix {
        val src = nfc(line)
        val changes = ArrayList<Change>()
        var idx = 0
        val parts = if (src.isEmpty()) emptyList() else src.split(SPACE_SPLIT)
        val out = parts.map { p ->
            if (p.isEmpty() || p.isBlank()) return@map p
            idx++
            val m = TOKEN.matchEntire(p) ?: return@map p
            val (pre, core, post) = m.destructured
            var fixed = core
            if (core.any { it.isDigit() }) fixed = fixNumber(core)
            else if (LETTERS.matches(core) && words) fixed = correctToken(core).text
            if (fixed != core) changes.add(Change(core, fixed, idx - 1))
            pre + fixed + post
        }
        return LineFix(out.joinToString(""), changes)
    }
}
