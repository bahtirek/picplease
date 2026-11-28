package app.picplease.requester

import app.picplease.core.ApiError
import app.picplease.core.ApiException
import app.picplease.core.CreatedSession
import app.picplease.core.RealtimeClient
import app.picplease.core.RealtimeEvent
import app.picplease.core.RequesterApi
import app.picplease.core.Role
import app.picplease.core.SessionState
import app.picplease.core.SessionStatus
import app.picplease.core.TokenStore
import app.picplease.core.WireEvent
import app.picplease.core.sessionId
import java.time.Duration
import java.time.Instant
import java.util.Base64
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * The requester's screen state (docs/mobile/requester.md). Named `RequesterState` (the brief's
 * `SessionState`) so it does not clash with the server's `SessionState`.
 */
sealed interface RequesterState {
    data object Idle : RequesterState
    data object Creating : RequesterState
    data class ShowingQR(val qr: QRCode) : RequesterState
    data object NobodyScanned : RequesterState
    data object Claimed : RequesterState
    data object Receiving : RequesterState
    /** The stop call is on its way; Stop is hidden. */
    data object Stopping : RequesterState
    /** Stopped: still receiving what the helper already sent, Stop hidden, until the window closes. */
    data object Stopped : RequesterState
    data class Summary(val received: Int) : RequesterState
    data class Failed(val error: ApiError) : RequesterState
}

class QRCode(val sessionId: String, val link: String, val png: ByteArray, val expiresAt: Instant) {
    override fun equals(other: Any?) = other is QRCode && other.sessionId == sessionId
    override fun hashCode() = sessionId.hashCode()
}

/**
 * Owns the requester session: create, QR, claim, receiving, stop, summary, restore. Runs on `scope`, which
 * must be single threaded (the main thread in the app).
 */
