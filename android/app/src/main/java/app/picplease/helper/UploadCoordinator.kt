package app.picplease.helper

import app.picplease.core.ApiError
import app.picplease.core.ApiException
import app.picplease.core.HelperApi
import app.picplease.core.SessionLimits
import java.io.File
import java.time.Instant
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** How one PUT ended. */
sealed interface UploadOutcome {
    data object Success : UploadOutcome

    /** R2 answered with this status (403 for an expired or refused signature). */
    data class HttpStatus(val status: Int) : UploadOutcome

    /** No answer: connection lost, timeout, file unreadable. */
    data object TransportError : UploadOutcome
}

/** Hands PUTs to the OS. `WorkManagerUploader` in the app, a fake in tests. */
interface BackgroundUploading {
    /** Where finished uploads are reported (on the main thread). Outcomes that arrive before it is set are kept. */
    fun setHandler(handler: (jobId: String, outcome: UploadOutcome) -> Unit)
    fun start(jobId: String, file: File, ticket: UploadJob.Ticket)
    fun cancel(jobId: String)
    /** Jobs WorkManager still has to upload (after a relaunch these are the ones that survived). */
    suspend fun activeJobIds(): Set<String>
}

/** Turns a captured photo into the JPEG that is uploaded. Throws when it cannot. */
fun interface ImageCompressing {
    suspend fun compress(data: ByteArray, maxBytes: Int): ByteArray
}

/** What the camera and the store need from the upload pipeline. `UploadCoordinator` in the app. */
interface HelperUploads {
    val hasFreeSlot: Boolean
    /** The session's in-flight limit. */
    val limit: Int
    /** Called when an answer says the session finished (`SESSION_FINISHED`) or is gone. */
    var onSessionFinished: ((String) -> Unit)?
    var onSessionGone: ((String) -> Unit)?
    val counts: StateFlow<UploadCounts>
    /** Starts taking photos for a claimed session. */
    fun start(sessionId: String, limits: SessionLimits)
    /** Takes a slot and runs the pipeline. False when no slot is free or no session is started. */
    fun submit(photo: ByteArray): Boolean
    /** Waits until every captured photo has its URL, or the timeout. */
    suspend fun waitForUrls(timeoutMillis: Long)
    /** Finished: photos still without a URL are discarded, the rest drain. */
    fun handleSessionFinished(sessionId: String)
    /** Gone (revoked, expired, closed): everything of that session is discarded and cancelled. */
    fun handleSessionEnded(sessionId: String)
    /** No new photos. Uploads already handed off keep running and are confirmed. */
    fun stop()
    /** Forgets the session's finished records and files (after Done). */
    fun clear(sessionId: String)
    suspend fun recover()
}

/**
 * Runs the upload pipeline (docs/mobile/helper.md): compress and issue the URL in parallel, save the job, hand
 * off to WorkManager, confirm, clean up. Same retries as iOS and the web page:
 * - issue and confirm: network, rate limited and server errors (and, for confirm, "object not there yet") are
 *   retried after 1, 2, 4, 8, 15, 15, 15 s. A full limit keeps the job queued and keeps retrying.
 * - PUT: a network error or 5xx retries the same URL after 1, 2, 4 s; a 4xx (expired or refused signature) or
 *   running out of those retries gets a new URL, up to 3 new URLs, then the job fails.
 *
 * Runs on `scope`, which must be single threaded (the main thread in the app).
 */
