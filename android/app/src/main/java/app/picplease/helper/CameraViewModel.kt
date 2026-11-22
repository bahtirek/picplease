package app.picplease.helper

import app.picplease.core.ConnectivityMonitoring
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

enum class CameraPermission { GRANTED, DENIED }

/** The camera for live shots. `CameraController` in the app, a fake in tests. */
interface CameraControlling {
    /** Asks the first time; later answers the stored choice. */
    suspend fun requestPermission(): CameraPermission
    fun start()
    fun stop()
    /** One live shot as captured (JPEG with its orientation tag). */
    suspend fun capture(): ByteArray
}

/**
 * The camera screen (docs/mobile/helper.md, camera rules): offline blocks the shutter and shows the banner; at
 * the in-flight limit the buffer alert shows and the shutter is disabled, worked out from the local queue with no
 * backend call; the alert goes away by itself when a slot frees. Runs on `scope` (the main thread in the app).
 */
class CameraViewModel(
    val camera: CameraControlling,
    private val uploads: HelperUploads,
    private val connectivity: ConnectivityMonitoring,
    private val store: HelperSessionStore,
    private val scope: CoroutineScope,
) {
    private val _isOnline = MutableStateFlow(connectivity.isOnline)
    val isOnline: StateFlow<Boolean> = _isOnline.asStateFlow()

    private val _isCapturing = MutableStateFlow(false)
    val isCapturing: StateFlow<Boolean> = _isCapturing.asStateFlow()

    private val _showSendingToast = MutableStateFlow(false)
    /** "Sending…", shown briefly after each shot. */
    val showSendingToast: StateFlow<Boolean> = _showSendingToast.asStateFlow()

    val counts: StateFlow<UploadCounts> get() = uploads.counts
    val finishing: StateFlow<Boolean> get() = store.finishing

    val isBufferFull: Boolean get() = bufferFull(counts.value)
    val isShutterEnabled: Boolean
        get() = shutterEnabled(isOnline.value, counts.value, isCapturing.value, finishing.value)

    fun bufferFull(counts: UploadCounts) = counts.inFlight >= uploads.limit

    fun shutterEnabled(online: Boolean, counts: UploadCounts, capturing: Boolean, finishing: Boolean) =
        online && !bufferFull(counts) && !capturing && !finishing

    private var observing: Job? = null
    private var toastJob: Job? = null

    /** Camera screen shown: permission, start the camera, follow connectivity. */
    suspend fun appear() {
        if (camera.requestPermission() != CameraPermission.GRANTED) {
            store.cameraDenied()
            return
        }
        camera.start()
        if (observing != null) return
        val online = connectivity.observe()
        observing = scope.launch { online.collect { _isOnline.value = it } }
    }

    fun disappear() {
        camera.stop()
        observing?.cancel()
        observing = null
        toastJob?.cancel()
    }

    suspend fun shutterTapped() {
        // Checked again here: the counts may have changed since the button was drawn.
        if (!isOnline.value || !connectivity.isOnline || !uploads.hasFreeSlot || isCapturing.value ||
            finishing.value
        ) return
        _isCapturing.value = true
        val photo = try {
            camera.capture()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        } finally {
            _isCapturing.value = false
        }
        if (photo == null || !uploads.submit(photo)) return
        showToast()
    }

    suspend fun finishTapped() = store.finishTapped()

    private fun showToast() {
        _showSendingToast.value = true
        toastJob?.cancel()
        toastJob = scope.launch {
            delay(TOAST_MILLIS)
            _showSendingToast.value = false
        }
    }

    companion object {
        const val TOAST_MILLIS = 1_500L
    }
}
