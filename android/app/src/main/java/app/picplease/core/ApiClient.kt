package app.picplease.core

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import kotlinx.serialization.KSerializer

data class HttpRequest(
    val method: String,
    val url: String,
    val headers: Map<String, String>,
    val body: String?,
    val timeoutMillis: Int,
)

data class HttpResponse(val status: Int, val body: String)

/** Sends one HTTP request. `UrlConnectionTransport` in the app, a fake in tests. Throws IOException on failure. */
fun interface HttpTransport {
    suspend fun send(request: HttpRequest): HttpResponse
}

/** `HttpURLConnection` (owner decision 2026-11-21: no HTTP library for plain REST). */
class UrlConnectionTransport : HttpTransport {
    override suspend fun send(request: HttpRequest): HttpResponse = runInterruptible(Dispatchers.IO) {
        val connection = URL(request.url).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = request.method
            connection.connectTimeout = request.timeoutMillis
            connection.readTimeout = request.timeoutMillis
            connection.useCaches = false
            request.headers.forEach { (name, value) -> connection.setRequestProperty(name, value) }
            if (request.body != null) {
                connection.doOutput = true
                connection.outputStream.use { it.write(request.body.toByteArray()) }
            }
            val status = connection.responseCode
            val stream = if (status >= 400) connection.errorStream else connection.inputStream
            val body = stream?.bufferedReader()?.use { it.readText() } ?: ""
            HttpResponse(status, body)
        } finally {
            connection.disconnect()
        }
    }
}

/**
 * Hand-written client for the PicPlease API (docs/backend/api-contract.md). Never retries on its own.
 * Picks the token by role on each call; never logs tokens. Photo bytes never go through here: upload and
 * download use the signed R2 URLs. Every call throws `ApiException`.
 */
