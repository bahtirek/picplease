package app.picplease.helper

import app.picplease.core.ApiError
import app.picplease.core.ApiException
import app.picplease.core.AppConfig
import app.picplease.core.ClaimedSession
import app.picplease.core.ConnectivityMonitoring
import app.picplease.core.HelperApi
import app.picplease.core.MemoryTokenStore
import app.picplease.core.RealtimeEvent
import app.picplease.core.Role
import app.picplease.core.SessionLimits
import app.picplease.core.SessionState
import app.picplease.core.SessionStatus
import app.picplease.core.T0
import app.picplease.core.UploadTicket
import app.picplease.core.WireEvent
import app.picplease.core.sessionStatus
import app.picplease.requester.workScope
import java.io.File
import java.time.Instant
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.test.TestScope

/** Shared log for order checks. */
class EventLog {
    val items = mutableListOf<String>()
    fun add(item: String) { items += item }
    /** Items that are `word` or start with `word` and a space ("issue" does not count "issued p1"). */
    fun count(word: String) = items.count { it == word || it.startsWith("$word ") }
}

class FakeHelperApi(private val log: EventLog) : HelperApi {
    /** Errors handed out (in order) before a call succeeds, per call name. */
    private val failures = mutableMapOf<String, ArrayDeque<ApiError>>()
    private var photoCounter = 0
    var claimError: ApiError? = null
    var claimed: ClaimedSession = Samples.claimed("s1")
    var statusState = SessionState.CLAIMED
    var statusError: ApiError? = null
    /** When set, issueUploadUrl waits for it first. */
    var issueGate: CompletableDeferred<Unit>? = null
    /** When set, requestFinish waits for it first. */
    var finishGate: CompletableDeferred<Unit>? = null
    /**
     * The session the stored helper token belongs to. When set, issueUploadUrl for any other session
     * is refused with UNAUTHORIZED, like the server's guard (token session != route id).
     */
    var tokenSession: String? = null
    /** The session of every issueUploadUrl call, in order. */
    val issuedFor = mutableListOf<String>()

    fun fail(call: String, vararg errors: ApiError) {
        failures.getOrPut(call) { ArrayDeque() }.addAll(errors)
    }

    private fun check(call: String) {
        failures[call]?.removeFirstOrNull()?.let { throw ApiException(it) }
    }

    override suspend fun claimSession(sessionId: String, secret: String): ClaimedSession {
        log.add("claim $sessionId $secret")
        claimError?.let { throw ApiException(it) }
        return claimed
    }

    override suspend fun getStatus(sessionId: String, role: Role): SessionStatus {
        log.add("status $sessionId")
        statusError?.let { throw ApiException(it) }
        return sessionStatus(sessionId, statusState)
    }

    override suspend fun issueUploadUrl(sessionId: String): UploadTicket {
        log.add("issue")
        issuedFor += sessionId
        issueGate?.await()
        tokenSession?.let { if (it != sessionId) throw ApiException(ApiError.UNAUTHORIZED) }
        check("issue")
        val id = "p${++photoCounter}"
        log.add("issued $id")
        return UploadTicket(id, "https://r2.test/$id", mapOf("content-type" to "image/jpeg"), T0.plusSeconds(600))
    }

    override suspend fun confirmUpload(photoId: String) {
        log.add("confirm $photoId")
        check("confirm")
    }

    override suspend fun requestFinish(sessionId: String, graceSeconds: Int?): SessionStatus {
        log.add("finish ${graceSeconds ?: "now"}")
        finishGate?.await()
        check("finish")
        return sessionStatus(sessionId, if (graceSeconds == null) SessionState.FINISHED else SessionState.CLAIMED)
    }

    override suspend fun resume(sessionId: String): SessionStatus {
        log.add("resume")
        check("resume")
        return sessionStatus(sessionId, SessionState.CLAIMED)
    }
}

object Samples {
    const val SESSION_ID = "8f14e45f-ceea-467a-9575-6e2b5c1e7c3a"
    const val LINK = "https://picplease.app/s/$SESSION_ID#c2VjcmV0"
    val RAW = "raw".toByteArray()

