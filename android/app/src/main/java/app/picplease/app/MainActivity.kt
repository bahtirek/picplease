package app.picplease.app

import android.Manifest
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import app.picplease.app.NotificationRouter.Companion.PHOTO_READY
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private var permissionAnswer: CompletableDeferred<Boolean>? = null
    private val notificationPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            permissionAnswer?.complete(granted)
            permissionAnswer = null
        }

    private var cameraAnswer: CompletableDeferred<Boolean>? = null
    private val cameraPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            cameraAnswer?.complete(granted)
            cameraAnswer = null
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as PicPleaseApp).container
        container.push.permissionPrompt = {
            val answer = CompletableDeferred<Boolean>().also { permissionAnswer = it }
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            answer.await()
        }
        container.cameraAccess.prompt = {
            val answer = CompletableDeferred<Boolean>().also { cameraAnswer = it }
            cameraPermission.launch(Manifest.permission.CAMERA)
            answer.await()
        }
        setContent { PicPleaseTheme { RootView(container) } }
        // A recreated activity (savedInstanceState) already handled its intent.
        if (savedInstanceState == null) handle(intent)
    }

    /** singleTask: a link or push tap while the app is open arrives here. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handle(intent)
    }

    /**
     * An app link (`ACTION_VIEW` on https://picplease.app/s/…) or a push tap: FCM opens this activity with the
     * push data (`type`, `sessionId`) as extras. A launch from Recents replays the old intent, so it is skipped.
     */
    private fun handle(intent: Intent) {
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        val container = (application as PicPleaseApp).container
        val link = intent.dataString
        when {
            intent.action == Intent.ACTION_VIEW && link != null ->
                container.scope.launch { container.shell.onOpenLink(link) }
            intent.getStringExtra("type") == PHOTO_READY ->
                container.scope.launch { container.shell.onPushTap(intent.getStringExtra("sessionId")) }
        }
    }

    override fun onDestroy() {
        val container = (application as PicPleaseApp).container
        permissionAnswer?.complete(false)
        container.push.permissionPrompt = null
        cameraAnswer?.complete(false)
        container.cameraAccess.prompt = null
        super.onDestroy()
    }
}
