package vn.t17.scan.camera

import android.content.Context
import androidx.camera.core.AspectRatio
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.camera.core.Camera
import androidx.camera.core.CameraState
import androidx.camera.core.UseCase
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.File
import java.util.concurrent.Executors
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * CameraX for document scanning: 4:3 preview (shown whole, FIT_CENTER, so the outline overlay maps 1:1),
 * live page analysis and full-resolution capture to a JPEG file (EXIF orientation kept).
 *
 * Phones differ a lot in what their camera can stream at once, so binding steps down when the camera
 * refuses or stops: level 0 = preview + full-quality photo + live outline, 1 = lighter photo mode + live
 * outline, 2 = preview + photo only. A preview that never starts, or stops while the screen is in front,
 * counts as a failure too. [onStatus] gets a short Vietnamese note when the level drops, [onError] the
 * last failure when nothing works (the screen then offers the phone's own camera app).
 */
class ScanCamera(private val context: Context) {
    private val analysisExecutor = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var capture: ImageCapture? = null
    private var camera: Camera? = null
    private var provider: ProcessCameraProvider? = null
    private var bound: List<UseCase> = emptyList()
    private var released = false
    private var gen = 0
    private var streamed = false
    private lateinit var owner: LifecycleOwner
    private lateinit var view: PreviewView
    private lateinit var analyzer: PageAnalyzer
    private var onError: (Throwable) -> Unit = {}
    private var onStatus: (String?) -> Unit = {}
    /** true while the preview streams and a photo can be taken */
    var onReady: (Boolean) -> Unit = {}
    /** where camera problems are written (the app's error log) */
    var log: (String, Throwable?) -> Unit = { m, e -> Log.w("T17Camera", m, e) }
    var level = 0
        private set
    /** live page outline available (not at the lightest level) */
    val liveOutline get() = level < 2
    var torch = false
        private set

    private val ratio = ResolutionSelector.Builder()
        .setAspectRatioStrategy(AspectRatioStrategy(AspectRatio.RATIO_4_3, AspectRatioStrategy.FALLBACK_RULE_AUTO))
        .build()

    fun bind(owner: LifecycleOwner, view: PreviewView, analyzer: PageAnalyzer, onError: (Throwable) -> Unit, onStatus: (String?) -> Unit = {}) {
        this.owner = owner; this.view = view; this.analyzer = analyzer; this.onError = onError; this.onStatus = onStatus
        view.previewStreamState.observe(owner) { st -> log("preview $st", null); streamChanged(st) }
        owner.lifecycle.addObserver(androidx.lifecycle.LifecycleEventObserver { _, ev -> log("lifecycle $ev", null) })
        bindLevel(0)
    }

    /** Binds again from the best level (the "Thử lại" button). */
    fun retry() { if (::owner.isInitialized) bindLevel(0) }

    private fun bindLevel(l: Int) {
        if (released) return
        val g = ++gen
        level = l
        streamed = false
        onReady(false)
        main.removeCallbacksAndMessages(null)
        val future = ProcessCameraProvider.getInstance(context)
        future.addListener({
            if (released || g != gen) return@addListener
            try {
                val p = future.get()
                provider = p
                if (bound.isNotEmpty()) p.unbind(*bound.toTypedArray())
                camera?.cameraInfo?.cameraState?.removeObservers(owner)
                val selector = when {
                    p.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA) -> CameraSelector.DEFAULT_BACK_CAMERA
                    p.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA) -> CameraSelector.DEFAULT_FRONT_CAMERA
                    else -> throw IllegalStateException("Máy không có camera")
                }
                val preview = Preview.Builder().setResolutionSelector(ratio).build()
                val cap = ImageCapture.Builder()
                    .setCaptureMode(if (l == 0) ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY else ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                    .setResolutionSelector(ratio)
                    .setJpegQuality(92)
                    .build()
                val cases = mutableListOf<UseCase>(preview, cap)
                if (l < 2) cases += ImageAnalysis.Builder()
                    .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build().also { it.setAnalyzer(analysisExecutor, analyzer) }
                preview.setSurfaceProvider(view.surfaceProvider)
                val cam = p.bindToLifecycle(owner, selector, *cases.toTypedArray())
                camera = cam
                bound = cases
                capture = cap
                if (torch) cam.cameraControl.enableTorch(true)
                cam.cameraInfo.cameraState.observe(owner) { st -> stateChanged(g, st) }
                // a preview that does not start within a few seconds counts as a failure
                main.postDelayed({ if (g == gen && !streamed && resumed()) fail(g, "Ảnh xem trước không chạy (mức $l)", null) }, 6000)
                log("camera bound at level $l (${cases.size} streams)", null)
            } catch (e: Throwable) {
                fail(g, "Không mở được camera ở mức $l", e)
            }
        }, ContextCompat.getMainExecutor(context))
    }

    private fun resumed() = owner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)

    private fun streamChanged(st: PreviewView.StreamState) {
        if (released) return
        val g = gen
        onReady(st == PreviewView.StreamState.STREAMING && capture != null)
        if (st == PreviewView.StreamState.STREAMING) { streamed = true; return }
        // stopped while the screen is in front and nothing re-bound: give it a moment, then step down
        if (streamed && resumed()) main.postDelayed({
            if (g == gen && resumed() && view.previewStreamState.value != PreviewView.StreamState.STREAMING) fail(g, "Ảnh xem trước bị dừng (mức $level)", null)
        }, 2500)
    }

    private fun stateChanged(g: Int, st: CameraState) {
        if (g != gen || released) return
        val err = st.error ?: return
        log("camera state ${st.type} error ${err.code} (mức $level)", err.cause)
        when (err.code) {
            CameraState.ERROR_STREAM_CONFIG, CameraState.ERROR_CAMERA_FATAL_ERROR -> fail(g, "Camera từ chối cấu hình (mã ${err.code})", err.cause)
            CameraState.ERROR_CAMERA_IN_USE, CameraState.ERROR_MAX_CAMERAS_IN_USE -> onStatus("Camera đang được app khác dùng: đóng app đó rồi bấm Thử lại")
            CameraState.ERROR_CAMERA_DISABLED -> onError(IllegalStateException("Camera bị tắt bởi chính sách của máy"))
            CameraState.ERROR_DO_NOT_DISTURB_MODE_ENABLED -> onError(IllegalStateException("Tắt chế độ Không làm phiền để dùng camera"))
            else -> Unit // recoverable: CameraX opens it again by itself
        }
    }

    private fun fail(g: Int, what: String, e: Throwable?) {
        if (g != gen || released) return
        log(what, e)
        if (level < 2) {
            onStatus(if (level + 1 == 2) "Máy này chỉ chạy camera ở chế độ nhẹ: không có khung trang trực tiếp, vẫn tự cắt sau khi chụp" else null)
            bindLevel(level + 1)
        } else {
            gen++
            onError(e ?: IllegalStateException(what))
        }
    }

    fun setTorch(on: Boolean) {
        torch = on
        camera?.cameraControl?.enableTorch(on)
    }

    val hasFlash get() = camera?.cameraInfo?.hasFlashUnit() == true

    /** Takes a full-resolution photo into [file]. */
    suspend fun takePicture(file: File): File = suspendCancellableCoroutine { cont ->
        val cap = capture ?: return@suspendCancellableCoroutine cont.resumeWithException(IllegalStateException("Camera chưa sẵn sàng"))
        file.parentFile?.mkdirs()
        cap.takePicture(ImageCapture.OutputFileOptions.Builder(file).build(), ContextCompat.getMainExecutor(context),
            object : ImageCapture.OnImageSavedCallback {
                override fun onImageSaved(output: ImageCapture.OutputFileResults) { if (cont.isActive) cont.resume(file) }
                override fun onError(exception: ImageCaptureException) { log("takePicture (mức $level)", exception); if (cont.isActive) cont.resumeWithException(exception) }
            })
    }

    fun release() {
        log("release", null)
        released = true
        gen++
        main.removeCallbacksAndMessages(null)
        // only this screen's streams: another camera user in the process keeps its own
        runCatching { if (bound.isNotEmpty()) provider?.unbind(*bound.toTypedArray()) }
        analysisExecutor.shutdown()
    }
}

/** The camera preview as a composable; [onCamera] receives the camera once. */
@Composable
fun CameraPreview(modifier: Modifier, analyzer: PageAnalyzer, onCamera: (ScanCamera) -> Unit, onError: (Throwable) -> Unit, onStatus: (String?) -> Unit = {}, log: ((String, Throwable?) -> Unit)? = null, onReady: (Boolean) -> Unit = {}) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val cam = remember { ScanCamera(context).also { c -> if (log != null) c.log = log; c.onReady = onReady } }
    DisposableEffect(Unit) { onDispose { cam.release() } }
    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            PreviewView(ctx).apply {
                scaleType = PreviewView.ScaleType.FIT_CENTER
                implementationMode = PreviewView.ImplementationMode.COMPATIBLE
                cam.bind(owner, this, analyzer, onError, onStatus)
                onCamera(cam)
            }
        },
    )
}
