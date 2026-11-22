package app.picplease.core

import java.io.IOException
import java.time.Instant
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.channels.Channel

class MemoryTokenStore : TokenStore {
    val values = mutableMapOf<Role, String>()
    override fun save(token: String, role: Role) { values[role] = token }
    override fun load(role: Role) = values[role]
    override fun clear(role: Role) { values.remove(role) }
    override fun clearAll() = values.clear()
}

/** Answers each request with the next queued response; records requests. */
class FakeTransport : HttpTransport {
    val requests = mutableListOf<HttpRequest>()
    private val answers = ArrayDeque<() -> HttpResponse>()

    fun answer(status: Int, body: String = "") = answers.addLast { HttpResponse(status, body) }
    fun fail(error: IOException) = answers.addLast { throw error }

    override suspend fun send(request: HttpRequest): HttpResponse {
        requests += request
        return answers.removeFirst()()
    }
}

val T0: Instant = Instant.parse("2026-11-21T10:00:00Z")

fun statusJson(id: String = "s1", state: String = "claimed") =
    """{"sessionId":"$id","state":"$state","createdAt":"2026-11-21T10:00:00.000Z","expiresAt":"2026-11-21T10:10:00.000Z","claimedAt":null}"""

fun sessionStatus(id: String = "s1", state: SessionState = SessionState.CLAIMED) =
    SessionStatus(id, state, T0, T0.plusSeconds(600))

/** One scripted WebSocket connection. */
class FakeWebSocket : WebSocketConnection {
    val sent = mutableListOf<String>()
    private val incoming = Channel<String>(Channel.UNLIMITED)
    var pingFails = false
    var closed = false
    val pings = CompletableDeferred<Unit>()

    fun push(text: String) = incoming.trySend(text)

    /** The server closes the socket with `code`. */
    fun serverClose(code: Int?) = incoming.close(WebSocketClosed(code))

    override suspend fun send(text: String) { sent += text }
    override suspend fun receive(): String = incoming.receive()
    override suspend fun ping() {
        pings.complete(Unit)
        if (pingFails) throw IOException("no pong")
    }
    override fun close() {
        closed = true
        incoming.close(WebSocketClosed(null))
    }
}

/** Hands out the scripted sockets in order and records each connect. */
class FakeConnector(vararg sockets: FakeWebSocket) : WebSocketConnector {
    private val queue = ArrayDeque(sockets.toList())
    val connected = mutableListOf<FakeWebSocket>()
    override fun connect(url: String): WebSocketConnection =
        (queue.removeFirstOrNull() ?: FakeWebSocket()).also { connected += it }
}
