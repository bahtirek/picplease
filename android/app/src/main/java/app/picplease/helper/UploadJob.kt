package app.picplease.helper

import app.picplease.core.ApiJson
import app.picplease.core.InstantSerializer
import app.picplease.core.UploadTicket
import java.io.File
import java.time.Instant
import java.util.UUID
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * One photo on its way to R2 (docs/mobile/helper.md, upload pipeline). Saved to disk on every change so a
 * relaunch can finish it (`UploadCoordinator.recover`).
 */
@Serializable
data class UploadJob(
    /** Local id (also the file name and the WorkManager unique name). Not the server's photo id. */
    val id: String = UUID.randomUUID().toString(),
    val sessionId: String,
    val status: Status = Status.QUEUED,
    /** The compressed JPEG in the uploads directory; null until compression finishes. */
    val fileName: String? = null,
    val ticket: Ticket? = null,
    /** URLs issued so far for this photo (the first plus up to 3 new ones). */
    val urlsIssued: Int = 0,
    /** PUT retries with the current URL after a network error or a 5xx. */
    val putRetries: Int = 0,
    @Serializable(InstantSerializer::class) val createdAt: Instant,
) {
    @Serializable
    enum class Status {
        /** Waiting for its file or its URL (or a new URL). */
        QUEUED,
        /** Handed to WorkManager. */
        UPLOADING,
        /** In R2, not confirmed yet. */
        UPLOADED,
        /** Confirmed. The file is deleted. */
        DONE,
        /** Gave up (URL refused 4 times, confirm said not found, compression failed). */
        FAILED,
        /** Dropped because the session finished before it had a URL, or ended. */
        DISCARDED;

        /** Holds one of the in-flight slots. */
        val isInFlight: Boolean get() = this == QUEUED || this == UPLOADING || this == UPLOADED
    }

    /** Signed PUT. `headers` go with the PUT exactly as given. */
    @Serializable
    data class Ticket(
        val photoId: String,
        val url: String,
        val headers: Map<String, String>,
        @Serializable(InstantSerializer::class) val expiresAt: Instant,
    ) {
        constructor(ticket: UploadTicket) : this(ticket.photoId, ticket.url, ticket.headers, ticket.expiresAt)

        override fun toString() = "Ticket(photoId=$photoId)"
    }

    val awaitsUrl: Boolean get() = status == Status.QUEUED && ticket == null
}

/** The job list on disk: one JSON file, rewritten (to a temporary file, then renamed) on every change. */
class UploadJobStore(private val file: File) {
    private val serializer = MapSerializer(String.serializer(), UploadJob.serializer())
    private val jobs: MutableMap<String, UploadJob> =
        runCatching { ApiJson.decodeFromString(serializer, file.readText()).toMutableMap() }
            .getOrDefault(mutableMapOf())

    @Synchronized fun insert(job: UploadJob) = mutate { it[job.id] = job }

    @Synchronized fun update(job: UploadJob) = mutate { it[job.id] = job }

    @Synchronized fun find(id: String): UploadJob? = jobs[id]

    fun findByStatus(status: UploadJob.Status): List<UploadJob> = loadAll().filter { it.status == status }

    @Synchronized fun delete(id: String) = mutate { it.remove(id) }

    /** Oldest first. */
    @Synchronized
    fun loadAll(): List<UploadJob> = jobs.values.sortedWith(compareBy({ it.createdAt }, { it.id }))

    /** A failed write keeps the change in memory; the next write tries again. */
    private fun mutate(change: (MutableMap<String, UploadJob>) -> Unit) {
        change(jobs)
        runCatching {
            file.parentFile?.mkdirs()
            val temp = File(file.parentFile, "${file.name}.tmp")
            temp.writeText(ApiJson.encodeToString(serializer, jobs))
            check(temp.renameTo(file))
        }
    }
}

/** What the camera screen shows. */
data class UploadCounts(
    /** Queued, uploading or uploaded (not confirmed). At the limit the shutter is disabled. */
    val inFlight: Int = 0,
    /** Queued without a URL yet. Finish waits for this to reach zero. */
    val awaitingUrl: Int = 0,
    val sent: Int = 0,
    val failed: Int = 0,
)

/** The local queue. The in-flight count is worked out here, never asked from the server. Main thread only. */
class UploadQueue(
    private val store: UploadJobStore,
    /** The session's `maxInFlight`. */
    var limit: Int,
    private val now: () -> Instant = Instant::now,
) {
    /** The session on the camera: `sent` and `failed` count only its photos. In flight counts every session's. */
    var session: String? = null
        set(value) {
            field = value
            notifyChange()
        }

    private val _counts = MutableStateFlow(compute())

    /** Current counts, updated on every change. */
    val counts: StateFlow<UploadCounts> = _counts.asStateFlow()

    val jobs: List<UploadJob> get() = store.loadAll()
    val inFlightCount: Int get() = jobs.count { it.status.isInFlight }
    val hasFreeSlot: Boolean get() = inFlightCount < limit
    val awaitingUrlCount: Int get() = jobs.count { it.awaitsUrl }

    /** Takes a slot. Null when all slots are taken. */
    fun enqueue(sessionId: String): UploadJob? {
        if (!hasFreeSlot) return null
        val job = UploadJob(sessionId = sessionId, createdAt = now())
        store.insert(job)
        notifyChange()
        return job
    }

    fun find(id: String): UploadJob? = store.find(id)

    /** Oldest queued job that has its file and no URL. */
    fun nextQueued(): UploadJob? = jobs.firstOrNull { it.awaitsUrl && it.fileName != null }

    fun update(job: UploadJob) {
        store.update(job)
        notifyChange()
    }

    fun delete(id: String) {
        store.delete(id)
        notifyChange()
    }

    /** Marks every in-flight job of the session (or only those without a URL) discarded and returns them. */
    fun discardAll(sessionId: String, onlyWithoutUrl: Boolean = false): List<UploadJob> {
        val discarded = jobs
            .filter { it.sessionId == sessionId && it.status.isInFlight && (!onlyWithoutUrl || it.awaitsUrl) }
            .map { it.copy(status = UploadJob.Status.DISCARDED).also(store::update) }
        if (discarded.isNotEmpty()) notifyChange()
        return discarded
    }

    private fun notifyChange() {
        _counts.value = compute()
    }

    private fun compute(): UploadCounts {
        val all = store.loadAll()
        val mine = all.filter { session == null || it.sessionId == session }
        return UploadCounts(
            inFlight = all.count { it.status.isInFlight },
            awaitingUrl = all.count { it.awaitsUrl },
            sent = mine.count { it.status == UploadJob.Status.DONE },
            failed = mine.count { it.status == UploadJob.Status.FAILED },
        )
    }
}
