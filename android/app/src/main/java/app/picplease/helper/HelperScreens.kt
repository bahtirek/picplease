package app.picplease.helper

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.camera.view.PreviewView
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** docs/mobile/ui-wording.md. Strings marked proposed there are not final yet. */
object HelperWording {
    const val BUFFER_FULL = "All 5 sending, one second…"
    const val SENDING = "Sending…"
    const val WRAP_UP = "Thanks for helping! Still sending in the background."
    const val DONE = "Done"
    const val SESSION_ENDED = "Session ended. Thanks for your help!"
    const val USED = "This code was already used"
    const val INVALID = "This code isn't valid anymore"
    const val OFFLINE = "No connection. You need to be online to help."

    // Proposed (iOS helper slice)
    const val SCAN_TITLE = "Scan the code on their phone"
    const val CANCEL = "Cancel"
    const val OK = "OK"
    const val FINISH = "Finish"
    const val TAKE_PHOTO = "Take photo"
    const val ALL_SENT = "Thanks for helping!"
    const val CAMERA_OFF = "Camera access is off. Turn it on in Settings to help."
    const val OPEN_SETTINGS = "Open Settings"
    fun sent(n: Int) = "$n sent"

    fun message(problem: HelperCodeProblem) = when (problem) {
        HelperCodeProblem.USED -> USED
        HelperCodeProblem.INVALID -> INVALID
        HelperCodeProblem.OFFLINE -> OFFLINE
    }
}

/** Shows the screen for the helper's state. Home (idle) belongs to the app shell. */
@Composable
fun HelperFlow(
    store: HelperSessionStore,
    scanner: QRScanner,
    camera: CameraController,
    makeCamera: () -> CameraViewModel,
    scope: CoroutineScope,
) {
    val state by store.state.collectAsStateWithLifecycle()
    when (val current = state) {
        HelperState.Idle, HelperState.Claiming -> Box(Modifier.fillMaxSize(), Alignment.Center) {
            CircularProgressIndicator()
        }
        HelperState.Scanning -> ScanScreen(
            scanner = scanner,
            scanned = { scope.launch { store.scanned(it) } },
            denied = store::cameraDenied,
            cancel = { scope.launch { store.resetToHome() } },
        )
        HelperState.Shooting -> {
            val model = remember { makeCamera() }
            CameraScreen(model, camera, scope)
        }
        HelperState.WrappingUp, HelperState.Done ->
            WrapUpScreen(stillSending = current == HelperState.WrappingUp, done = store::doneTapped)
        is HelperState.CodeProblem ->
            MessageScreen(HelperWording.message(current.problem)) { scope.launch { store.resetToHome() } }
        HelperState.Ended -> AlertDialog(
            onDismissRequest = {},
            text = { Text(HelperWording.SESSION_ENDED) },
            confirmButton = {
                TextButton(onClick = { scope.launch { store.resetToHome() } }) { Text(HelperWording.OK) }
            },
        )
        HelperState.CameraDenied -> CameraDeniedScreen(cancel = { scope.launch { store.resetToHome() } })
    }
}

@Composable
private fun ScanScreen(scanner: QRScanner, scanned: (String) -> Unit, denied: () -> Unit, cancel: () -> Unit) {
    val owner = LocalLifecycleOwner.current
    val context = LocalContext.current
    val preview = remember { PreviewView(context) }
    LaunchedEffect(Unit) {
        if (scanner.requestPermission() != CameraPermission.GRANTED) denied()
        else scanner.start(preview, owner, scanned)
    }
    DisposableEffect(Unit) { onDispose { scanner.stop() } }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(factory = { preview }, modifier = Modifier.fillMaxSize())
        Column(
            Modifier.fillMaxSize().padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Surface(shape = RoundedCornerShape(50), color = Color.Black.copy(alpha = 0.6f)) {
                Text(
                    HelperWording.SCAN_TITLE,
                    Modifier.padding(horizontal = 20.dp, vertical = 12.dp),
                    color = Color.White,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                )
            }
            Spacer(Modifier.weight(1f))
            Box(Modifier.size(240.dp).border(3.dp, Color.White, RoundedCornerShape(24.dp)))
            Spacer(Modifier.weight(1f))
            Button(
                onClick = cancel,
                colors = ButtonDefaults.buttonColors(containerColor = Color.Black.copy(alpha = 0.6f)),
            ) { Text(HelperWording.CANCEL, color = Color.White) }
        }
    }
}

