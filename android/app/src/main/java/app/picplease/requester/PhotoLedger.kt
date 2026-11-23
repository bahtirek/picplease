package app.picplease.requester

import app.picplease.core.ApiJson
import java.io.File
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer

/** Where a received photo was saved. */
@Serializable
sealed interface SavedLocation {
    /** MediaStore item (`content://` URI). */
    @Serializable @SerialName("cameraRoll") data class CameraRoll(val uri: String) : SavedLocation

    /** In-app gallery file name (saving to the camera roll failed). */
    @Serializable @SerialName("gallery") data class Gallery(val fileName: String) : SavedLocation
}

/**
 * Local record of received photos, written to disk on every change so a crash between saving and
 * acknowledging never saves the same photo twice (docs/mobile/requester.md, steps 1 and 6).
 */
class PhotoLedger(private val file: File) {
    @Serializable
    enum class Status { @SerialName("saved") SAVED, @SerialName("acknowledged") ACKNOWLEDGED }

    /** `savedAt` (epoch ms) orders the Receiving list; `removed` hides a photo the user removed. */
    @Serializable
    data class Entry(
        val photoId: String,
        val sessionId: String,
        val status: Status,
        val location: SavedLocation,
        val savedAt: Long = 0,
        val removed: Boolean = false,
    )

    private val serializer = MapSerializer(String.serializer(), Entry.serializer())
    private var entries: Map<String, Entry> = runCatching {
        ApiJson.decodeFromString(serializer, file.readText())
    }.getOrDefault(emptyMap())

    @Synchronized fun status(photoId: String): Status? = entries[photoId]?.status

    @Synchronized fun entry(photoId: String): Entry? = entries[photoId]

    fun markSaved(
        photoId: String,
        sessionId: String,
        location: SavedLocation,
        savedAt: Long = System.currentTimeMillis(),
    ) = mutate {
        it[photoId] = Entry(photoId, sessionId, Status.SAVED, location, savedAt)
    }

    /** The user removed the saved photo: it stays recorded (never saved again) but leaves the list. */
    fun markRemoved(photoId: String) = mutate { map ->
        map[photoId]?.let { map[photoId] = it.copy(removed = true) }
    }

    /** Every photo saved for the session, oldest first, so Receiving shows them again after a restart. */
    @Synchronized
    fun received(sessionId: String): List<Entry> =
        entries.values.filter { it.sessionId == sessionId }.sortedWith(compareBy({ it.savedAt }, { it.photoId }))

    fun markAcknowledged(photoId: String) = mutate { map ->
        map[photoId]?.let { map[photoId] = it.copy(status = Status.ACKNOWLEDGED) }
    }

    /** Saved but not yet acknowledged, for one session. */
    @Synchronized
    fun unacknowledged(sessionId: String): List<Entry> =
        entries.values.filter { it.sessionId == sessionId && it.status == Status.SAVED }.sortedBy { it.photoId }

    fun clear() = mutate { it.clear() }

    /** Writes a temp file and renames it over the old one, so a crash never leaves half a file. */
    @Synchronized
    private fun mutate(change: (MutableMap<String, Entry>) -> Unit) {
        val next = entries.toMutableMap().also(change)
        file.parentFile?.mkdirs()
        val temp = File(file.parentFile, "${file.name}.tmp")
        temp.writeText(ApiJson.encodeToString(serializer, next))
        if (!temp.renameTo(file)) error("Ledger not written")
        entries = next
    }
}
