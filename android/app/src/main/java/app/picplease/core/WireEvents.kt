package app.picplease.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive

/** Server messages on the WebSocket (docs/backend/protocol-and-events.md). Messages are `{ type, data }`. */
sealed interface WireEvent {
    /** Sent first after auth and after every reconnect. */
    data class Snapshot(val snapshot: SnapshotData) : WireEvent

    /** To the requester: the helper claimed. */
    data object SessionClaimed : WireEvent

    /** To the requester: a photo was uploaded and confirmed. */
    data class PhotoReady(val photoId: String) : WireEvent

    /** To the requester: nobody scanned in time. */
    data object SessionExpired : WireEvent

    /** To the requester: delivery window closed. */
    data class WindowClosed(val delivered: Int) : WireEvent

    /** To the helper: the requester stopped. */
    data object SessionEnded : WireEvent

    /** To the helper: finished by the idle rule or the grace timer. */
    data object SessionFinished : WireEvent

    @Serializable
    data class SnapshotData(
        val role: Role,
        val session: SessionStatus,
        /** Requester only. */
        val pendingPhotos: List<PendingPhoto>? = null,
    )

    companion object {
        /** Decodes one text message. Unknown types and malformed data give null and are ignored. */
        fun decode(text: String): WireEvent? = runCatching {
            val root = ApiJson.parseToJsonElement(text) as JsonObject
            val data = root["data"] as? JsonObject
            when (root["type"]?.jsonPrimitive?.content) {
                "snapshot" -> Snapshot(ApiJson.decodeFromJsonElement(SnapshotData.serializer(), data!!))
                "session.claimed" -> SessionClaimed
                "photo.ready" -> PhotoReady(data!!["photoId"]!!.jsonPrimitive.content)
                "session.expired" -> SessionExpired
                "window.closed" -> WindowClosed(data!!["delivered"]!!.jsonPrimitive.content.toInt())
                "session.ended" -> SessionEnded
                "session.finished" -> SessionFinished
                else -> null
            }
        }.getOrNull()
    }
}