@Composable
private fun CameraScreen(model: CameraViewModel, camera: CameraController, scope: CoroutineScope) {
    val owner = LocalLifecycleOwner.current
    val online by model.isOnline.collectAsStateWithLifecycle()
    val counts by model.counts.collectAsStateWithLifecycle()
    val capturing by model.isCapturing.collectAsStateWithLifecycle()
    val finishing by model.finishing.collectAsStateWithLifecycle()
    val toast by model.showSendingToast.collectAsStateWithLifecycle()
    val bufferFull = model.bufferFull(counts)
    val shutterEnabled = model.shutterEnabled(online, counts, capturing, finishing)

    LaunchedEffect(model) { model.appear() }
    DisposableEffect(model) {
        onDispose {
            model.disappear()
            camera.detach()
        }
    }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(
            factory = { context -> PreviewView(context).also { camera.attach(it, owner) } },
            modifier = Modifier.fillMaxSize(),
        )
        Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
            if (!online) {
                Text(
                    HelperWording.OFFLINE,
                    Modifier.fillMaxWidth().background(Color(0xD9C62828)).padding(16.dp),
                    color = Color.White,
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
            AnimatedVisibility(bufferFull, enter = fadeIn(), exit = fadeOut()) {
                Surface(Modifier.padding(12.dp), shape = RoundedCornerShape(12.dp), color = Color.Black.copy(alpha = 0.7f)) {
                    Text(HelperWording.BUFFER_FULL, Modifier.padding(16.dp), color = Color.White)
                }
            }
            Spacer(Modifier.weight(1f))
            AnimatedVisibility(toast, enter = fadeIn(), exit = fadeOut()) {
                Surface(shape = RoundedCornerShape(50), color = Color.Black.copy(alpha = 0.7f)) {
                    Text(
                        HelperWording.SENDING,
                        Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                        color = Color.White,
                    )
                }
            }
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(HelperWording.sent(counts.sent), Modifier.weight(1f), color = Color.White)
                Box(
                    Modifier
                        .size(72.dp)
                        .alpha(if (shutterEnabled) 1f else 0.4f)
                        .semantics { contentDescription = HelperWording.TAKE_PHOTO },
                ) {
                    Button(
                        onClick = { scope.launch { model.shutterTapped() } },
                        enabled = shutterEnabled,
                        shape = CircleShape,
                        modifier = Modifier.fillMaxSize().border(4.dp, Color.Black.copy(alpha = 0.3f), CircleShape),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Color.White,
                            disabledContainerColor = Color.White,
                        ),
                    ) {}
                }
                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
                    if (finishing) {
                        CircularProgressIndicator(Modifier.size(24.dp), color = Color.White)
                    } else {
                        TextButton(onClick = { scope.launch { model.finishTapped() } }) {
                            Text(HelperWording.FINISH, color = Color.White)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun WrapUpScreen(stillSending: Boolean, done: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(24.dp),
    ) {
        Spacer(Modifier.weight(1f))
        Text(
            if (stillSending) HelperWording.WRAP_UP else HelperWording.ALL_SENT,
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
        )
        if (stillSending) CircularProgressIndicator()
        Spacer(Modifier.weight(1f))
        Button(onClick = done, modifier = Modifier.fillMaxWidth()) {
            Text(HelperWording.DONE, Modifier.padding(vertical = 8.dp))
        }
    }
}

@Composable
private fun MessageScreen(text: String, ok: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
    ) {
        Text(text, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        Button(onClick = ok) { Text(HelperWording.OK) }
    }
}

@Composable
private fun CameraDeniedScreen(cancel: () -> Unit) {
    val context = LocalContext.current
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
    ) {
        Text(HelperWording.CAMERA_OFF, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        Button(onClick = {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
            context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }) { Text(HelperWording.OPEN_SETTINGS) }
        TextButton(onClick = cancel) { Text(HelperWording.CANCEL) }
    }
}
