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
