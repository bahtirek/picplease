package app.picplease.helper

import app.picplease.core.ApiError
import app.picplease.core.ApiException
import app.picplease.core.HelperApi
import app.picplease.core.Role
import app.picplease.core.SessionState
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.launch

/**
 * Way B of finishing (docs/mobile/helper.md): leaving the app sends `requestFinish(30)` once; coming back in under
 * 30 seconds calls `resume()`; later it checks the status and wraps up. Calls run one after another, so a quick
 * background-foreground flip never resumes before the finish went out, and repeated background events send one
 * finish. On Android the finish is best effort: it runs on `scope` while the process is still alive.
 */
class LifecycleWatcher(
    private val api: HelperApi,
    private val graceSeconds: Int,
    private val scope: CoroutineScope,
    private val now: () -> Instant = Instant::now,
) {
    enum class Return {
        /** Still claimed: keep shooting. */
        KEEP_SHOOTING,
        /** Finished while away: Wrap-up. */
        FINISHED,
        /** Revoked, expired or closed: Session ended. */
        GONE,
    }

    private var graceSentAt: Instant? = null
    private var last: Job? = null

    fun didEnterBackground(sessionId: String) {
        if (graceSentAt != null) return
        graceSentAt = now()
        val previous = last
        last = scope.launch {
            previous?.join()
            try {
                api.requestFinish(sessionId, graceSeconds)
            } catch (e: ApiException) {
                // No answer: the idle rule finishes it on the server; the return checks the status.
            }
        }
    }

    suspend fun willEnterForeground(sessionId: String): Return {
        val sentAt = graceSentAt ?: return Return.KEEP_SHOOTING
        graceSentAt = null
        val previous = last
        val task = scope.async {
            previous?.join()
            check(sessionId, Duration.between(sentAt, now()))
        }
        last = task
        return task.await()
    }

    /** Forget a sent grace (the session finished another way). */
    fun reset() {
        graceSentAt = null
    }

    private suspend fun check(sessionId: String, away: Duration): Return {
        if (away < Duration.ofSeconds(graceSeconds.toLong())) {
            return try {
                map(api.resume(sessionId).state)
            } catch (e: ApiException) {
                when (e.error) {
                    ApiError.SESSION_FINISHED -> Return.FINISHED
                    ApiError.SESSION_GONE, ApiError.UNAUTHORIZED -> Return.GONE
                    else -> Return.KEEP_SHOOTING // No answer: carry on; the realtime snapshot corrects it.
                }
            }
        }
        // Away longer than the grace: wrap up, as the web page does. A session still claimed (the grace finish did
        // not land, or the server has not run it yet) is finished now.
        return try {
            when (api.getStatus(sessionId, Role.HELPER).state) {
                SessionState.PENDING, SessionState.CLAIMED -> {
                    try {
                        api.requestFinish(sessionId, null)
                    } catch (e: ApiException) {
                        // Finished either way: the idle rule closes it on the server.
                    }
                    Return.FINISHED
                }
                SessionState.FINISHED -> Return.FINISHED
                SessionState.STOPPED, SessionState.REVOKED, SessionState.EXPIRED, SessionState.CLOSED -> Return.GONE
            }
        } catch (e: ApiException) {
            when (e.error) {
                ApiError.SESSION_GONE, ApiError.UNAUTHORIZED, ApiError.NOT_FOUND -> Return.GONE
                else -> Return.FINISHED
            }
        }
    }

    companion object {
        fun map(state: SessionState): Return = when (state) {
            SessionState.PENDING, SessionState.CLAIMED -> Return.KEEP_SHOOTING
            SessionState.FINISHED -> Return.FINISHED
            SessionState.STOPPED, SessionState.REVOKED, SessionState.EXPIRED, SessionState.CLOSED -> Return.GONE
        }
    }
}
