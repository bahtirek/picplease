package app.picplease.core

import java.time.Instant
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json

// Mirrors the schemas in backend/openapi.json (hand-written, owner decision). Unknown response fields
// are ignored (`ApiJson.ignoreUnknownKeys`).

@Serializable
enum class Role {
    @SerialName("requester") REQUESTER,
    @SerialName("helper") HELPER;

    val wireName: String get() = name.lowercase()
}

@Serializable
enum class SessionState {
    @SerialName("pending") PENDING,
    @SerialName("claimed") CLAIMED,
    @SerialName("finished") FINISHED,
    @SerialName("stopped") STOPPED,
    @SerialName("revoked") REVOKED,
    @SerialName("expired") EXPIRED,
    @SerialName("closed") CLOSED,
}

@Serializable
data class SessionLimits(
    val maxInFlight: Int,
    val maxPhotoBytes: Int,
    val uploadUrlTtlSeconds: Int,
    val downloadUrlTtlSeconds: Int,
) {
    companion object {
        /** The documented limits: 5 in flight, 5 MB, 600 s upload and download URLs. */
        val FALLBACK = SessionLimits(5, 5 * 1024 * 1024, 600, 600)
    }
}

/** `POST /sessions`. `requesterToken` is a secret: store it in TokenStore, never log it. */
@Serializable
data class CreatedSession(
    val sessionId: String,
    val link: String,
    val qrPngBase64: String,
    val requesterToken: String,
    @Serializable(InstantSerializer::class) val expiresAt: Instant,
    val limits: SessionLimits,
) {
    override fun toString() = "CreatedSession(sessionId=$sessionId)"
}

/** `POST /sessions/:id/claim`. `helperToken` is a secret. */
@Serializable
data class ClaimedSession(val sessionId: String, val helperToken: String, val limits: SessionLimits) {
    override fun toString() = "ClaimedSession(sessionId=$sessionId)"
}

/** Status, revoke, finish and resume responses. */
@Serializable
data class SessionStatus(
    val sessionId: String,
    val state: SessionState,
    @Serializable(InstantSerializer::class) val createdAt: Instant,
    @Serializable(InstantSerializer::class) val expiresAt: Instant,
    @Serializable(InstantSerializer::class) val claimedAt: Instant? = null,
    @Serializable(InstantSerializer::class) val finishedAt: Instant? = null,
    @Serializable(InstantSerializer::class) val closedAt: Instant? = null,
    @Serializable(InstantSerializer::class) val revokedAt: Instant? = null,
    /** Set once the requester stopped (backend slice 10). */
    @Serializable(InstantSerializer::class) val stoppedAt: Instant? = null,
)

@Serializable
data class PendingPhoto(
    val photoId: String,
    val sizeBytes: Int,
    @Serializable(InstantSerializer::class) val uploadedAt: Instant,
)

/** `GET /sessions/:id/photos`: oldest first. `uploading`: URL issued, not confirmed (0 from an older server). */
@Serializable
data class PendingPhotos(val state: SessionState, val photos: List<PendingPhoto>, val uploading: Int = 0)

/** `GET /photos/:id/download`: signed GET URL, valid for `downloadUrlTtlSeconds`. */
@Serializable
data class DownloadUrl(
    val photoId: String,
    val url: String,
    @Serializable(InstantSerializer::class) val expiresAt: Instant,
)

/** `POST /sessions/:id/photos`: send `headers` with the PUT exactly as given. */
@Serializable
data class UploadTicket(
    val photoId: String,
    val url: String,
    val headers: Map<String, String>,
    @Serializable(InstantSerializer::class) val expiresAt: Instant,
)

@Serializable
enum class DevicePlatform {
    @SerialName("ios") IOS,
    @SerialName("android") ANDROID,
}

/** The `{ code, message }` body every API error carries. */
@Serializable
internal data class ErrorBody(val code: String? = null)

@Serializable internal data class ClaimBody(val secret: String)

@Serializable internal data class FinishBody(val graceSeconds: Int? = null)

@Serializable internal data class IssueUploadBody(val contentType: String)

@Serializable internal data class RegisterDeviceBody(val platform: DevicePlatform, val pushToken: String)

/** ISO 8601, with or without fractional seconds (the server sends milliseconds). */
object InstantSerializer : KSerializer<Instant> {
    override val descriptor = PrimitiveSerialDescriptor("Instant", PrimitiveKind.STRING)

    override fun deserialize(decoder: Decoder): Instant = Instant.parse(decoder.decodeString())

    override fun serialize(encoder: Encoder, value: Instant) = encoder.encodeString(value.toString())
}

val ApiJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
}
