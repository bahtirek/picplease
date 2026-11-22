package app.picplease.requester

import android.graphics.BitmapFactory
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Downloads photo bytes straight from the signed R2 URL (never through the API). */
interface DownloadServicing {
    /** Downloads to a temp file the caller owns. Cancelled with the calling coroutine or `cancelAll()`. */
    suspend fun download(url: String): File
    /** The file must decode as an image. */
    fun verify(file: File): Boolean
    fun cancelAll()
}

class DownloadFailed(val status: Int?) : IOException("download failed: $status")

class DownloadService(private val tempDir: File, private val timeoutMillis: Int = 60_000) : DownloadServicing {
    private val active = ConcurrentHashMap.newKeySet<HttpURLConnection>()

    override suspend fun download(url: String): File = coroutineScope {
        val connection = URL(url).openConnection() as HttpURLConnection
        active.add(connection)
        // A blocking read ignores coroutine cancellation; disconnecting makes it throw.
        val watcher = launch {
            try {
                awaitCancellation()
            } finally {
                connection.disconnect()
            }
        }
        try {
            withContext(Dispatchers.IO) {
                connection.connectTimeout = timeoutMillis
                connection.readTimeout = timeoutMillis
                connection.useCaches = false
                val status = connection.responseCode
                if (status != 200) throw DownloadFailed(status)
                tempDir.mkdirs()
                val target = File(tempDir, "${UUID.randomUUID()}.jpg")
                try {
                    connection.inputStream.use { input -> target.outputStream().use { input.copyTo(it) } }
                } catch (e: IOException) {
                    target.delete()
                    throw e
                }
                target
            }
        } finally {
            active.remove(connection)
            watcher.cancel()
        }
    }

    override fun verify(file: File): Boolean {
        val options = BitmapFactory.Options().apply { inSampleSize = 16 }
        val bitmap = BitmapFactory.decodeFile(file.path, options) ?: return false
        bitmap.recycle()
        return true
    }

    override fun cancelAll() {
        active.forEach { it.disconnect() }
    }
}
