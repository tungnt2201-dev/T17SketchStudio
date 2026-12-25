package vn.t17.scan.core

import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Filters on Float32 planes (port of scan-core.js "filters on Float32 planes"). */
object Planes {
    fun boxBlur(f: FloatArray, w: Int, h: Int, r: Int): FloatArray {
        if (r < 1) return f.copyOf()
        val t = FloatArray(w * h)
        val o = FloatArray(w * h)
        val n = (2 * r + 1).toFloat()
        for (y in 0 until h) {
            val row = y * w
            var s = 0f
            for (x in -r..r) s += f[row + clamp(x, 0, w - 1)]
            for (x in 0 until w) {
                t[row + x] = s / n
                s += f[row + min(w - 1, x + r + 1)] - f[row + max(0, x - r)]
            }
        }
        val col = FloatArray(w)
        for (y in -r..r) {
            val row = clamp(y, 0, h - 1) * w
            for (x in 0 until w) col[x] += t[row + x]
        }
        for (y in 0 until h) {
            val row = y * w
            val add = min(h - 1, y + r + 1) * w
            val sub = max(0, y - r) * w
            for (x in 0 until w) {
                o[row + x] = col[x] / n
                col[x] += t[add + x] - t[sub + x]
            }
        }
        return o
    }

    fun gauss(f: FloatArray, w: Int, h: Int, r: Double): FloatArray {
        var o = f
        val b = max(1, (r / 1.7).roundToInt())
        repeat(3) { o = boxBlur(o, w, h, b) }
        return o
    }

    /** van Herk / Gil-Werman running max/min (O(1) per pixel). */
    fun runExt(line: FloatArray, n: Int, r: Int, isMax: Boolean, out: FloatArray, g: FloatArray, hh: FloatArray) {
        val k = 2 * r + 1
        for (i in 0 until n) g[i] = if (i % k == 0) line[i] else if (isMax) max(g[i - 1], line[i]) else min(g[i - 1], line[i])
        for (i in n - 1 downTo 0) hh[i] = if (i == n - 1 || (i + 1) % k == 0) line[i] else if (isMax) max(hh[i + 1], line[i]) else min(hh[i + 1], line[i])
        for (i in 0 until n) {
            val a = max(0, i - r)
            val b = min(n - 1, i + r)
            out[i] = if (isMax) max(hh[a], g[b]) else min(hh[a], g[b])
        }
    }

    fun ext(f: FloatArray, w: Int, h: Int, r: Int, isMax: Boolean): FloatArray {
        if (r < 1) return f.copyOf()
        val o = FloatArray(w * h)
        val n = max(w, h)
        val line = FloatArray(n); val res = FloatArray(n); val g = FloatArray(n); val hh = FloatArray(n)
        for (y in 0 until h) {
            val row = y * w
            for (x in 0 until w) line[x] = f[row + x]
            runExt(line, w, r, isMax, res, g, hh)
            for (x in 0 until w) o[row + x] = res[x]
        }
        for (x in 0 until w) {
            for (y in 0 until h) line[y] = o[y * w + x]
            runExt(line, h, r, isMax, res, g, hh)
            for (y in 0 until h) o[y * w + x] = res[y]
        }
        return o
    }

    fun max(f: FloatArray, w: Int, h: Int, r: Int) = ext(f, w, h, r, true)
    fun min(f: FloatArray, w: Int, h: Int, r: Int) = ext(f, w, h, r, false)

    /** 1-D running max/min along one axis (0 = horizontal, 1 = vertical). */
    fun ext1(f: FloatArray, w: Int, h: Int, r: Int, isMax: Boolean, axis: Int): FloatArray {
        val o = FloatArray(w * h)
        val N = if (axis == 1) h else w
        val M = if (axis == 1) w else h
        val line = FloatArray(N); val res = FloatArray(N); val g = FloatArray(N); val hh = FloatArray(N)
        for (j in 0 until M) {
            for (i in 0 until N) line[i] = if (axis == 1) f[i * w + j] else f[j * w + i]
            runExt(line, N, r, isMax, res, g, hh)
            for (i in 0 until N) if (axis == 1) o[i * w + j] = res[i] else o[j * w + i] = res[i]
        }
        return o
    }

    fun otsu(vals: FloatArray, lo: Float, hi: Float): Float {
        val B = 256
        val hist = DoubleArray(B)
        val sc = (B - 1) / (if (hi - lo == 0f) 1f else hi - lo)
        var n = 0
        for (v in vals) { hist[clamp(((v - lo) * sc).roundToInt(), 0, B - 1)]++; n++ }
        var sum = 0.0
        for (i in 0 until B) sum += i * hist[i]
        var sB = 0.0; var wB = 0.0; var best = 0.0; var th = 0
        for (i in 0 until B) {
            wB += hist[i]
            if (wB == 0.0) continue
            val wF = n - wB
            if (wF == 0.0) break
            sB += i * hist[i]
            val mB = sB / wB
            val mF = (sum - sB) / wF
            val v = wB * wF * (mB - mF) * (mB - mF)
            if (v > best) { best = v; th = i }
        }
        return lo + (th + .5f) / sc
    }

    fun percentile(arr: FloatArray, p: Double, step: Int = 1): Float {
        val st = max(1, step)
        val s = FloatArray((arr.size + st - 1) / st) { arr[it * st] }
        s.sort()
        return if (s.isNotEmpty()) s[clamp(floor(p * (s.size - 1)).toInt(), 0, s.size - 1)] else 0f
    }
}

/** One 4-connected component: bounding box, area and coordinate sums. */
class Comp(val id: Int) {
    var area = 0
    var x0 = Int.MAX_VALUE; var y0 = Int.MAX_VALUE; var x1 = 0; var y1 = 0
    var sx = 0.0; var sy = 0.0
}

class Components(val labels: IntArray, val comps: List<Comp>)

/** Connected components of a 0/1 mask (4-connected). maxComps (0 = unlimited) stops early like the JS. */
fun components4(mask: ByteArray, w: Int, h: Int, maxComps: Int = 0): Components {
    val lab = IntArray(w * h)
    val comps = ArrayList<Comp>()
    val stack = IntArray(w * h)
    var id = 0
    for (p in 0 until w * h) {
        if (mask[p].toInt() == 0 || lab[p] != 0) continue
        id++
        if (maxComps > 0 && id > maxComps) break
        var sp = 0
        stack[sp++] = p
        lab[p] = id
        val c = Comp(id)
        c.x0 = w; c.y0 = h
        while (sp > 0) {
            val q = stack[--sp]
            val x = q % w
            val y = q / w
            c.area++; c.sx += x; c.sy += y
            if (x < c.x0) c.x0 = x
            if (x > c.x1) c.x1 = x
            if (y < c.y0) c.y0 = y
            if (y > c.y1) c.y1 = y
            if (x > 0 && mask[q - 1].toInt() != 0 && lab[q - 1] == 0) { lab[q - 1] = id; stack[sp++] = q - 1 }
            if (x < w - 1 && mask[q + 1].toInt() != 0 && lab[q + 1] == 0) { lab[q + 1] = id; stack[sp++] = q + 1 }
            if (y > 0 && mask[q - w].toInt() != 0 && lab[q - w] == 0) { lab[q - w] = id; stack[sp++] = q - w }
            if (y < h - 1 && mask[q + w].toInt() != 0 && lab[q + w] == 0) { lab[q + w] = id; stack[sp++] = q + w }
        }
        comps.add(c)
    }
    return Components(lab, comps)
}
