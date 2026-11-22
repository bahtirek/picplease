package app.picplease.helper

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.ServiceInfo
import androidx.work.ForegroundInfo

/**
 * The notification Android shows while an upload runs as a foreground service (expedited work before Android 12,
 * or when the system asks for it). Quiet: low importance, no sound.
 */
object UploadNotification {
    const val CHANNEL = "uploads"
    private const val ID = 2001

    fun createChannel(context: Context) {
        val channel = NotificationChannel(CHANNEL, "Sending photos", NotificationManager.IMPORTANCE_LOW)
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    fun foregroundInfo(context: Context): ForegroundInfo {
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle(HelperWording.SENDING)
            .setOngoing(true)
            .build()
        return ForegroundInfo(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    }
}