class ApiClient(
    config: AppConfig,
    private val tokens: TokenStore,
    private val transport: HttpTransport = UrlConnectionTransport(),
) : RequesterApi, HelperApi {
    private val baseUrl = config.apiBaseUrl.trimEnd('/')
    private val timeout = config.requestTimeoutMillis

    // Requester

    override suspend fun createSession(): CreatedSession =
        call("POST", "sessions", auth = null, response = CreatedSession.serializer())

    /** Stop receiving: the helper can send no more; photos already uploaded are still delivered. */
    override suspend fun stopSession(sessionId: String): SessionStatus =
        call("POST", "sessions/${seg(sessionId)}/stop", Role.REQUESTER, SessionStatus.serializer())

    override suspend fun revokeSession(sessionId: String): SessionStatus =
        call("POST", "sessions/${seg(sessionId)}/revoke", Role.REQUESTER, SessionStatus.serializer())

    override suspend fun listPending(sessionId: String): PendingPhotos =
        call("GET", "sessions/${seg(sessionId)}/photos", Role.REQUESTER, PendingPhotos.serializer())

    override suspend fun getDownloadUrl(photoId: String): DownloadUrl =
        call("GET", "photos/${seg(photoId)}/download", Role.REQUESTER, DownloadUrl.serializer())

    /** Safe to repeat. `SESSION_GONE` counts as success (the window closed after the photo was saved). */
    override suspend fun acknowledge(photoId: String) {
        try {
            call<Unit>("POST", "photos/${seg(photoId)}/ack", Role.REQUESTER, null)
        } catch (e: ApiException) {
            if (e.error != ApiError.SESSION_GONE) throw e
        }
    }

    override suspend fun registerDevice(sessionId: String, platform: DevicePlatform, pushToken: String) {
        call<Unit>(
            "POST", "sessions/${seg(sessionId)}/device", Role.REQUESTER, null,
            ApiJson.encodeToString(RegisterDeviceBody.serializer(), RegisterDeviceBody(platform, pushToken)),
        )
    }

    // Either role

    override suspend fun getStatus(sessionId: String, role: Role): SessionStatus =
        call("GET", "sessions/${seg(sessionId)}", role, SessionStatus.serializer())

    // Helper

    /** No token. Not retried automatically: a retry after a lost answer would read `ALREADY_CLAIMED`. */
    override suspend fun claimSession(sessionId: String, secret: String): ClaimedSession =
        call(
            "POST", "sessions/${seg(sessionId)}/claim", null, ClaimedSession.serializer(),
            ApiJson.encodeToString(ClaimBody.serializer(), ClaimBody(secret)),
        )

    override suspend fun issueUploadUrl(sessionId: String): UploadTicket =
        call(
            "POST", "sessions/${seg(sessionId)}/photos", Role.HELPER, UploadTicket.serializer(),
            ApiJson.encodeToString(IssueUploadBody.serializer(), IssueUploadBody("image/jpeg")),
        )

    /** Safe to repeat. */
    override suspend fun confirmUpload(photoId: String) {
        call<Unit>("POST", "photos/${seg(photoId)}/confirm", Role.HELPER, null)
    }

    /** No grace finishes now; the server caps grace at 30 seconds. */
    override suspend fun requestFinish(sessionId: String, graceSeconds: Int?): SessionStatus =
        call(
            "POST", "sessions/${seg(sessionId)}/finish", Role.HELPER, SessionStatus.serializer(),
            ApiJson.encodeToString(FinishBody.serializer(), FinishBody(graceSeconds)),
        )

    override suspend fun resume(sessionId: String): SessionStatus =
        call("POST", "sessions/${seg(sessionId)}/resume", Role.HELPER, SessionStatus.serializer())

    // Plumbing

    private suspend fun <T> call(
        method: String,
        path: String,
        auth: Role?,
        response: KSerializer<T>?,
        body: String? = null,
    ): T {
        val headers = mutableMapOf("Accept" to "application/json")
        if (auth != null) {
            val token = tokens.load(auth) ?: throw ApiException(ApiError.UNAUTHORIZED)
            headers["Authorization"] = "Bearer $token"
        }
        if (body != null) headers["Content-Type"] = "application/json"

        val answer = try {
            transport.send(HttpRequest(method, "$baseUrl/$path", headers, body, timeout))
        } catch (e: IOException) {
            throw ApiException(ApiError.NETWORK)
        }
        if (answer.status !in 200..299) throw ApiException(ApiError.from(answer.status, answer.body))
        @Suppress("UNCHECKED_CAST")
        if (response == null) return Unit as T
        return try {
            ApiJson.decodeFromString(response, answer.body)
        } catch (e: IllegalArgumentException) {
            throw ApiException(ApiError.MALFORMED)
        }
    }

    private fun seg(value: String) = java.net.URLEncoder.encode(value, "UTF-8").replace("+", "%20")

}

/** The API calls the requester side uses. `ApiClient` in the app, a fake in tests. */
interface RequesterApi {
    suspend fun createSession(): CreatedSession
    suspend fun getStatus(sessionId: String, role: Role): SessionStatus
    suspend fun stopSession(sessionId: String): SessionStatus
    suspend fun revokeSession(sessionId: String): SessionStatus
    suspend fun listPending(sessionId: String): PendingPhotos
    suspend fun getDownloadUrl(photoId: String): DownloadUrl
    suspend fun acknowledge(photoId: String)
    suspend fun registerDevice(sessionId: String, platform: DevicePlatform, pushToken: String)
}

/** The API calls the helper side uses. */
interface HelperApi {
    suspend fun getStatus(sessionId: String, role: Role): SessionStatus
    suspend fun claimSession(sessionId: String, secret: String): ClaimedSession
    suspend fun issueUploadUrl(sessionId: String): UploadTicket
    suspend fun confirmUpload(photoId: String)
    suspend fun requestFinish(sessionId: String, graceSeconds: Int? = null): SessionStatus
    suspend fun resume(sessionId: String): SessionStatus
}
