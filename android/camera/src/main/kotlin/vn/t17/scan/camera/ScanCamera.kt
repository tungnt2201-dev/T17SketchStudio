package vn.t17.scan.camera

import android.content.Context
import androidx.camera.core.AspectRatio
import androidx.camera.core.Camera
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
import androidx.lifecycle.LifecycleOwner
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.File
import java.util.concurrent.Executors
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * CameraX for document scanning: 4:3 preview (shown whole, FIT_CENTER, so the outline overlay maps 1:1),
 * live page analysis and full-resolution capture to a JPEG file (EXIF orientation kept).
 */
class ScanCamera(private val context: Context) {
    private val analysisExecutor = Executors.newSingleThreadExecutor()
    private var capture: ImageCapture? = null
    private var camera: Camera? = null
    private var provider: ProcessCameraProvider? = null
    var torch = false
        private set

    private val ratio = ResolutionSelector.Builder()
        .setAspectRatioStrategy(AspectRatioStrategy(AspectRatio.RATIO_4_3, AspectRatioStrategy.FALLBACK_RULE_AUTO))
        .build()

    fun bind(owner: LifecycleOwner, view: PreviewView, analyzer: PageAnalyzer, onError: (Throwable) -> Unit) {
        val future = ProcessCameraProvider.getInstance(context)
        future.addListener({
            try {
                val p = future.get()
                provider = p
                val preview = Preview.Builder().setResolutionSelector(ratio).build().also { it.setSurfaceProvider(view.surfaceProvider) }
                val cap = ImageCapture.Builder()
                    .setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY)
                    .setResolutionSelector(ratio)
                    .setJpegQuality(92)
                    .build()
                val analysis = ImageAnalysis.Builder()
                    .setResolutionSelector(ratio)
                    .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build().also { it.setAnalyzer(analysisExecutor, analyzer) }
                p.unbindAll()
                camera = p.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, preview, cap, analysis)
                capture = cap
            } catch (e: Throwable) {
                onError(e)
            }
        }, ContextCompat.getMainExecutor(context))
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
                override fun onError(exception: ImageCaptureException) { if (cont.isActive) cont.resumeWithException(exception) }
            })
    }

    fun release() {
        runCatching { provider?.unbindAll() }
        analysisExecutor.shutdown()
    }
}

/** The camera preview as a composable; [onCamera] receives the bound camera once. */
@Composable
fun CameraPreview(modifier: Modifier, analyzer: PageAnalyzer, onCamera: (ScanCamera) -> Unit, onError: (Throwable) -> Unit) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val cam = remember { ScanCamera(context) }
    DisposableEffect(Unit) { onDispose { cam.release() } }
    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            PreviewView(ctx).apply {
                scaleType = PreviewView.ScaleType.FIT_CENTER
                implementationMode = PreviewView.ImplementationMode.COMPATIBLE
                cam.bind(owner, this, analyzer, onError)
                onCamera(cam)
            }
        },
    )
}
