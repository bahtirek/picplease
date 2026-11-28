package app.picplease.app

import app.picplease.helper.HelperSessionStore
import app.picplease.helper.HelperState
import app.picplease.helper.SessionLink
import app.picplease.helper.SessionLinkParser
import app.picplease.requester.RequesterSessionStore
import app.picplease.requester.RequesterState
import java.net.URI
import java.net.URISyntaxException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** How busy a role is, as the shell sees it (docs/mobile/shell.md). */
enum class RoleActivity {
    /** Nothing on screen for this role. */
    IDLE,

    /** An end screen (summary, wrap-up, code problem…) that can be dismissed without losing anything. */
    LEFTOVER,

    /** A session in progress: asking or helping. */
    LIVE,
}

/** What the shell needs from the helper side. `HelperRole` in the app, a fake in tests. */
interface HelperShellRole {
    val activity: RoleActivity
    suspend fun restore()

    /** Leaves an end screen for Home. Uploads still sending keep going. */
    suspend fun dismissLeftover()
    suspend fun claim(link: SessionLink)
    fun openedInvalidLink()
}

/** What the shell needs from the requester side. */
interface RequesterShellRole {
    val activity: RoleActivity
    val sessionId: String?
    suspend fun restore()
    fun dismissLeftover()
}

class HelperRole(private val store: HelperSessionStore) : HelperShellRole {
    override val activity: RoleActivity
        get() = when (store.state.value) {
            HelperState.Idle -> RoleActivity.IDLE
            HelperState.Scanning, HelperState.WrappingUp, HelperState.Done, is HelperState.CodeProblem,
            HelperState.Ended -> RoleActivity.LEFTOVER
            HelperState.Claiming, HelperState.Shooting, HelperState.CameraDenied -> RoleActivity.LIVE
        }

    override suspend fun restore() = store.restore()

    override suspend fun dismissLeftover() {
        when (store.state.value) {
            HelperState.WrappingUp, HelperState.Done -> store.doneTapped()
            HelperState.Scanning, is HelperState.CodeProblem, HelperState.Ended -> store.resetToHome()
            else -> Unit
        }
    }

    override suspend fun claim(link: SessionLink) = store.claim(link)
    override fun openedInvalidLink() = store.openedInvalidLink()
}

class RequesterRole(private val store: RequesterSessionStore) : RequesterShellRole {
    override val activity: RoleActivity
        get() = when (store.state.value) {
            RequesterState.Idle -> RoleActivity.IDLE
            RequesterState.NobodyScanned, is RequesterState.Summary, is RequesterState.Failed -> RoleActivity.LEFTOVER
            RequesterState.Creating, is RequesterState.ShowingQR, RequesterState.Claimed, RequesterState.Receiving,
            RequesterState.Stopping, RequesterState.Stopped -> RoleActivity.LIVE
        }
    override val sessionId: String? get() = store.sessionId

    override suspend fun restore() = store.restore()

    override fun dismissLeftover() {
        if (activity == RoleActivity.LEFTOVER) store.finishAndReset()
    }
}

/** Which role is on screen: a helper wins over a requester (docs/mobile/shell.md). */
class RootRouter(private val helper: HelperShellRole, private val requester: RequesterShellRole) {
    enum class Screen { HOME, HELPER, REQUESTER }

    val currentRole: Screen
        get() = when {
            helper.activity != RoleActivity.IDLE -> Screen.HELPER
            requester.activity != RoleActivity.IDLE -> Screen.REQUESTER
            else -> Screen.HOME
        }
}

/** Pairing links opened from outside the app (the normal camera, a message): `https://picplease.app/s/{id}#{secret}`. */
class DeepLinkHandler(
    private val linkHost: String,
    private val helper: HelperShellRole,
    private val requester: RequesterShellRole,
) {
    enum class Outcome {
        /** Not our link: nothing happens. */
        IGNORED,

        /** Already helping or asking: nothing changes, the user sees a short message. */
        BUSY,

        /** Our path, but it does not parse: the helper's code problem screen. */
        INVALID,
        CLAIMED,
    }

    /** Our domain and a `/s/` path. */
    fun canHandle(link: String): Boolean {
        val uri = try {
            URI(link.trim())
        } catch (e: URISyntaxException) {
            return false
        }
        return uri.scheme.equals("https", ignoreCase = true) && uri.host.equals(linkHost, ignoreCase = true) &&
            uri.path.orEmpty().startsWith("/s/")
    }

    suspend fun handle(link: String): Outcome {
        if (!canHandle(link)) return Outcome.IGNORED
        if (helper.activity == RoleActivity.LIVE || requester.activity == RoleActivity.LIVE) return Outcome.BUSY
        requester.dismissLeftover()
        helper.dismissLeftover()
        val parsed = SessionLinkParser.parse(link, linkHost)
        if (parsed == null) {
            helper.openedInvalidLink()
            return Outcome.INVALID
        }
        helper.claim(parsed)
        return Outcome.CLAIMED
    }
}

