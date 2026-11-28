package app.picplease.requester

import app.picplease.core.ApiError
import app.picplease.core.ApiException
import app.picplease.core.PendingPhoto
import app.picplease.core.RequesterApi
import java.io.File
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** What the session store drives on the receiving side. `ReceivingViewModel` in the app, a fake in tests. */
interface ReceivingControlling {
    /** A photo is ready on the server (`photo.ready`). */
    fun photoReady(photoId: String)
    /** The pending list from a snapshot or `listPending`. */
    fun apply(pending: List<PendingPhoto>)
    /** Fetches the pending list with `listPending` and queues it. */
    suspend fun syncPending()
    /**
     * The window closed: cancels downloads in progress, lets a photo already being saved finish, discards the
     * rest. Stop does not call this (it cancels nothing).
     */
    suspend fun close()
    /** Which question the Stop sheet asks (see ReceivingViewModel). */
    suspend fun stopSheetText(): StopSheetText
    val savedCount: Int
}

/** The Stop sheet's question (owner decision 2026-11-26, docs/mobile/ui-wording.md). */
enum class StopSheetText {
    /** A: the helper is uploading. */
    STILL_UPLOADING,
    /** B: not uploading, some photos received in this session. */
    SOME_RECEIVED,
    /** C: not uploading, none received. */
    NONE_RECEIVED;

    companion object {
        /** Photos waiting on the server or downloading here do not change the text. */
        fun pick(uploading: Boolean, saved: Int): StopSheetText = when {
            uploading -> STILL_UPLOADING
            saved > 0 -> SOME_RECEIVED
            else -> NONE_RECEIVED
        }
    }
}

/**
 * Downloads, saves and acknowledges photos one at a time (docs/mobile/requester.md, processPhoto).
 * Runs on `scope`, which must be single threaded (the main thread in the app).
 */
