package app.picplease.helper

import app.picplease.core.ApiError
import app.picplease.core.ApiException
import app.picplease.core.AppConfig
import app.picplease.core.ClaimedSession
import app.picplease.core.HelperApi
import app.picplease.core.RealtimeEvent
import app.picplease.core.Role
import app.picplease.core.SessionLimits
import app.picplease.core.SessionState
import app.picplease.core.SessionStatus
import app.picplease.core.TokenStore
import app.picplease.core.WireEvent
import app.picplease.core.sessionId
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** The helper's screen state (docs/mobile/helper.md). */
sealed interface HelperState {
    data object Idle : HelperState
    data object Scanning : HelperState
    data object Claiming : HelperState
    data object Shooting : HelperState
    /** Finished; photos may still be sending in the background. */
    data object WrappingUp : HelperState
    /** Finished and everything is sent. */
    data object Done : HelperState
    data class CodeProblem(val problem: HelperCodeProblem) : HelperState
    /** The requester stopped, or the session is otherwise gone (a modal). */
    data object Ended : HelperState
    data object CameraDenied : HelperState
}

enum class HelperCodeProblem {
    /** `ALREADY_CLAIMED`. */
    USED,
    /** Not our link, unknown, expired, revoked or finished. */
    INVALID,
    /** No connection or no usable answer. */
    OFFLINE;

    companion object {
        fun from(error: ApiError): HelperCodeProblem = when (error) {
            ApiError.ALREADY_CLAIMED -> USED
            ApiError.NETWORK, ApiError.RATE_LIMITED, ApiError.SERVER, ApiError.MALFORMED -> OFFLINE
            ApiError.NOT_FOUND, ApiError.SESSION_GONE, ApiError.SESSION_FINISHED, ApiError.UNAUTHORIZED,
            ApiError.INVALID_REQUEST, ApiError.UPLOAD_LIMIT_REACHED -> INVALID
        }
    }
}

/**
 * Owns the helper session: scan or link, claim, shooting, the three ways of finishing, restore. Runs on `scope`,
 * which must be single threaded (the main thread in the app).
 */
