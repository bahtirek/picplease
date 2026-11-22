package app.picplease.helper

import android.content.Context
import app.picplease.app.AppContainer
import app.picplease.core.ApiJson
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf

/**
 * Hands PUTs to WorkManager, so uploads continue with the app in the background (docs/mobile/helper.md). Each
 * job is one unique chain: `UploadWorker` (PUT the file with the signed headers, report the outcome to the
 * coordinator) then `ConfirmWorker` (make sure the upload is confirmed, retrying with backoff), both requiring a
 * network. A new hand-off of the same job replaces its chain. Force stop cancels running work; WorkManager
 * schedules it again at the next open and `recover()` picks up the rest.
 */
class WorkManagerUploader(private val context: Context) : BackgroundUploading {
    private var handler: ((String, UploadOutcome) -> Unit)? = null
    private val early = mutableListOf<Pair<String, UploadOutcome>>()

    override fun setHandler(handler: (jobId: String, outcome: UploadOutcome) -> Unit) {
        this.handler = handler
        val pending = early.toList()
        early.clear()
        pending.forEach { (jobId, outcome) -> handler(jobId, outcome) }
    }

    override fun start(jobId: String, file: File, ticket: UploadJob.Ticket) {
        val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
        val upload = OneTimeWorkRequestBuilder<UploadWorker>()
            .setInputData(
                workDataOf(
                    KEY_JOB to jobId,
                    KEY_FILE to file.path,
                    KEY_URL to ticket.url,
                    KEY_HEADERS to ApiJson.encodeToString(headersSerializer, ticket.headers),
                ),
            )
            .setConstraints(network)
            .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            .addTag(TAG_UPLOAD)
            .addTag(jobTag(jobId))
            .build()
        val confirm = OneTimeWorkRequestBuilder<ConfirmWorker>()
            .setInputData(workDataOf(KEY_JOB to jobId))
            .setConstraints(network)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .addTag(jobTag(jobId))
            .build()
        WorkManager.getInstance(context)
            .beginUniqueWork(uniqueName(jobId), ExistingWorkPolicy.REPLACE, upload)
            .then(confirm)
            .enqueue()
    }

    override fun cancel(jobId: String) {
        WorkManager.getInstance(context).cancelUniqueWork(uniqueName(jobId))
    }

    override suspend fun activeJobIds(): Set<String> =
        WorkManager.getInstance(context).getWorkInfosByTagFlow(TAG_UPLOAD).first()
            .filter { it.state == WorkInfo.State.ENQUEUED || it.state == WorkInfo.State.RUNNING || it.state == WorkInfo.State.BLOCKED }
            .mapNotNull { info -> info.tags.firstOrNull { it.startsWith(JOB_TAG_PREFIX) }?.removePrefix(JOB_TAG_PREFIX) }
            .toSet()

    /** From `UploadWorker`: hands the outcome to the coordinator on the main thread and waits until it is applied. */
    suspend fun report(jobId: String, outcome: UploadOutcome) = withContext(Dispatchers.Main) {
        handler?.invoke(jobId, outcome) ?: early.add(jobId to outcome)
    }

    companion object {
        const val KEY_JOB = "job"
        const val KEY_FILE = "file"
        const val KEY_URL = "url"
        const val KEY_HEADERS = "headers"
        const val TAG_UPLOAD = "upload"
        private const val JOB_TAG_PREFIX = "job:"
        val headersSerializer = MapSerializer(String.serializer(), String.serializer())

        fun uniqueName(jobId: String) = "upload-$jobId"
        fun jobTag(jobId: String) = "$JOB_TAG_PREFIX$jobId"
    }
}

/** PUTs one file to its signed R2 URL with the signed headers exactly as given, then reports the outcome. */
class UploadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val jobId = inputData.getString(WorkManagerUploader.KEY_JOB) ?: return Result.failure()
        val file = File(inputData.getString(WorkManagerUploader.KEY_FILE) ?: return Result.failure())
        val url = inputData.getString(WorkManagerUploader.KEY_URL) ?: return Result.failure()
        val headers = inputData.getString(WorkManagerUploader.KEY_HEADERS)
            ?.let { ApiJson.decodeFromString(WorkManagerUploader.headersSerializer, it) }
            .orEmpty()
        val outcome = put(file, url, headers)
        AppContainer.forBackgroundWork(applicationContext).uploader.report(jobId, outcome)
        return Result.success()
    }

    /** Before Android 12 expedited work runs as a foreground service and needs this notification. */
    override suspend fun getForegroundInfo(): ForegroundInfo = UploadNotification.foregroundInfo(applicationContext)

    private suspend fun put(file: File, url: String, headers: Map<String, String>): UploadOutcome =
        runInterruptible(Dispatchers.IO) {
            val connection = URL(url).openConnection() as HttpURLConnection
            try {
                connection.requestMethod = "PUT"
                connection.connectTimeout = TIMEOUT_MILLIS
                connection.readTimeout = TIMEOUT_MILLIS
                connection.useCaches = false
                connection.doOutput = true
                headers.forEach { (name, value) -> connection.setRequestProperty(name, value) }
                connection.setFixedLengthStreamingMode(file.length())
                file.inputStream().use { input -> connection.outputStream.use { input.copyTo(it) } }
                val status = connection.responseCode
                if (status in 200..299) UploadOutcome.Success else UploadOutcome.HttpStatus(status)
            } catch (e: IOException) {
                UploadOutcome.TransportError
            } finally {
                connection.disconnect()
            }
        }

    private companion object {
        const val TIMEOUT_MILLIS = 60_000
    }
}

/** Runs after the PUT: retries (with WorkManager's backoff) until the coordinator has the upload confirmed. */
class ConfirmWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val jobId = inputData.getString(WorkManagerUploader.KEY_JOB) ?: return Result.failure()
        val uploads = AppContainer.forBackgroundWork(applicationContext).uploads
        val settled = withContext(Dispatchers.Main) { uploads.settle(jobId) }
        return when {
            settled -> Result.success()
            // Left `UPLOADED` for `recover()` at the next open.
            runAttemptCount >= MAX_ATTEMPTS -> Result.success()
            else -> Result.retry()
        }
    }

    private companion object {
        const val MAX_ATTEMPTS = 8
    }
}
