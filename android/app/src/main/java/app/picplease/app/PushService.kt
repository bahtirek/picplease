package app.picplease.app

import com.google.firebase.messaging.FirebaseMessagingService
import kotlinx.coroutines.launch

/**
 * FCM token refreshes. Photo pushes carry a notification payload, so the system shows them while the app is
 * in the background; in the foreground the live connection already brings the photo, so nothing is shown.
 */
class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        val container = AppContainer.forBackgroundWork(this)
        container.scope.launch { container.push.onTokenRefreshed(token) }
    }
}
