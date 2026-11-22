package app.picplease.app

import android.Manifest
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import kotlinx.coroutines.CompletableDeferred

class MainActivity : ComponentActivity() {
    private var permissionAnswer: CompletableDeferred<Boolean>? = null
    private val notificationPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            permissionAnswer?.complete(granted)
            permissionAnswer = null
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
        setContent { PicPleaseTheme { RootView(container) } }
    }

    override fun onDestroy() {
        val container = (application as PicPleaseApp).container
        permissionAnswer?.complete(false)
        container.push.permissionPrompt = null
        super.onDestroy()
    }
}
