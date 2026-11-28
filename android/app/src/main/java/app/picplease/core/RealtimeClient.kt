package app.picplease.core

import java.util.concurrent.TimeUnit
import kotlin.coroutines.cancellation.CancellationException
import kotlin.math.min
import kotlin.math.pow
import kotlin.random.Random
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.ProducerScope
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

/** The socket was closed. `code` is the WebSocket close code (4401 bad auth, 4410 session gone), null if none. */
class WebSocketClosed(val code: Int?) : Exception("closed $code")

/** One WebSocket connection. `OkHttpWebSocketConnection` in the app, a fake in tests. */
interface WebSocketConnection {
    suspend fun send(text: String)
    /** Next text message. Throws `WebSocketClosed` when the socket closes. */
    suspend fun receive(): String
    /** Sends a ping and waits for the pong. Throws if none comes in time. */
    suspend fun ping()
    fun close()
}

fun interface WebSocketConnector {
    fun connect(url: String): WebSocketConnection
}

/** What the stream gives the stores. */
sealed interface RealtimeEvent {
    data class Message(val event: WireEvent) : RealtimeEvent

    /** The connection dropped; a reconnect follows (and a fresh snapshot after it). */
    data object Disconnected : RealtimeEvent

    /** Closed with 4410, or no token stored. The stream ends; do not reconnect. */
    data object SessionGone : RealtimeEvent
}

/**
 * Plain WebSocket to `/ws`. Sends `{type:"auth", token}` first, reconnects with backoff from 1 to 30 s with
 * jitter, never after close code 4410. Never logs the token.
 *
 * @param heartbeatIntervalMillis how often this client pings; null leaves the heartbeat to the connection
 *   (OkHttp's own ping interval, which drops the socket on a missing pong).
 * @param jitter factor applied to each backoff delay; the default spreads it over 50 to 100 %.
 */
class RealtimeClient(
    config: AppConfig,
    private val role: Role,
    private val tokens: TokenStore,
    private val connector: WebSocketConnector,
    private val heartbeatIntervalMillis: Long? = null,
    private val jitter: () -> Double = { Random.nextDouble(0.5, 1.0) },
) {
    private val url = config.realtimeUrl
    private val minDelay = config.reconnectMinDelaySeconds
    private val maxDelay = config.reconnectMaxDelaySeconds

    /** Connects and keeps reconnecting until the collector stops or the session is gone. */
    fun events(): Flow<RealtimeEvent> = channelFlow {
        var attempt = 0
        while (isActive) {
            val token = tokens.load(role)
            if (token == null) {
                send(RealtimeEvent.SessionGone)
                return@channelFlow
            }
            val connection = connector.connect(url)
            val closeCode = try {
                runConnection(connection, token) { attempt = 0 }
            } finally {
                connection.close()
            }
            if (closeCode == SESSION_GONE_CLOSE_CODE) {
                send(RealtimeEvent.SessionGone)
                return@channelFlow
            }
            send(RealtimeEvent.Disconnected)
            val seconds = min(maxDelay, backoff(attempt) * jitter())
            attempt += 1
            delay((seconds * 1000).toLong())
        }
    }

    /** Delay before reconnect attempt `attempt` (0 based), before jitter: 1, 2, 4 ... capped at 30. */
    fun backoff(attempt: Int): Double = backoff(attempt, minDelay, maxDelay)

    /** Runs one connection until it ends. Returns the close code, or null for any other failure. */
    private suspend fun ProducerScope<RealtimeEvent>.runConnection(
        connection: WebSocketConnection,
        token: String,
        onSnapshot: () -> Unit,
    ): Int? = coroutineScope {
        val heartbeat = heartbeatIntervalMillis?.let { interval ->
            launch {
                while (true) {
                    delay(interval)
                    try {
                        connection.ping()
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        connection.close()
                        return@launch
                    }
                }
            }
        }
        try {
            val auth = buildJsonObject {
                put("type", JsonPrimitive("auth"))
                put("token", JsonPrimitive(token))
            }
            connection.send(auth.toString())
            while (true) {
                val event = WireEvent.decode(connection.receive()) ?: continue
                if (event is WireEvent.Snapshot) onSnapshot()
                send(RealtimeEvent.Message(event))
            }
            @Suppress("UNREACHABLE_CODE") null
        } catch (e: WebSocketClosed) {
            e.code
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        } finally {
            heartbeat?.cancel()
        }
    }

    companion object {
        const val SESSION_GONE_CLOSE_CODE = 4410

        /** The same schedule for other retries (the requester's stop call), in seconds. */
        fun backoff(attempt: Int, minDelay: Double = 1.0, maxDelay: Double = 30.0): Double =
            min(maxDelay, minDelay * 2.0.pow(min(attempt, 16)))
    }
}

/** OkHttp WebSocket. OkHttp sends pings every `pingIntervalSeconds` and fails the socket on a missing pong. */
class OkHttpWebSocketConnector(pingIntervalSeconds: Long) : WebSocketConnector {
    private val client = OkHttpClient.Builder()
        .pingInterval(pingIntervalSeconds, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()

    override fun connect(url: String): WebSocketConnection = OkHttpWebSocketConnection(client, url)
}

private class OkHttpWebSocketConnection(client: OkHttpClient, url: String) : WebSocketConnection {
    private val incoming = Channel<String>(Channel.UNLIMITED)
    private val socket: WebSocket = client.newWebSocket(
        Request.Builder().url(url).build(),
        object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                incoming.trySend(text)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                incoming.close(WebSocketClosed(code))
                webSocket.close(code, null)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                incoming.close(WebSocketClosed(code))
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                incoming.close(WebSocketClosed(null))
            }
        },
    )

    override suspend fun send(text: String) {
        if (!socket.send(text)) throw WebSocketClosed(null)
    }

    override suspend fun receive(): String = incoming.receive()

    /** OkHttp pings on its own (see the connector). */
    override suspend fun ping() = Unit

    override fun close() {
        socket.close(1000, null)
        incoming.close(WebSocketClosed(null))
    }
}