    fun claimed(id: String, limits: SessionLimits = SessionLimits.FALLBACK) = ClaimedSession(id, "$id.random", limits)

    fun snapshot(id: String, state: SessionState) =
        WireEvent.Snapshot(WireEvent.SnapshotData(Role.HELPER, sessionStatus(id, state)))
}

class FakeUploader(private val log: EventLog) : BackgroundUploading {
    private var handler: ((String, UploadOutcome) -> Unit)? = null
    val started = mutableListOf<Pair<String, String>>()
    val cancelled = mutableListOf<String>()
    var active = emptySet<String>()

    override fun setHandler(handler: (jobId: String, outcome: UploadOutcome) -> Unit) {
        this.handler = handler
    }

    override fun start(jobId: String, file: File, ticket: UploadJob.Ticket) {
        log.add("put ${ticket.photoId}")
        started += jobId to ticket.photoId
    }

    override fun cancel(jobId: String) {
        log.add("cancel")
        cancelled += jobId
    }

    override suspend fun activeJobIds() = active

    /** WorkManager reports the PUT of this job as over. */
    fun complete(jobId: String, outcome: UploadOutcome) = handler!!(jobId, outcome)
}

class FakeCompressor(private val log: EventLog) : ImageCompressing {
    var gate: CompletableDeferred<Unit>? = null
    var fails = false

    override suspend fun compress(data: ByteArray, maxBytes: Int): ByteArray {
        log.add("compress")
        gate?.await()
        if (fails) throw CompressException()
        log.add("compressed")
        return "jpeg".toByteArray()
    }
}

class FakeCamera(private val log: EventLog) : CameraControlling {
    var permission = CameraPermission.GRANTED
    override suspend fun requestPermission() = permission
    override fun start() = log.add("camera start")
    override fun stop() = log.add("camera stop")
    override suspend fun capture(): ByteArray {
        log.add("capture")
        return Samples.RAW
    }
}

class FakeConnectivity(online: Boolean = true) : ConnectivityMonitoring {
    private val state = MutableStateFlow(online)
    override val isOnline get() = state.value
    override fun observe(): Flow<Boolean> = state
    fun set(value: Boolean) { state.value = value }
}

/** The real queue, coordinator, lifecycle and store over fakes, all on the test scheduler. */
class Harness(private val test: TestScope, val directory: File) {
    val log = EventLog()
    val api = FakeHelperApi(log)
    val uploader = FakeUploader(log)
    val compressor = FakeCompressor(log)
    val tokens = MemoryTokenStore()
    val scope = test.workScope()
    val jobStore = UploadJobStore(File(directory, "jobs.json"))
    val queue = UploadQueue(jobStore, 5, ::now)
    val coordinator = UploadCoordinator(api, queue, uploader, compressor, directory, scope, now = ::now)
    val realtime = Channel<RealtimeEvent>(Channel.UNLIMITED)

    fun now(): Instant = T0.plusMillis(test.testScheduler.currentTime)

    fun makeStore() = HelperSessionStore(
        api = api,
        tokens = tokens,
        uploads = coordinator,
        lifecycle = LifecycleWatcher(api, 30, scope, ::now),
        config = AppConfig.make(AppConfig.Environment.RELEASE),
        scope = scope,
        realtime = { realtime.receiveAsFlow() },
    )

    /** A store already shooting for "s1". */
    suspend fun shootingStore(): HelperSessionStore {
        api.claimed = Samples.claimed("s1")
        return makeStore().also { it.claim(SessionLink("s1", "secret")) }
    }

    fun job(index: Int = 0): UploadJob? = queue.jobs.getOrNull(index)

    /** A job saved on disk as if from an earlier run, with its file. */
    fun storedJob(job: UploadJob): UploadJob {
        job.fileName?.let { File(directory, it).writeText("jpeg") }
        jobStore.insert(job)
        return job
    }
}
