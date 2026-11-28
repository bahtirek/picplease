package app.picplease.app

import android.content.Context
import app.picplease.BuildConfig
import app.picplease.core.ApiClient
import app.picplease.core.AppConfig
import app.picplease.core.ConnectivityMonitor
import app.picplease.core.KeystoreTokenStore
import app.picplease.core.OkHttpWebSocketConnector
import app.picplease.core.RealtimeClient
import app.picplease.core.Role
import app.picplease.core.TokenStore
import app.picplease.helper.CameraAccess
import app.picplease.helper.CameraController
import app.picplease.helper.CameraViewModel
import app.picplease.helper.HelperSessionStore
import app.picplease.helper.ImageCompressor
import app.picplease.helper.LifecycleWatcher
import app.picplease.helper.QRScanner
import app.picplease.helper.UploadCoordinator
import app.picplease.helper.UploadJobStore
import app.picplease.helper.UploadQueue
import app.picplease.helper.WorkManagerUploader
import app.picplease.requester.DownloadService
import app.picplease.requester.LocalGalleryStore
import app.picplease.requester.PhotoLedger
import app.picplease.requester.PhotoSaver
import app.picplease.requester.PrefsStopPending
import app.picplease.requester.PushRegistrar
import app.picplease.requester.ReceivingViewModel
import app.picplease.requester.RequesterSessionStore
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/**
 * Builds the shared services once per process (`PicPleaseApp`). Background work (WorkManager workers, the
 * push service) takes it from `forBackgroundWork()` instead of reaching into the UI (docs/mobile/structure.md).
 */
class AppContainer(context: Context) {
    private val app = context.applicationContext

    val config = AppConfig.make(currentEnvironment)
    val tokens: TokenStore = KeystoreTokenStore(app)
    val api = ApiClient(config, tokens)
    val connectivity = ConnectivityMonitor(app)

    /** Main-thread scope for stores and view models; lives as long as the process. */
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    val push = PushRegistrar(app, api)
    val ledger = PhotoLedger(File(app.noBackupFilesDir, "photo-ledger.json"))
    val gallery = LocalGalleryStore(File(app.noBackupFilesDir, "gallery"))
    val downloads = DownloadService(File(app.cacheDir, "downloads"))
    val saver = PhotoSaver(app)
    private val webSockets = OkHttpWebSocketConnector(config.pingIntervalSeconds)

    /** One live connection per role; the role's store owns it and collects `events()`. */
    fun realtime(role: Role) = RealtimeClient(config, role, tokens, webSockets)

    val requester = RequesterSessionStore(
        api = api,
        tokens = tokens,
        push = push,
        ledger = ledger,
        scope = scope,
        realtime = { realtime(Role.REQUESTER).events() },
        makeReceiving = { sessionId ->
            ReceivingViewModel(sessionId, api, downloads, saver, gallery, ledger, scope)
        },
        stopPending = PrefsStopPending(app),
    )

    // Helper

    /** The job list and the JPEGs waiting to upload; not backed up. */
    private val uploadsDirectory = File(app.noBackupFilesDir, "uploads").apply { mkdirs() }
    val uploader = WorkManagerUploader(app)
    val uploads = UploadCoordinator(
        api = api,
        queue = UploadQueue(UploadJobStore(File(uploadsDirectory, "jobs.json")), config.fallbackLimits.maxInFlight),
        uploader = uploader,
        compressor = ImageCompressor(config.maxImageEdgePixels, config.jpegQuality),
        directory = uploadsDirectory,
        scope = scope,
    )
    val cameraAccess = CameraAccess(app)
    val camera by lazy { CameraController(app, cameraAccess) }
    val scanner by lazy { QRScanner(app, cameraAccess) }

    val helper = HelperSessionStore(
        api = api,
        tokens = tokens,
        uploads = uploads,
        lifecycle = LifecycleWatcher(api, config.finishGraceSeconds, scope),
        config = config,
        scope = scope,
        realtime = { realtime(Role.HELPER).events() },
    )

    fun makeCamera() = CameraViewModel(camera, uploads, connectivity, helper, scope)

    /** Launch restore, opened links and push taps (docs/mobile/shell.md). */
    val shell = AppShell(HelperRole(helper), RequesterRole(requester), config.linkHost)

    companion object {
        /** Debug builds talk to the local backend; release builds to api.picplease.app. */
        val currentEnvironment: AppConfig.Environment
            get() = if (BuildConfig.ENVIRONMENT == "release") AppConfig.Environment.RELEASE
            else AppConfig.Environment.DEBUG

        fun forBackgroundWork(context: Context): AppContainer =
            (context.applicationContext as PicPleaseApp).container
    }
}