class UploadCoordinator(
    private val api: HelperApi,
    private val queue: UploadQueue,
    private val uploader: BackgroundUploading,
    private val compressor: ImageCompressing,
    private val directory: File,
    private val scope: CoroutineScope,
    private var maxPhotoBytes: Int = SessionLimits.FALLBACK.maxPhotoBytes,
    private val now: () -> Instant = Instant::now,
) : HelperUploads {
    override var onSessionFinished: ((String) -> Unit)? = null
    override var onSessionGone: ((String) -> Unit)? = null

    private var sessionId: String? = null

    /** Running work per job (issue loops, retries, confirm), cancelled when the job is discarded. */
    private val work = mutableMapOf<String, Job>()

    init {
        uploader.setHandler { jobId, outcome -> onUploadFinished(jobId, outcome) }
    }

    // HelperUploads

    override val hasFreeSlot: Boolean get() = queue.hasFreeSlot
    override val limit: Int get() = queue.limit
    override val counts: StateFlow<UploadCounts> get() = queue.counts

    /**
     * Also forgets what is over from other sessions (left behind when the app was stopped before Done), so a new
     * session starts at "0 sent". Uploads of an earlier session still running keep going.
     */
    override fun start(sessionId: String, limits: SessionLimits) {
        this.sessionId = sessionId
        queue.limit = limits.maxInFlight
        maxPhotoBytes = limits.maxPhotoBytes
        for (job in queue.jobs) {
            if (job.sessionId == sessionId || job.status.isInFlight) continue
            deleteFile(job)
            queue.delete(job.id)
        }
        queue.session = sessionId
    }

    override fun submit(photo: ByteArray): Boolean {
        val id = sessionId ?: return false
        val job = queue.enqueue(id) ?: return false
        run(job.id) { process(job.id, photo) }
        return true
    }

    override suspend fun waitForUrls(timeoutMillis: Long) {
        withTimeoutOrNull(timeoutMillis) { queue.counts.first { it.awaitingUrl == 0 } }
    }

    override fun handleSessionFinished(sessionId: String) {
        if (this.sessionId == sessionId) this.sessionId = null
        discard(queue.discardAll(sessionId, onlyWithoutUrl = true))
    }

    override fun handleSessionEnded(sessionId: String) {
        if (this.sessionId == sessionId) this.sessionId = null
        discard(queue.discardAll(sessionId))
    }

    override fun stop() {
        sessionId = null
    }

    override fun clear(sessionId: String) {
        for (job in queue.jobs) {
            if (job.sessionId != sessionId || job.status.isInFlight) continue
            deleteFile(job)
            queue.delete(job.id)
        }
    }

    /**
     * After a relaunch: confirms jobs that finished uploading, hands off again the ones WorkManager lost,
     * re-issues URLs for queued ones, and removes files of jobs that are over.
     */
    override suspend fun recover() {
        val active = uploader.activeJobIds()
        for (job in queue.jobs) {
            if (work.containsKey(job.id)) continue
            when (job.status) {
                UploadJob.Status.DONE, UploadJob.Status.FAILED, UploadJob.Status.DISCARDED -> deleteFile(job)
                UploadJob.Status.UPLOADED -> run(job.id) { confirm(job.id) }
                UploadJob.Status.UPLOADING -> if (job.id !in active) run(job.id) { uploadAgain(job.id) }
                UploadJob.Status.QUEUED -> {
                    if (job.fileName == null) {
                        queue.update(job.copy(status = UploadJob.Status.DISCARDED))
                    } else {
                        run(job.id) { issueAndHandOff(job.id) }
                    }
                }
            }
        }
    }

    /**
     * For `ConfirmWorker`: makes sure an uploaded job gets confirmed, starting the confirm if nothing is running
     * it (the process was restarted, or the in-app retries ran out). True when the job no longer needs the
     * worker; false while it is still unconfirmed after `waitMillis`.
     */
    suspend fun settle(jobId: String, waitMillis: Long = SETTLE_WAIT_MILLIS): Boolean {
        val job = queue.find(jobId) ?: return true
        if (job.status != UploadJob.Status.UPLOADED) return true
        if (!work.containsKey(jobId)) run(jobId) { confirm(jobId) }
        withTimeoutOrNull(waitMillis) { work[jobId]?.join() }
        return queue.find(jobId)?.status != UploadJob.Status.UPLOADED
    }

    // Pipeline

    /** Compress and get the URL in parallel; the file is saved as soon as it is ready, then the hand-off. */
    private suspend fun process(jobId: String, photo: ByteArray) = coroutineScope {
        val gotTicket = async { obtainTicket(jobId) }
        val jpeg = try {
            compressor.compress(photo, maxPhotoBytes)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        }
        val job = queue.find(jobId)
        if (job == null || job.status != UploadJob.Status.QUEUED) {
            gotTicket.cancel()
            return@coroutineScope
        }
        val fileName = "${job.id}.jpg"
        val saved = jpeg != null && runCatching { File(directory, fileName).writeBytes(jpeg) }.isSuccess
        if (!saved) {
            gotTicket.cancel()
            fail(job) // An issued URL is swept by the server after it expires.
            return@coroutineScope
        }
        queue.update((queue.find(jobId) ?: job).copy(fileName = fileName))
        if (gotTicket.await()) handOff(jobId)
    }

    /** Issues a URL (retrying) and hands off once the file is there. */
    private suspend fun issueAndHandOff(jobId: String) {
        if (obtainTicket(jobId)) handOff(jobId)
    }

    /**
     * Asks for a URL until one comes, the job is no longer queued, or the retries run out. True when the job now
     * has a URL.
     */
    private suspend fun obtainTicket(jobId: String): Boolean {
        var attempt = 0
        while (true) {
            val job = queue.find(jobId) ?: return false
            if (job.status != UploadJob.Status.QUEUED) return false
            if (job.ticket != null) return true
            if (job.urlsIssued >= MAX_URLS) {
                fail(job)
                return false
            }
            try {
                val ticket = api.issueUploadUrl(job.sessionId)
                val current = queue.find(jobId) ?: return false
                if (current.status != UploadJob.Status.QUEUED) return false
                queue.update(
                    current.copy(ticket = UploadJob.Ticket(ticket), urlsIssued = current.urlsIssued + 1, putRetries = 0),
                )
                return true
            } catch (e: ApiException) {
                when (e.error) {
                    // Keep the job queued; a slot frees when the server sweeps or confirms one.
                    ApiError.UPLOAD_LIMIT_REACHED -> {
                        delay(RETRY_DELAYS_MILLIS[minOf(attempt, RETRY_DELAYS_MILLIS.size - 1)])
                        attempt += 1
                    }
                    ApiError.NETWORK, ApiError.RATE_LIMITED, ApiError.SERVER -> {
                        if (attempt >= RETRY_DELAYS_MILLIS.size) {
                            queue.find(jobId)?.let(::fail)
                            return false
                        }
                        delay(RETRY_DELAYS_MILLIS[attempt])
                        attempt += 1
                    }
                    ApiError.SESSION_FINISHED -> {
                        sessionFinished(job.sessionId)
                        return false
                    }
                    ApiError.SESSION_GONE, ApiError.UNAUTHORIZED -> {
                        sessionGone(job.sessionId)
                        return false
                    }
                    else -> {
                        fail(queue.find(jobId) ?: job)
                        return false
                    }
                }
            }
        }
    }

    private fun handOff(jobId: String) {
        val job = queue.find(jobId) ?: return
        if (job.status != UploadJob.Status.QUEUED && job.status != UploadJob.Status.UPLOADING) return
        val ticket = job.ticket ?: return
        val fileName = job.fileName ?: return
        queue.update(job.copy(status = UploadJob.Status.UPLOADING))
        uploader.start(job.id, File(directory, fileName), ticket)
    }

    internal fun onUploadFinished(jobId: String, outcome: UploadOutcome) {
        val job = queue.find(jobId) ?: return
        if (job.status != UploadJob.Status.UPLOADING) return
        when {
            outcome == UploadOutcome.Success -> {
                queue.update(job.copy(status = UploadJob.Status.UPLOADED))
                run(jobId) { confirm(jobId) }
            }
            outcome is UploadOutcome.HttpStatus && outcome.status in 400..499 -> newUrl(job)
            else -> {
                val ticket = job.ticket
                if (job.putRetries < PUT_RETRY_DELAYS_MILLIS.size && ticket != null && ticket.expiresAt > now()) {
                    val wait = PUT_RETRY_DELAYS_MILLIS[job.putRetries]
                    queue.update(job.copy(putRetries = job.putRetries + 1))
                    run(jobId) {
                        delay(wait)
                        handOff(jobId)
                    }
                } else {
                    newUrl(job)
                }
            }
        }
    }

    /** The URL was refused or ran out of retries: back to queued for a new one, unless 4 were used. */
    private fun newUrl(job: UploadJob) {
        if (job.urlsIssued >= MAX_URLS) {
            fail(job)
            return
        }
        queue.update(job.copy(status = UploadJob.Status.QUEUED, ticket = null, putRetries = 0))
        run(job.id) { issueAndHandOff(job.id) }
    }

    /** After a relaunch, for a job WorkManager no longer has: the same URL if still valid, else a new one. */
    private fun uploadAgain(jobId: String) {
        val job = queue.find(jobId) ?: return
        val ticket = job.ticket
        if (ticket != null && ticket.expiresAt > now().plusSeconds(30)) handOff(jobId) else newUrl(job)
    }

    /**
     * Safe to repeat. A confirm still failing after the retries stays `UPLOADED` for `ConfirmWorker` or
     * `recover()`; it is never uploaded again.
     */
    private suspend fun confirm(jobId: String) {
        var attempt = 0
        while (true) {
            val job = queue.find(jobId) ?: return
            if (job.status != UploadJob.Status.UPLOADED) return
            val photoId = job.ticket?.photoId ?: return
            try {
                api.confirmUpload(photoId)
                val current = queue.find(jobId) ?: return
                if (current.status != UploadJob.Status.UPLOADED) return
                deleteFile(current)
                queue.update(current.copy(status = UploadJob.Status.DONE, fileName = null))
                return
            } catch (e: ApiException) {
                when (e.error) {
                    ApiError.NETWORK, ApiError.RATE_LIMITED, ApiError.SERVER, ApiError.INVALID_REQUEST -> {
                        if (attempt >= RETRY_DELAYS_MILLIS.size) return
                        delay(RETRY_DELAYS_MILLIS[attempt])
                        attempt += 1
                    }
                    ApiError.SESSION_GONE, ApiError.UNAUTHORIZED -> {
                        sessionGone(job.sessionId)
                        return
                    }
                    else -> {
                        fail(queue.find(jobId) ?: job)
                        return
                    }
                }
            }
        }
    }

    // Helpers

    private fun sessionFinished(sessionId: String) {
        handleSessionFinished(sessionId)
        onSessionFinished?.invoke(sessionId)
    }

    private fun sessionGone(sessionId: String) {
        handleSessionEnded(sessionId)
        onSessionGone?.invoke(sessionId)
    }

    private fun discard(jobs: List<UploadJob>) {
        for (job in jobs) {
            work.remove(job.id)?.cancel()
            if (job.ticket != null) uploader.cancel(job.id)
            deleteFile(job)
        }
    }

    private fun fail(job: UploadJob) {
        deleteFile(job)
        queue.update(job.copy(status = UploadJob.Status.FAILED, fileName = null))
    }

    private fun deleteFile(job: UploadJob) {
        val name = job.fileName ?: return
        File(directory, name).delete()
    }

    /** Runs the job's next piece of work, replacing (and cancelling) the previous one. */
    private fun run(jobId: String, body: suspend () -> Unit) {
        work.remove(jobId)?.cancel()
        lateinit var job: Job
        job = scope.launch(start = CoroutineStart.LAZY) {
            try {
                body()
            } finally {
                if (work[jobId] === job) work.remove(jobId)
            }
        }
        work[jobId] = job
        job.start()
    }

    companion object {
        val RETRY_DELAYS_MILLIS = longArrayOf(1_000, 2_000, 4_000, 8_000, 15_000, 15_000, 15_000)
        val PUT_RETRY_DELAYS_MILLIS = longArrayOf(1_000, 2_000, 4_000)
        /** The first URL plus 3 new ones. */
        const val MAX_URLS = 4
        /** How long `ConfirmWorker` waits for one confirm round before asking WorkManager to retry. */
        const val SETTLE_WAIT_MILLIS = 90_000L
    }
}
