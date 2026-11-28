package app.picplease.requester

import app.picplease.core.ApiError
import app.picplease.core.ApiException
import app.picplease.core.CreatedSession
import app.picplease.core.DevicePlatform
import app.picplease.core.DownloadUrl
import app.picplease.core.PendingPhoto
import app.picplease.core.PendingPhotos
import app.picplease.core.RequesterApi
import app.picplease.core.Role
import app.picplease.core.SessionLimits
import app.picplease.core.SessionState
import app.picplease.core.SessionStatus
import app.picplease.core.T0
import java.io.File
import java.io.IOException
import kotlinx.coroutines.delay

class FakeRequesterApi : RequesterApi {
    val calls = mutableListOf<String>()
    var createError: ApiError? = null
    var nextSessionNumber = 1
    var statusState: SessionState? = SessionState.PENDING
    var pending = PendingPhotos(SessionState.CLAIMED, emptyList())
    var listDelayMillis = 0L
    var downloadFailures = 0
    var ackFailures = 0
    var ackError = ApiError.NETWORK
    /** Answers for stop calls in order (a state, or an error); after the last, `stopped`. */
    val stopResults = ArrayDeque<Any>()

    override suspend fun createSession(): CreatedSession {
        calls += "create"
        createError?.let { throw ApiException(it) }
        val id = "s${nextSessionNumber++}"
        return CreatedSession(id, "https://picplease.app/s/$id#x", "iVBORw0K", "$id.token", T0.plusSeconds(600), SessionLimits.FALLBACK)
    }

    override suspend fun getStatus(sessionId: String, role: Role): SessionStatus {
        calls += "status $sessionId"
        val state = statusState ?: throw ApiException(ApiError.NETWORK)
        return SessionStatus(sessionId, state, T0, T0.plusSeconds(600))
    }

    override suspend fun stopSession(sessionId: String): SessionStatus {
        calls += "stop $sessionId"
        return when (val next = stopResults.removeFirstOrNull() ?: SessionState.STOPPED) {
            is ApiError -> throw ApiException(next)
            else -> SessionStatus(sessionId, next as SessionState, T0, T0.plusSeconds(600))
        }
    }

    override suspend fun revokeSession(sessionId: String): SessionStatus {
        calls += "revoke $sessionId"
        return SessionStatus(sessionId, SessionState.REVOKED, T0, T0.plusSeconds(600))
    }

    override suspend fun listPending(sessionId: String): PendingPhotos {
        calls += "list"
        delay(listDelayMillis)
        return pending
    }

    override suspend fun getDownloadUrl(photoId: String): DownloadUrl {
        calls += "url $photoId"
        return DownloadUrl(photoId, "https://r2/$photoId", T0.plusSeconds(600))
    }

    override suspend fun acknowledge(photoId: String) {
        calls += "ack $photoId"
        if (ackFailures > 0) {
            ackFailures -= 1
            throw ApiException(ackError)
        }
    }

    override suspend fun registerDevice(sessionId: String, platform: DevicePlatform, pushToken: String) {
        calls += "device $sessionId"
    }
}

fun pendingPhoto(id: String) = PendingPhoto(id, 100, T0)

/** Writes a small file per download; `delayMillis` keeps a download in progress. */
class FakeDownloads(private val dir: File, private val log: MutableList<String>) : DownloadServicing {
    var delayMillis = 0L
    var failures = 0
    var cancelled = 0
    var valid = true

    override suspend fun download(url: String): File {
        log += "download ${url.substringAfterLast('/')}"
        delay(delayMillis)
        if (failures > 0) {
            failures -= 1
            throw IOException("dropped")
        }
        return File.createTempFile("download", ".jpg", dir).apply { writeText("jpeg") }
    }

    override fun verify(file: File) = valid
    override fun cancelAll() { cancelled += 1 }
}

class FakeSaver(private val log: MutableList<String>) : PhotoSaving {
    var permission = PhotoPermission.GRANTED
    var delayMillis = 0L
    val deleted = mutableListOf<String>()
    private var count = 0

    override fun permissionStatus() = permission
    override suspend fun requestPermission() = permission
    override suspend fun save(file: File): String {
        log += "save"
        delay(delayMillis)
        count += 1
        return "content://media/$count"
    }
    override suspend fun delete(uri: String) { deleted += uri }
    override fun openPhotosApp() = Unit
}

class FakeGallery : LocalGalleryStoring {
    val files = mutableMapOf<String, String>()
    override fun add(file: File, photoId: String) = "$photoId.jpg".also { files[it] = file.readText() }
    override fun file(fileName: String) = File(fileName)
    override fun list() = files.keys.map { File(it) }
    override fun remove(fileName: String) { files.remove(fileName) }
}

/** Records what the store asks of the receiving side. */
class FakeReceiving : ReceivingControlling {
    val ready = mutableListOf<String>()
    var closed = 0
    override var savedCount = 0
    override fun photoReady(photoId: String) { ready += photoId }
    override fun apply(pending: List<PendingPhoto>) { pending.forEach { photoReady(it.photoId) } }
    override suspend fun syncPending() = Unit
    override suspend fun close() { closed += 1 }
    override suspend fun stopSheetText() = StopSheetText.NONE_RECEIVED
}

/**
 * A scope on the test scheduler that is not `backgroundScope` (whose work `advanceUntilIdle` skips) and not a
 * child of the test (whose never-ending collectors would keep `runTest` waiting).
 */
fun kotlinx.coroutines.test.TestScope.workScope(): kotlinx.coroutines.CoroutineScope =
    kotlinx.coroutines.CoroutineScope(
        kotlinx.coroutines.test.StandardTestDispatcher(testScheduler) + kotlinx.coroutines.SupervisorJob(),
    )
