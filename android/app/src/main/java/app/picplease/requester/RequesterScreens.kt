package app.picplease.requester

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Size
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.io.File
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Shows the screen for the requester's state. Home (idle) belongs to the app shell. */
@Composable
fun RequesterFlow(store: RequesterSessionStore, gallery: LocalGalleryStoring, scope: CoroutineScope) {
    val state by store.state.collectAsStateWithLifecycle()
    when (val s = state) {
        RequesterState.Idle, RequesterState.Creating -> Centered { CircularProgressIndicator() }
        is RequesterState.ShowingQR -> {
            BackHandler { scope.launch { store.cancelAsking() } }
            QRScreen(s.qr) { scope.launch { store.cancelAsking() } }
        }
        RequesterState.NobodyScanned -> AlertDialog(
            onDismissRequest = {},
            title = { Text(Wording.NOBODY_SCANNED) },
            confirmButton = { TextButton({ scope.launch { store.tryAgain() } }) { Text(Wording.TRY_AGAIN) } },
            dismissButton = { TextButton({ store.finishAndReset() }) { Text(Wording.CANCEL) } },
        )
        RequesterState.Claimed, RequesterState.Receiving, RequesterState.Stopping, RequesterState.Stopped ->
            ReceivingScreen(
                model = store.receiving as? ReceivingViewModel,
                stopHidden = s == RequesterState.Stopping || s == RequesterState.Stopped,
                stopSheetText = { store.receiving?.stopSheetText() ?: StopSheetText.STILL_UPLOADING },
                stop = { scope.launch { store.stopReceiving() } },
                scope = scope,
            )
        is RequesterState.Summary -> {
            BackHandler { store.finishAndReset() }
            SummaryScreen(
                received = s.received,
                gallery = gallery,
                openPhotos = { (store.receiving as? ReceivingViewModel)?.openPhotosApp() },
                done = { store.finishAndReset() },
            )
        }
        is RequesterState.Failed -> {
            BackHandler { store.finishAndReset() }
            Column(
                Modifier.fillMaxSize().padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
            ) {
                Text(Wording.message(s.error), textAlign = TextAlign.Center)
                Button({ scope.launch { store.tryAgain() } }) { Text(Wording.TRY_AGAIN) }
                TextButton({ store.finishAndReset() }) { Text(Wording.CANCEL) }
            }
        }
    }
}

@Composable
private fun Centered(content: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { content() }
}

@Composable
fun QRScreen(qr: QRCode, cancel: () -> Unit) {
    val bitmap = remember(qr) { BitmapFactory.decodeByteArray(qr.png, 0, qr.png.size)?.asImageBitmap() }
    var secondsLeft by remember(qr) { mutableIntStateOf(secondsUntil(qr.expiresAt)) }
    LaunchedEffect(qr) {
        while (secondsLeft > 0) {
            delay(1_000)
            secondsLeft = secondsUntil(qr.expiresAt)
        }
    }
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(24.dp, Alignment.CenterVertically),
    ) {
        Text(
            Wording.SHOW_THIS_CODE,
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
        )
        if (bitmap != null) {
            Image(
                bitmap = bitmap,
                contentDescription = "QR code",
                filterQuality = FilterQuality.None,
                modifier = Modifier
                    .widthIn(max = 280.dp)
                    .fillMaxWidth()
                    .aspectRatio(1f)
                    .background(Color.White, RoundedCornerShape(16.dp))
                    .padding(16.dp),
            )
        }
        Text(
            "%d:%02d".format(secondsLeft / 60, secondsLeft % 60),
            style = MaterialTheme.typography.titleMedium,
            fontFamily = FontFamily.Monospace,
        )
        TextButton(cancel) { Text(Wording.CANCEL) }
    }
}

private fun secondsUntil(instant: Instant) = Duration.between(Instant.now(), instant).seconds.coerceAtLeast(0).toInt()

