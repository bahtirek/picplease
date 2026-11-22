package app.picplease.app

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import app.picplease.helper.UploadNotification
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import kotlinx.coroutines.launch

class PicPleaseApp : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        createNotificationChannel()
        UploadNotification.createChannel(this)
        val requester = container.requester
        val helper = container.helper
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) {
                requester.enterForeground()
                container.scope.launch { helper.enterForeground() }
            }

            override fun onStop(owner: LifecycleOwner) {
                requester.enterBackground()
                helper.enterBackground()
            }
        })
        // A live session from before a crash or kill resumes; a stale token is cleared. The helper first recovers
        // uploads left on disk. Slice 8c moves both into SessionRestorer.
        container.scope.launch { requester.restore() }
        container.scope.launch { helper.restore() }
    }

    /** FCM shows photo pushes on this channel (manifest: default_notification_channel_id). */
    private fun createNotificationChannel() {
        val channel = NotificationChannel(PHOTOS_CHANNEL, "Photos", NotificationManager.IMPORTANCE_HIGH)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    companion object {
        const val PHOTOS_CHANNEL = "photos"
    }
}