class RequesterSessionStore(
    private val api: RequesterApi,
    private val tokens: TokenStore,
    private val push: PushRegistering,
    private val ledger: PhotoLedger,
    private val scope: CoroutineScope,
    private val realtime: () -> Flow<RealtimeEvent>,
    private val makeReceiving: (String) -> ReceivingControlling,
    private val now: () -> Instant = Instant::now,
    private val stopPending: StopPending = InMemoryStopPending(),
) {
    private val _state = MutableStateFlow<RequesterState>(RequesterState.Idle)
    val state: StateFlow<RequesterState> = _state.asStateFlow()
    private var current: RequesterState
        get() = _state.value
        set(value) {
            _state.value = value
        }

    var sessionId: String? = null
        private set

    /** The receiving side for the current session; set once a session exists. */
    var receiving: ReceivingControlling? = null
        private set

    private var eventsJob: Job? = null
    private var countdownJob: Job? = null
    private var stopRetryJob: Job? = null

    // Actions

    /** Home: "Ask someone nearby". */
    suspend fun startAsking() {
        when (current) {
            RequesterState.Idle, is RequesterState.Failed, RequesterState.NobodyScanned -> Unit
            else -> return
        }
        current = RequesterState.Creating
        val created: CreatedSession = try {
            api.createSession()
        } catch (e: ApiException) {
            current = RequesterState.Failed(e.error)
            return
        }
        try {
            tokens.save(created.requesterToken, Role.REQUESTER)
        } catch (e: Exception) {
            current = RequesterState.Failed(ApiError.SERVER)
            return
        }
        sessionId = created.sessionId
        receiving = makeReceiving(created.sessionId)
        val png = runCatching { Base64.getDecoder().decode(created.qrPngBase64) }.getOrDefault(ByteArray(0))
        current = RequesterState.ShowingQR(QRCode(created.sessionId, created.link, png, created.expiresAt))
        connect()
        startCountdown(created.expiresAt)
        val id = created.sessionId
        scope.launch { push.registerForSession(id) }
    }

    /** "Nobody scanned" → "Try again": a fresh session. */
    suspend fun tryAgain() {
        endSession()
        receiving = null
        current = RequesterState.Idle
        startAsking()
    }

    /** Leaves the QR screen before anyone scanned. */
    suspend fun cancelAsking() {
        val id = sessionId
        if (current !is RequesterState.ShowingQR || id == null) return
        runCatching { api.revokeSession(id) }
        endSession()
        receiving = null
        current = RequesterState.Idle
    }

    /**
     * Stop sheet confirmed (owner decision 2026-11-26): call stop and cancel nothing. Downloads go on and photos
     * already on the server are still fetched; the summary shows when the window closes.
     */
    suspend fun stopReceiving() {
        val id = sessionId
        if ((current != RequesterState.Claimed && current != RequesterState.Receiving) || id == null) return
        current = RequesterState.Stopping
        stopPending.set(id)
        sendStop(id, attempt = 0)
    }

    /** Summary → Done. */
    fun finishAndReset() {
        endSession()
        runCatching { ledger.clear() }
        receiving = null
        sessionId = null
        current = RequesterState.Idle
    }

    /** On launch: a stored token for a live session resumes receiving; anything else is cleared. */
    suspend fun restore() {
        if (current != RequesterState.Idle) return
        val id = tokens.sessionId(Role.REQUESTER) ?: return
        val status: SessionStatus = try {
            api.getStatus(id, Role.REQUESTER)
        } catch (e: ApiException) {
            if (e.error != ApiError.NETWORK) clearStoredSession()
            return // On a network error keep the token; the next launch tries again.
        }
        when (status.state) {
            SessionState.CLAIMED, SessionState.FINISHED, SessionState.STOPPED -> {
                sessionId = id
                receiving = makeReceiving(id)
                val stopped = status.state == SessionState.STOPPED
                val stopUnanswered = !stopped && stopPending.get() == id
                if (stopped) stopPending.clear()
                current = if (stopped || stopUnanswered) RequesterState.Stopped else RequesterState.Claimed
                connect()
                if (stopUnanswered) sendStop(id, attempt = 0)
            }
            SessionState.PENDING -> {
                // The QR cannot be shown again (the link is not stored), so end it.
                runCatching { api.revokeSession(id) }
                clearStoredSession()
            }
            SessionState.EXPIRED, SessionState.REVOKED, SessionState.CLOSED -> clearStoredSession()
        }
    }

    // Lifecycle

    /**
     * The app went to the background: close the live connection, so the server sees the requester gone at
     * once and pushes for the next photo instead of waiting for a missed heartbeat.
     */
    fun enterBackground() {
        if (!isLive) return
        // The stop is retried while the app is open, and again in the foreground.
        stopRetryJob?.cancel()
        stopRetryJob = null
        if (eventsJob == null) return
        eventsJob?.cancel()
        eventsJob = null
    }

    /** Back in the foreground: reconnect. The snapshot after connecting brings photos sent meanwhile. */
    fun enterForeground() {
        if (!isLive) return
        val id = sessionId
        if (id != null && current == RequesterState.Stopped && stopRetryJob == null && stopPending.get() == id) {
            scheduleStopRetry(id, attempt = 0, delaySeconds = 0.0)
        }
        if (eventsJob != null) return
        connect()
    }

    // Events

    suspend fun handleEvent(event: RealtimeEvent) {
        when (event) {
            is RealtimeEvent.Message -> when (val wire = event.event) {
                is WireEvent.Snapshot -> applySnapshot(wire.snapshot)
                WireEvent.SessionClaimed -> if (current is RequesterState.ShowingQR) {
                    countdownJob?.cancel()
                    current = RequesterState.Claimed
                }
                is WireEvent.PhotoReady -> {
                    if (!isLive) return
                    countdownJob?.cancel()
                    if (!isStopped) current = RequesterState.Receiving
                    receiving?.photoReady(wire.photoId)
                }
                WireEvent.SessionExpired -> if (current is RequesterState.ShowingQR) expire()
                is WireEvent.WindowClosed -> if (isReceiving) closeWindow()
                WireEvent.SessionEnded, WireEvent.SessionFinished -> Unit
            }
            RealtimeEvent.Disconnected -> Unit
            RealtimeEvent.SessionGone -> when {
                current is RequesterState.ShowingQR -> expire()
                isReceiving -> closeWindow()
            }
        }
    }

    suspend fun applySnapshot(snapshot: WireEvent.SnapshotData) {
        if (!isLive) return
        val pending = snapshot.pendingPhotos.orEmpty()
        when (snapshot.session.state) {
            SessionState.PENDING -> Unit
            SessionState.CLAIMED, SessionState.FINISHED -> {
                countdownJob?.cancel()
                if (current != RequesterState.Receiving && !isStopped) {
                    current = if (pending.isEmpty()) RequesterState.Claimed else RequesterState.Receiving
                }
                receiving?.apply(pending)
            }
            SessionState.STOPPED -> {
                // Also when the stop answer was lost: the server has it.
                countdownJob?.cancel()
                stopRetryJob?.cancel()
                stopRetryJob = null
                stopPending.clear()
                current = RequesterState.Stopped
                receiving?.apply(pending)
            }
            SessionState.EXPIRED -> if (current is RequesterState.ShowingQR) expire() else closeWindow()
            SessionState.REVOKED, SessionState.CLOSED -> closeWindow()
        }
    }

    // Private

    private val isLive: Boolean
        get() = current is RequesterState.ShowingQR || isReceiving

    /** After the claim, until the summary. */
    private val isReceiving: Boolean
        get() = current == RequesterState.Claimed || current == RequesterState.Receiving || isStopped

    private val isStopped: Boolean
        get() = current == RequesterState.Stopping || current == RequesterState.Stopped

    /**
     * One stop call. No answer keeps Stop hidden and retries with the realtime backoff; an answer of `closed`, or
     * a session already gone, goes to the summary.
     */
    private suspend fun sendStop(id: String, attempt: Int) {
        val status = try {
            api.stopSession(id)
        } catch (e: ApiException) {
            if (sessionId != id || !isStopped) return
            when (e.error) {
                ApiError.NETWORK, ApiError.SERVER, ApiError.RATE_LIMITED, ApiError.MALFORMED -> {
                    current = RequesterState.Stopped
                    scheduleStopRetry(id, attempt, RealtimeClient.backoff(attempt))
                }
                else -> closeWindow()
            }
            return
        }
        if (sessionId != id || !isStopped) return
        stopPending.clear()
        if (status.state == SessionState.CLOSED) closeWindow() else current = RequesterState.Stopped
    }

    private fun scheduleStopRetry(id: String, attempt: Int, delaySeconds: Double) {
        stopRetryJob?.cancel()
        stopRetryJob = scope.launch {
            delay((delaySeconds * 1000).toLong())
            stopRetryJob = null
            sendStop(id, attempt + 1)
        }
    }

    private fun connect() {
        eventsJob?.cancel()
        val events = realtime()
        eventsJob = scope.launch { events.collect { handleEvent(it) } }
    }

    private fun startCountdown(expiresAt: Instant) {
        countdownJob?.cancel()
        val wait = Duration.between(now(), expiresAt).toMillis().coerceAtLeast(0)
        countdownJob = scope.launch {
            delay(wait)
            countdownReachedZero()
        }
    }

    /** The countdown is display only: at zero, ask the server before showing "Nobody scanned". */
    private suspend fun countdownReachedZero() {
        for (check in 0..RECHECK_LIMIT) {
            val id = sessionId
            if (current !is RequesterState.ShowingQR || id == null) return
            val status = try {
                api.getStatus(id, Role.REQUESTER)
            } catch (e: ApiException) {
                null
            }
            if (current !is RequesterState.ShowingQR) return
            when (status?.state) {
                SessionState.CLAIMED, SessionState.FINISHED, SessionState.STOPPED -> {
                    current = RequesterState.Claimed
                    return
                }
                SessionState.EXPIRED, SessionState.REVOKED, SessionState.CLOSED -> {
                    expire()
                    return
                }
                SessionState.PENDING, null -> {
                    if (check == RECHECK_LIMIT) {
                        expire()
                        return
                    }
                    delay(RECHECK_DELAY_MILLIS)
                }
            }
        }
    }

    private fun expire() {
        endSession()
        receiving = null
        current = RequesterState.NobodyScanned
    }

    private suspend fun closeWindow() {
        receiving?.close()
        endSession()
        current = RequesterState.Summary(receiving?.savedCount ?: 0)
    }

    /** Stops the connection and countdown and forgets the token. */
    private fun endSession() {
        eventsJob?.cancel()
        eventsJob = null
        countdownJob?.cancel()
        countdownJob = null
        stopRetryJob?.cancel()
        stopRetryJob = null
        stopPending.clear()
        runCatching { tokens.clear(Role.REQUESTER) }
    }

    private fun clearStoredSession() {
        stopPending.clear()
        runCatching { tokens.clear(Role.REQUESTER) }
        runCatching { ledger.clear() }
    }

    companion object {
        /**
         * How often, and how many times, to ask the server again when the countdown hits zero but the session
         * still reads `pending` (the expiry job may run a moment later).
         */
        const val RECHECK_DELAY_MILLIS = 3_000L
        const val RECHECK_LIMIT = 5
    }
}