/** Push taps. The only push is "photo ready", with `type` and `sessionId` in its data (backend notifications). */
class NotificationRouter(private val helper: HelperShellRole, private val requester: RequesterShellRole) {
    enum class Outcome {
        /** The tap is for the live requester session: its flow is on screen and the live connection brings the photos. */
        RECEIVING,

        /** Stale session and nothing else going on: Home. */
        HOME,

        /** Stale session while something else is on screen: leave it as it is. */
        IGNORED,
    }

    fun handleTap(sessionId: String?): Outcome {
        if (sessionId != null && helper.activity != RoleActivity.LIVE && requester.activity == RoleActivity.LIVE &&
            requester.sessionId.equals(sessionId, ignoreCase = true)
        ) {
            return Outcome.RECEIVING
        }
        return if (RootRouter(helper, requester).currentRole == RootRouter.Screen.HOME) Outcome.HOME else Outcome.IGNORED
    }

    companion object {
        const val PHOTO_READY = "photo.ready"
    }
}

/**
 * Picks up stored sessions on launch. If both roles have a live session, the helper wins: the requester is not
 * restored, and its token stays for a later launch (docs/mobile/shell.md).
 */
class SessionRestorer(private val helper: HelperShellRole, private val requester: RequesterShellRole) {
    suspend fun restoreAll() {
        restoreHelper()
        if (helper.activity == RoleActivity.IDLE) restoreRequester()
    }

    suspend fun restoreHelper() = helper.restore()
    suspend fun restoreRequester() = requester.restore()
}

/**
 * The app entry's three ways in (docs/mobile/shell.md): launch, an opened link, a push tap. Links and taps wait for
 * the launch restore, so a cold start sees the restored session first. Runs on the main thread. Never logs a link:
 * its fragment is the pairing secret.
 */
class AppShell(
    helper: HelperShellRole,
    requester: RequesterShellRole,
    linkHost: String,
    private val now: () -> Long = System::currentTimeMillis,
) {
    val router = RootRouter(helper, requester)
    private val restorer = SessionRestorer(helper, requester)
    private val links = DeepLinkHandler(linkHost, helper, requester)
    private val notifications = NotificationRouter(helper, requester)

    private val _notice = MutableStateFlow<String?>(null)

    /** Shown once as an alert, for example when a link arrives while a session is in progress. */
    val notice: StateFlow<String?> = _notice.asStateFlow()

    private var launched: CompletableDeferred<Unit>? = null
    private var lastLink: Pair<String, Long>? = null

    /** Runs the restore once; later calls wait for the same one. */
    suspend fun onLaunch() {
        launched?.let {
            it.await()
            return
        }
        val done = CompletableDeferred<Unit>().also { launched = it }
        try {
            restorer.restoreAll()
        } finally {
            done.complete(Unit)
        }
    }

    suspend fun onOpenLink(link: String): DeepLinkHandler.Outcome {
        if (!links.canHandle(link)) return DeepLinkHandler.Outcome.IGNORED
        val at = now()
        lastLink?.let { (last, lastAt) ->
            if (last == link && at - lastAt < DUPLICATE_WINDOW_MILLIS) return DeepLinkHandler.Outcome.IGNORED
        }
        lastLink = link to at
        onLaunch()
        val outcome = links.handle(link)
        if (outcome == DeepLinkHandler.Outcome.BUSY) _notice.value = BUSY_NOTICE
        return outcome
    }

    suspend fun onPushTap(sessionId: String?): NotificationRouter.Outcome {
        onLaunch()
        return notifications.handleTap(sessionId)
    }

    fun dismissNotice() {
        _notice.value = null
    }

    companion object {
        /** docs/mobile/ui-wording.md, "Code scanned while helping or asking" (owner wording 2026-11-21). */
        const val BUSY_NOTICE = "You're already in a session. Finish it first, then scan the new session code."

        /** The same link delivered twice (an activity recreated with its intent) claims once. */
        const val DUPLICATE_WINDOW_MILLIS = 5_000L
    }
}