/** Claimed and Receiving. Stop shows until the traveler stops; Remove stays on each photo while this shows. */
@Composable
fun ReceivingScreen(
    model: ReceivingViewModel?,
    stopHidden: Boolean,
    stopSheetText: suspend () -> StopSheetText,
    stop: () -> Unit,
    scope: CoroutineScope,
) {
    val ui = model?.ui?.collectAsStateWithLifecycle()?.value ?: ReceivingViewModel.UiState()
    var checking by remember { mutableStateOf(false) }
    var question by remember { mutableStateOf<String?>(null) }
    val local = rememberCoroutineScope()

    Column(
        Modifier.fillMaxSize().padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        if (ui.photos.isEmpty()) {
            Spacer(Modifier.weight(1f))
            CircularProgressIndicator()
            Text(Wording.WAITING_FOR_PHOTOS, style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.weight(1f))
        } else {
            Text(Wording.received(ui.savedCount), style = MaterialTheme.typography.titleMedium)
            LazyVerticalGrid(
                columns = GridCells.Adaptive(100.dp),
                modifier = Modifier.weight(1f),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                items(ui.photos.reversed(), key = { it.id }) { photo ->
                    ReceivedThumbnail(photo) { scope.launch { model?.remove(photo) } }
                }
            }
            if (ui.savedToGallery) Text(Wording.SAVED_IN_APP, style = MaterialTheme.typography.bodySmall)
            if (ui.removeFailed) {
                Text(Wording.REMOVE_FAILED, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
            }
        }
        // Not red: Stop deletes nothing.
        if (!stopHidden) {
            OutlinedButton(
                onClick = {
                    checking = true
                    local.launch {
                        question = Wording.stopQuestion(stopSheetText())
                        checking = false
                    }
                },
                enabled = !checking,
            ) {
                if (checking) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                else Text(Wording.STOP)
            }
        }
    }

    question?.let { text ->
        StopSheet(
            question = text,
            stop = {
                question = null
                stop()
            },
            keepWaiting = { question = null },
        )
    }
}

/**
 * The Stop question as a bottom sheet, laid out like the iOS action sheet: the question as the title, "Stop" in
 * the normal style (it deletes nothing), then "Keep waiting" in bold as the default. Swiping the sheet away or tapping outside keeps waiting.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun StopSheet(question: String, stop: () -> Unit, keepWaiting: () -> Unit) {
    ModalBottomSheet(onDismissRequest = keepWaiting, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 16.dp)) {
            Text(
                question,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp),
            )
            HorizontalDivider()
            TextButton(stop, Modifier.fillMaxWidth().height(56.dp)) {
                Text(Wording.STOP, style = MaterialTheme.typography.titleMedium)
            }
            HorizontalDivider()
            TextButton(keepWaiting, Modifier.fillMaxWidth().height(56.dp)) {
                Text(Wording.KEEP_WAITING, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ReceivedThumbnail(photo: ReceivingViewModel.ReceivedPhoto, remove: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    Box(
        Modifier
            .aspectRatio(1f)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .combinedClickable(onClick = {}, onLongClick = { menu = true }),
    ) {
        val bitmap = rememberThumbnail(photo.location)
        if (bitmap != null) {
            Image(bitmap.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        }
        DropdownMenu(menu, onDismissRequest = { menu = false }) {
            DropdownMenuItem(
                text = { Text(Wording.REMOVE) },
                onClick = {
                    menu = false
                    remove()
                },
            )
        }
    }
}

/** Loads a small thumbnail off the main thread. */
@Composable
private fun rememberThumbnail(location: SavedLocation): Bitmap? {
    val context = LocalContext.current
    val bitmap by produceState<Bitmap?>(null, location) {
        value = withContext(Dispatchers.IO) {
            runCatching {
                when (location) {
                    is SavedLocation.CameraRoll ->
                        context.contentResolver.loadThumbnail(Uri.parse(location.uri), Size(300, 300), null)
                    is SavedLocation.Gallery -> null
                }
            }.getOrNull()
        }
    }
    return bitmap
}

@Composable
fun SummaryScreen(received: Int, gallery: LocalGalleryStoring, openPhotos: () -> Unit, done: () -> Unit) {
    var showGallery by remember { mutableStateOf(false) }
    val hasGallery = remember { gallery.list().isNotEmpty() }
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Spacer(Modifier.weight(1f))
        Text("✓", style = MaterialTheme.typography.displayMedium, color = Color(0xFF2E7D32))
        Text(Wording.received(received), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        TextButton(openPhotos) { Text(Wording.OPEN_PHOTOS) }
        if (hasGallery) TextButton({ showGallery = true }) { Text(Wording.VIEW_IN_APP) }
        Spacer(Modifier.weight(1f))
        Button(done, Modifier.fillMaxWidth()) { Text(Wording.DONE) }
    }
    if (showGallery) GalleryScreen(gallery) { showGallery = false }
}

/** In-app gallery for photos kept when photo access is denied. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun GalleryScreen(gallery: LocalGalleryStoring, close: () -> Unit) {
    var files by remember { mutableStateOf(gallery.list()) }
    Dialog(close, DialogProperties(usePlatformDefaultWidth = false)) {
        Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).padding(8.dp)) {
            TextButton(close) { Text(Wording.DONE) }
            LazyVerticalGrid(
                columns = GridCells.Adaptive(100.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                items(files, key = { it.name }) { file ->
                    var menu by remember { mutableStateOf(false) }
                    Box(Modifier.aspectRatio(1f).combinedClickable(onClick = {}, onLongClick = { menu = true })) {
                        val bitmap = rememberFileThumbnail(file)
                        if (bitmap != null) {
                            Image(bitmap.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                        }
                        DropdownMenu(menu, onDismissRequest = { menu = false }) {
                            DropdownMenuItem(text = { Text(Wording.REMOVE) }, onClick = {
                                menu = false
                                gallery.remove(file.name)
                                files = gallery.list()
                            })
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun rememberFileThumbnail(file: File): Bitmap? {
    val bitmap by produceState<Bitmap?>(null, file) {
        value = withContext(Dispatchers.IO) {
            BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = 8 })
        }
    }
    return bitmap
}
