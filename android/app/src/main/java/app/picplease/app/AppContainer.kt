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
import app.picplease.requester.DownloadService
import app.picplease.requester.LocalGalleryStore
import app.picplease.requester.PhotoLedger
import app.picplease.requester.PhotoSaver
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
    )

    companion object {
        /** Debug builds talk to the local backend; release builds to api.picplease.app. */
        val currentEnvironment: AppConfig.Environment
            get() = if (BuildConfig.ENVIRONMENT == "release") AppConfig.Environment.RELEASE
            else AppConfig.Environment.DEBUG

        fun forBackgroundWork(context: Context): AppContainer =
            (context.applicationContext as PicPleaseApp).container
    }
}
