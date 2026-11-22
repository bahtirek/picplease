package app.picplease.helper

import java.net.URI
import java.net.URISyntaxException

/** A pairing link read from a QR code or opened as a link. */
data class SessionLink(val sessionId: String, val secret: String) {
    override fun toString() = "SessionLink(sessionId=$sessionId)"
}

/** `https://picplease.app/s/{sessionId}#{secret}` (docs/mobile/decisions.md). The secret is the fragment. */
object SessionLinkParser {
    private val uuid = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
    private val base64Url = Regex("^[A-Za-z0-9_-]{1,200}$")

    /** Same rules as the web page and iOS: a UUID session id and a base64url secret of 1 to 200 characters. */
    fun parse(text: String, host: String): SessionLink? {
        val uri = try {
            URI(text.trim())
        } catch (e: URISyntaxException) {
            return null
        }
        if (!uri.scheme.equals("https", ignoreCase = true)) return null
        if (!uri.host.equals(host, ignoreCase = true)) return null
        if (uri.rawQuery != null) return null
        val parts = (uri.rawPath ?: return null).split('/').filter { it.isNotEmpty() }
        if (parts.size != 2 || parts[0] != "s" || !uuid.matches(parts[1])) return null
        val secret = uri.rawFragment ?: return null
        if (!base64Url.matches(secret)) return null
        return SessionLink(parts[1].lowercase(), secret)
    }
}
