package app.picplease.requester

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import app.picplease.core.DevicePlatform
import app.picplease.core.RequesterApi
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

/** What the session store needs from push. */
fun interface PushRegistering {
    /**
     * Asks for notification permission (once) and registers the device token for the session.
     * Never throws: push is a nice-to-have, the app works without it.
     */
    suspend fun registerForSession(sessionId: String)
}

/**
 * FCM. Off when the app has no Firebase config (no google-services.json at build time). The permission
 * prompt (Android 13 and later) needs an activity: `MainActivity` sets `permissionPrompt`.
 */
class PushRegistrar(private val context: Context, private val api: RequesterApi) : PushRegistering {
    /** Shows the system prompt and returns whether notifications are allowed. Null while no activity is up. */
    @Volatile var permissionPrompt: (suspend () -> Boolean)? = null

    @Volatile private var activeSessionId: String? = null

    override suspend fun registerForSession(sessionId: String) {
        activeSessionId = sessionId
        if (!requestPermission()) return
        val token = currentToken() ?: return
        runCatching { api.registerDevice(sessionId, DevicePlatform.ANDROID, token) }
    }

    suspend fun requestPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        if (granted) return true
        return permissionPrompt?.invoke() ?: false
    }

    /** The FCM token, or null when Firebase is not set up or the token does not come within 10 seconds. */
    suspend fun currentToken(): String? {
        if (FirebaseApp.getApps(context).isEmpty()) return null
        return withTimeoutOrNull(10_000) {
            suspendCancellableCoroutine { done ->
                FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                    done.resume(if (task.isSuccessful) task.result else null)
                }
            }
        }
    }

    /** Stop sending this session's token after it ends. */
    fun sessionEnded() {
        activeSessionId = null
    }

    /** From `PushService.onNewToken`. */
    suspend fun onTokenRefreshed(token: String) {
        val sessionId = activeSessionId ?: return
        runCatching { api.registerDevice(sessionId, DevicePlatform.ANDROID, token) }
    }
}
