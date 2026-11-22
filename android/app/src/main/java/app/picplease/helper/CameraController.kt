package app.picplease.helper

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.util.Size
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.ZoomState
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.view.CameraController as CameraXController
import androidx.camera.view.LifecycleCameraController
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LiveData
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine

/** The camera permission, shared by the scanner and the shutter. The activity supplies the system prompt. */
class CameraAccess(private val context: Context) {
    /** Shows the system dialog; true when granted. Set by `MainActivity` while it exists. */
    var prompt: (suspend () -> Boolean)? = null

    suspend fun request(): CameraPermission {
        if (granted()) return CameraPermission.GRANTED
        val answer = prompt?.invoke() ?: false
        return if (answer || granted()) CameraPermission.GRANTED else CameraPermission.DENIED
    }

    private fun granted() =
        ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
}

/**
 * CameraX for live shots. The screen attaches its preview; the camera runs between `start` and `stop` and pauses
 * with the activity. A shot is saved by CameraX to a temporary file (with the right orientation tag), read back
 * and deleted. Pinch to zoom and tap to focus are CameraX's own preview gestures; the screen shows their
 * feedback from `zoomState` and `tapToFocusState`.
 */
class CameraController(private val context: Context, private val access: CameraAccess) : CameraControlling {
    private val controller = LifecycleCameraController(context).apply {
        setEnabledUseCases(CameraXController.IMAGE_CAPTURE)
        // About 12 MP (4:3), like the iPhone: high-resolution sensors (48 MP and up) would make files over the
        // 5 MB limit and slow captures.
        imageCaptureResolutionSelector = ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .setResolutionStrategy(
                ResolutionStrategy(Size(4032, 3024), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER),
            )
            .build()
        isPinchToZoomEnabled = true
        isTapToFocusEnabled = true
    }

    /** The zoom (1 is the main lens), for the label shown while pinching. */
    val zoomState: LiveData<ZoomState> get() = controller.zoomState

    /** A tap's focus progress (`CameraXController.TAP_TO_FOCUS_*`), for the focus square. */
    val tapToFocusState: LiveData<Int> get() = controller.tapToFocusState
    private var owner: LifecycleOwner? = null
    private var running = false

    fun attach(view: PreviewView, owner: LifecycleOwner) {
        view.controller = controller
        this.owner = owner
        if (running) controller.bindToLifecycle(owner)
    }

    fun detach() {
        controller.unbind()
        owner = null
    }

    override suspend fun requestPermission() = access.request()

    override fun start() {
        running = true
        owner?.let { controller.bindToLifecycle(it) }
    }

    override fun stop() {
        running = false
        controller.unbind()
    }

    override suspend fun capture(): ByteArray = suspendCancellableCoroutine { continuation ->
        val file = File.createTempFile("capture", ".jpg", context.cacheDir)
        controller.takePicture(
            ImageCapture.OutputFileOptions.Builder(file).build(),
            ContextCompat.getMainExecutor(context),
            object : ImageCapture.OnImageSavedCallback {
                override fun onImageSaved(output: ImageCapture.OutputFileResults) {
                    val bytes = runCatching { file.readBytes() }
                    file.delete()
                    bytes.fold({ continuation.resume(it) }, { continuation.resumeWithException(it) })
                }

                override fun onError(exception: ImageCaptureException) {
                    file.delete()
                    continuation.resumeWithException(exception)
                }
            },
        )
    }
}

/** Reads QR codes from the camera preview with ZXing (luminance plane of each analysis frame). */
class QRScanner(private val context: Context, private val access: CameraAccess) {
    private val controller = LifecycleCameraController(context).apply {
        setEnabledUseCases(CameraXController.IMAGE_ANALYSIS)
        imageAnalysisBackpressureStrategy = ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST
    }
    private val executor = Executors.newSingleThreadExecutor()
    private val reader = QRCodeReader()
    private val hints = mapOf(
        DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
        DecodeHintType.TRY_HARDER to true,
    )

    suspend fun requestPermission() = access.request()

    /** Calls `onCode` once, on the main thread, with the first code read. */
    fun start(view: PreviewView, owner: LifecycleOwner, onCode: (String) -> Unit) {
        val delivered = AtomicBoolean(false)
        val main = ContextCompat.getMainExecutor(context)
        controller.setImageAnalysisAnalyzer(executor) { image ->
            val text = image.use { decode(it) }
            if (text != null && delivered.compareAndSet(false, true)) main.execute { onCode(text) }
        }
        view.controller = controller
        controller.bindToLifecycle(owner)
    }

    fun stop() {
        controller.clearImageAnalysisAnalyzer()
        controller.unbind()
    }

    private fun decode(image: ImageProxy): String? {
        val plane = image.planes.firstOrNull() ?: return null
        val buffer = plane.buffer.duplicate().apply { rewind() }
        val stride = plane.rowStride
        val data = ByteArray(stride * image.height)
        buffer.get(data, 0, minOf(buffer.remaining(), data.size))
        val source = PlanarYUVLuminanceSource(data, stride, image.height, 0, 0, image.width, image.height, false)
        return try {
            reader.decode(BinaryBitmap(HybridBinarizer(source)), hints).text
        } catch (e: ReaderException) {
            null
        } finally {
            reader.reset()
        }
    }
}