class ReceivingViewModel(
    val sessionId: String,
    private val api: RequesterApi,
    private val downloads: DownloadServicing,
    private val saver: PhotoSaving,
    private val gallery: LocalGalleryStoring,
    private val ledger: PhotoLedger,
    private val scope: CoroutineScope,
    private val maxAttempts: Int = 3,
    private val checkTimeoutMillis: Long = 3_000,
) : ReceivingControlling {
    data class ReceivedPhoto(val id: String, val location: SavedLocation)

    data class UiState(
        val photos: List<ReceivedPhoto> = emptyList(),
        val savedCount: Int = 0,
        /** True once a photo went to the in-app gallery because photo access is denied. */
        val savedToGallery: Boolean = false,
        val removeFailed: Boolean = false,
    )

    internal enum class Stage { IDLE, DOWNLOADING, SAVING }

    /**
     * Starts with what this session already saved on the phone, so the list survives the app being stopped in the
     * background or force-closed (the process restarts with an empty list otherwise).
     */
    private val _ui = MutableStateFlow(
        ledger.received(sessionId).let { earlier ->
            UiState(
                photos = earlier.filterNot { it.removed }.map { ReceivedPhoto(it.photoId, it.location) },
                savedCount = earlier.size,
                savedToGallery = earlier.any { it.location is SavedLocation.Gallery },
            )
        },
    )
    val ui: StateFlow<UiState> = _ui.asStateFlow()
    override val savedCount: Int get() = _ui.value.savedCount

    private val queue = ArrayDeque<String>()
    private val known = mutableSetOf<String>()
    private var worker: Job? = null
    internal var stage = Stage.IDLE
        private set
    private var closed = false

    // ReceivingControlling

    override fun photoReady(photoId: String) {
        if (closed || photoId in known) return
        known += photoId
        queue.addLast(photoId)
        if (worker?.isActive != true) worker = scope.launch { drain() }
    }

    override fun apply(pending: List<PendingPhoto>) {
        pending.forEach { photoReady(it.photoId) }
    }

    override suspend fun syncPending() {
        val list = try {
            api.listPending(sessionId)
        } catch (e: ApiException) {
            return
        }
        apply(list.photos)
    }

    override suspend fun stopSheetText(): StopSheetText = StopSheetText.pick(isUploading(), savedCount)

    /**
     * True while the server counts a photo in `uploading` (URL issued, not confirmed). Asks for at most
     * `checkTimeoutMillis`; no answer counts as uploading. Photos it lists are queued like a sync.
     */
    suspend fun isUploading(): Boolean {
        val list = withTimeoutOrNull(checkTimeoutMillis) {
            try {
                api.listPending(sessionId)
            } catch (e: ApiException) {
                null
            }
        } ?: return true
        apply(list.photos)
        return list.uploading > 0
    }

    override suspend fun close() {
        closed = true
        while (queue.size > 1) queue.removeLast()
        if (stage == Stage.DOWNLOADING) {
            worker?.cancel()
            downloads.cancelAll()
        }
        worker?.join()
    }

    /** Waits until the queue is empty (tests). */
    internal suspend fun idle() {
        worker?.join()
    }

    // Remove

    /** Deletes the saved photo from the camera roll or the in-app gallery, and from the list. */
    suspend fun remove(photo: ReceivedPhoto) {
        _ui.update { it.copy(removeFailed = false) }
        try {
            when (val location = photo.location) {
                is SavedLocation.CameraRoll -> saver.delete(location.uri)
                is SavedLocation.Gallery -> gallery.remove(location.fileName)
            }
            runCatching { ledger.markRemoved(photo.id) }
            _ui.update { ui -> ui.copy(photos = ui.photos.filter { it.id != photo.id }) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(removeFailed = true) }
        }
    }

    fun openPhotosApp() = saver.openPhotosApp()

    // Processing

    private suspend fun drain() {
        try {
            // close() trims the queue to the photo in progress, so after it the loop ends.
            while (queue.isNotEmpty()) {
                process(queue.first())
                stage = Stage.IDLE
                queue.removeFirstOrNull()
                if (closed) break
            }
        } finally {
            stage = Stage.IDLE
            queue.clear()
        }
    }

    private suspend fun process(photoId: String) {
        if (ledger.status(photoId) == PhotoLedger.Status.ACKNOWLEDGED) return
        if (ledger.status(photoId) != PhotoLedger.Status.SAVED) {
            var attempt = 0
            while (true) {
                try {
                    downloadAndSave(photoId)
                    break
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    val error = (e as? ApiException)?.error
                    if (error == ApiError.NOT_FOUND || error == ApiError.SESSION_GONE) return
                    attempt += 1
                    // Leave it pending on the server; the next sync fetches it again.
                    if (attempt >= maxAttempts || closed) {
                        known -= photoId
                        return
                    }
                    delay(attempt * 1_000L)
                }
            }
        }
        acknowledge(photoId)
        val entry = ledger.entry(photoId) ?: return
        if (entry.removed) return
        _ui.update { ui ->
            if (ui.photos.any { it.id == photoId }) ui
            else ui.copy(photos = ui.photos + ReceivedPhoto(photoId, entry.location), savedCount = ui.savedCount + 1)
        }
    }

    private suspend fun downloadAndSave(photoId: String) {
        stage = Stage.DOWNLOADING
        val link = api.getDownloadUrl(photoId)
        val file = downloads.download(link.url)
        try {
            currentCoroutineContext().ensureActive()
            if (!downloads.verify(file)) throw InvalidImage()
            // From here on close() lets the photo finish saving.
            stage = Stage.SAVING
            val location = save(file, photoId)
            ledger.markSaved(photoId, sessionId, location)
        } finally {
            file.delete()
        }
    }

    /** The camera roll, or the in-app gallery when access is denied. */
    private suspend fun save(file: File, photoId: String): SavedLocation {
        var permission = saver.permissionStatus()
        if (permission == PhotoPermission.NOT_DETERMINED) permission = saver.requestPermission()
        if (permission == PhotoPermission.GRANTED) return SavedLocation.CameraRoll(saver.save(file))
        val name = gallery.add(file, photoId)
        _ui.update { it.copy(savedToGallery = true) }
        return SavedLocation.Gallery(name)
    }

    /**
     * Retries a failed acknowledge without saving again; a photo still unacknowledged after the last attempt
     * stays `saved` in the ledger and is acknowledged when the server lists it again.
     */
    private suspend fun acknowledge(photoId: String) {
        for (attempt in 1..maxAttempts) {
            try {
                api.acknowledge(photoId)
                runCatching { ledger.markAcknowledged(photoId) }
                return
            } catch (e: ApiException) {
                if (e.error == ApiError.NOT_FOUND) {
                    runCatching { ledger.markAcknowledged(photoId) }
                    return
                }
                if (attempt == maxAttempts) return
                delay(attempt * 1_000L)
            }
        }
    }

    class InvalidImage : Exception("not an image")
}
