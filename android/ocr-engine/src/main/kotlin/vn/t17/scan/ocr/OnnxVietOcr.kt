package vn.t17.scan.ocr

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import java.io.File
import java.nio.FloatBuffer
import java.nio.LongBuffer

/**
 * VietOCR encoder + decoder on ONNX Runtime (CPU). The same class runs on Android (onnxruntime-android)
 * and on the JVM (onnxruntime) in tests: both ship the ai.onnxruntime Java API.
 */
class OnnxVietOcrSession(encoder: File, decoder: File, threads: Int = 2) : VietOcrSession {
    private val env = OrtEnvironment.getEnvironment()
    private val opts = OrtSession.SessionOptions().apply {
        setIntraOpNumThreads(threads.coerceIn(1, 8))
        setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
    }
    private val enc = env.createSession(encoder.absolutePath, opts)
    private val dec = env.createSession(decoder.absolutePath, opts)
    private val encIn = enc.inputNames.first()
    private val decTgt = dec.inputNames.firstOrNull { it.contains("tgt") } ?: dec.inputNames.first()
    private val decMem = dec.inputNames.firstOrNull { it != decTgt } ?: "memory"

    private class Mem(val result: OrtSession.Result, val tensor: OnnxTensor)

    override fun encode(data: FloatArray, width: Int, height: Int): Any {
        OnnxTensor.createTensor(env, FloatBuffer.wrap(data), longArrayOf(1, 3, height.toLong(), width.toLong())).use { t ->
            val r = enc.run(mapOf(encIn to t))
            return Mem(r, r.get(0) as OnnxTensor)
        }
    }

    override fun step(seq: IntArray, memory: Any): FloatArray {
        val m = memory as Mem
        val ids = LongArray(seq.size) { seq[it].toLong() }
        OnnxTensor.createTensor(env, LongBuffer.wrap(ids), longArrayOf(seq.size.toLong(), 1)).use { t ->
            dec.run(mapOf(decTgt to t, decMem to m.tensor)).use { r ->
                val o = r.get(0) as OnnxTensor
                val fb = o.floatBuffer
                val n = fb.remaining()
                val shape = o.info.shape
                val vocab = shape.last().toInt()
                // [1, vocab] for the last step, or [steps, 1, vocab]: take the last row
                val out = FloatArray(vocab)
                fb.position(n - vocab)
                fb.get(out)
                return out
            }
        }
    }

    override fun release(memory: Any) { (memory as Mem).result.close() }

    override fun close() {
        enc.close(); dec.close(); opts.close()
    }
}