class HelperSessionStore(
    private val api: HelperApi,
    private val tokens: TokenStore,
    private val uploads: HelperUploads,
    private val lifecycle: LifecycleWatcher,
    config: AppConfig,
    private val scope: CoroutineScope,
    private val realtime: () -> Flow<RealtimeEvent>,
) {
    private val linkHost = config.linkHost
    private val fallbackLimits = config.fallbackLimits

    private val _state = MutableStateFlow<HelperState>(HelperState.Idle)
    val state: StateFlow<HelperState> = _state.asStateFlow()
    private var current: HelperState
        get() = _state.value
        set(value) {
            _state.value = value
        }

    var sessionId: String? = null
        private set

    private val _finishing = MutableStateFlow(false)
    /** Finish was tapped and the app waits for URLs (up to 10 s) before finishing. */
    val finishing: StateFlow<Boolean> = _finishing.asStateFlow()

    private var eventsJob: Job? = null
    private var drainJob: Job? = null

    init {
        uploads.onSessionFinished = { id -> if (sessionId == id && isActive) wrapUp() }
        uploads.onSessionGone = { id -> if (sessionId == id && isActive) end() }
    }

    // Actions

    /** Home: "Help someone". */
    fun startHelping() {
        if (current == HelperState.Idle) current = HelperState.Scanning
    }

    /** The scanner read a QR code. Anything that is not our link is a code problem. */
    suspend fun scanned(text: String) {
        if (current != HelperState.Scanning) return
        val link = SessionLinkParser.parse(text, linkHost)
        if (link == null) {
            current = HelperState.CodeProblem(HelperCodeProblem.INVALID)
            return
        }
        claim(link)
    }

    /** From a scan or a link opened while idle: claim, save the token, start the connection and uploads. */
    suspend fun claim(link: SessionLink) {
        if (current != HelperState.Idle && current != HelperState.Scanning) return
        current = HelperState.Claiming
        val claimed: ClaimedSession = try {
            api.claimSession(link.sessionId, link.secret)
        } catch (e: ApiException) {
            current = HelperState.CodeProblem(HelperCodeProblem.from(e.error))
            return
        }
        try {
            tokens.save(claimed.helperToken, Role.HELPER)
        } catch (e: Exception) {
            current = HelperState.CodeProblem(HelperCodeProblem.OFFLINE)
            return
        }
        begin(claimed.sessionId, claimed.limits)
    }

    /** A link for our domain and `/s/` path that does not parse (no secret, bad session id). */
    fun openedInvalidLink() {
        if (current == HelperState.Idle || current == HelperState.Scanning) {
            current = HelperState.CodeProblem(HelperCodeProblem.INVALID)
        }
    }

    /** The camera (scanner or shutter) is not allowed. */
    fun cameraDenied() {
        if (current == HelperState.Scanning || current == HelperState.Shooting) current = HelperState.CameraDenied
    }

    /** Way A: wait up to 10 s until every captured photo has its URL, finish now, then Wrap-up. */
    suspend fun finishTapped() {
        val id = sessionId
        if (current != HelperState.Shooting || _finishing.value || id == null) return
        _finishing.value = true
        try {
            uploads.stop()
            uploads.waitForUrls(FINISH_URL_WAIT_MILLIS)
            if (current != HelperState.Shooting) return
            try {
                api.requestFinish(id, null)
            } catch (e: ApiException) {
                if (e.error == ApiError.SESSION_GONE || e.error == ApiError.UNAUTHORIZED) {
                    end()
                    return
                }
                // Already finished, or no answer: the idle rule finishes it on the server.
            }
            if (current == HelperState.Shooting) wrapUp()
        } finally {
            _finishing.value = false
        }
    }

    fun enterBackground() {
        val id = sessionId
        if (current == HelperState.Shooting && id != null) lifecycle.didEnterBackground(id)
    }

    suspend fun enterForeground() {
        val id = sessionId
        if (current != HelperState.Shooting || id == null) return
        val result = lifecycle.willEnterForeground(id)
        if (current != HelperState.Shooting || sessionId != id) return
        when (result) {
            LifecycleWatcher.Return.KEEP_SHOOTING -> Unit
            LifecycleWatcher.Return.FINISHED -> wrapUp()
            LifecycleWatcher.Return.GONE -> end()
        }
    }

    /** Wrap-up or Done → Home. Uploads still running keep the token until they are confirmed. */
    fun doneTapped() {
        val id = sessionId
        if ((current == HelperState.WrappingUp || current == HelperState.Done) && id != null) leave(id)
    }

    /** Code problem, Session ended, Camera denied → Home. A session still claimed is finished. */
    suspend fun resetToHome() {
        when (current) {
            is HelperState.CodeProblem, HelperState.Ended, HelperState.Scanning -> Unit
            HelperState.CameraDenied -> sessionId?.let { id ->
                uploads.stop()
                try {
                    api.requestFinish(id, null)
                } catch (e: ApiException) {
                    // The idle rule finishes it on the server.
                }
            }
            else -> return
        }
        val id = sessionId
        if (id == null) current = HelperState.Idle else leave(id)
    }

    /** On launch: recover uploads, then pick up a stored session that is still live. */
    suspend fun restore() {
        uploads.recover()
        if (current != HelperState.Idle) return
        val id = tokens.sessionId(Role.HELPER) ?: return
        val status: SessionStatus = try {
            api.getStatus(id, Role.HELPER)
        } catch (e: ApiException) {
            if (e.error != ApiError.NETWORK) forget(id)
            return // On a network error keep the token; the next launch tries again.
        }
        if (current != HelperState.Idle) return
        when (status.state) {
            SessionState.CLAIMED -> {
                // The limits are not stored; the fallback matches what the server sends today.
                begin(id, fallbackLimits)
                // A grace finish sent before the app was killed may still be pending.
                val resumed = try {
                    api.resume(id).state
                } catch (e: ApiException) {
                    if (e.error == ApiError.SESSION_FINISHED) SessionState.FINISHED else null
                }
                if (resumed == SessionState.FINISHED && current == HelperState.Shooting) wrapUp()
            }
            SessionState.FINISHED -> {
                sessionId = id
                wrapUp()
            }
            SessionState.PENDING, SessionState.STOPPED, SessionState.EXPIRED, SessionState.REVOKED, SessionState.CLOSED ->
                forget(id)
        }
    }

    // Events

    fun handleEvent(event: RealtimeEvent) {
        when (event) {
            is RealtimeEvent.Message -> when (val wire = event.event) {
                is WireEvent.Snapshot -> applySnapshot(wire.snapshot)
                WireEvent.SessionEnded -> if (isActive) end()
                WireEvent.SessionFinished -> if (isActive) wrapUp()
                else -> Unit
            }
            RealtimeEvent.SessionGone -> if (isActive) end()
            RealtimeEvent.Disconnected -> Unit
        }
    }

    fun applySnapshot(snapshot: WireEvent.SnapshotData) {
        if (!isActive) return
        when (snapshot.session.state) {
            SessionState.PENDING, SessionState.CLAIMED -> Unit
            SessionState.FINISHED -> wrapUp()
            SessionState.STOPPED, SessionState.EXPIRED, SessionState.REVOKED, SessionState.CLOSED -> end()
        }
    }

    // Private

    /** Shooting, or on the camera-denied screen with the session still claimed. */
    private val isActive: Boolean
        get() = current == HelperState.Shooting || current == HelperState.CameraDenied

    private fun begin(id: String, limits: SessionLimits) {
        sessionId = id
        uploads.start(id, limits)
        current = HelperState.Shooting
        connect()
    }

    private fun connect() {
        eventsJob?.cancel()
        val events = realtime()
        eventsJob = scope.launch { events.collect { handleEvent(it) } }
    }

    /** Finished (any of the three ways): photos without a URL are dropped, the rest drain. */
    private fun wrapUp() {
        val id = sessionId ?: return
        stopLive()
        uploads.handleSessionFinished(id)
        if (uploads.counts.value.inFlight == 0) {
            current = HelperState.Done
            return
        }
        current = HelperState.WrappingUp
        drainJob?.cancel()
        drainJob = scope.launch {
            uploads.counts.first { it.inFlight == 0 }
            if (current == HelperState.WrappingUp) current = HelperState.Done
        }
    }

    /** Gone: discard everything and show the Session ended modal. */
    private fun end() {
        val id = sessionId ?: return
        stopLive()
        uploads.handleSessionEnded(id)
        runCatching { tokens.clear(Role.HELPER) }
        current = HelperState.Ended
    }

    /** Back to Home. The token is cleared now, or once the last upload of the session is confirmed. */
    private fun leave(id: String) {
        stopLive()
        drainJob?.cancel()
        drainJob = null
        sessionId = null
        current = HelperState.Idle
        scope.launch {
            uploads.counts.first { it.inFlight == 0 }
            // A new session may have been claimed meanwhile; its token is not ours to clear.
            if (tokens.sessionId(Role.HELPER) == id) runCatching { tokens.clear(Role.HELPER) }
            uploads.clear(id)
        }
    }

    private fun forget(id: String) {
        uploads.handleSessionEnded(id)
        uploads.clear(id)
        runCatching { tokens.clear(Role.HELPER) }
    }

    private fun stopLive() {
        eventsJob?.cancel()
        eventsJob = null
        lifecycle.reset()
        uploads.stop()
    }

    companion object {
        /** How long Finish waits for captured photos to get their URL. */
        const val FINISH_URL_WAIT_MILLIS = 10_000L
    }
}
