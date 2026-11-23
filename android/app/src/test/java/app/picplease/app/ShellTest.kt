package app.picplease.app

import app.picplease.helper.SessionLink
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** docs/mobile/tests.md, Shell (7), plus a link delivered twice (as on iOS). */
class ShellTest {
    private val helper = FakeHelperRole()
    private val requester = FakeRequesterRole()
    private var clock = 0L
    private val shell = AppShell(helper, requester, "picplease.app") { clock }

    @Test fun linkWhileIdleStartsTheClaim() = runTest {
        assertEquals(DeepLinkHandler.Outcome.CLAIMED, shell.onOpenLink(LINK))
        assertEquals(listOf(SessionLink(SESSION_ID, "abc_DEF-123")), helper.claimed)
        assertEquals(RoleActivity.LIVE, helper.activity)
        assertEquals(1, helper.restoreCalls) // A cold start: the link waits for the restore.
    }

    @Test fun sameLinkDeliveredTwiceClaimsOnce() = runTest {
        assertEquals(DeepLinkHandler.Outcome.CLAIMED, shell.onOpenLink(LINK))
        clock += 1_000
        assertEquals(DeepLinkHandler.Outcome.IGNORED, shell.onOpenLink(LINK))
        assertEquals(1, helper.claimed.size)
        assertNull(shell.notice.value)
    }

    @Test fun linkWhileHelpingIsIgnoredWithAMessage() = runTest {
        shell.onLaunch()
        helper.activity = RoleActivity.LIVE
        assertEquals(DeepLinkHandler.Outcome.BUSY, shell.onOpenLink(LINK))
        assertTrue(helper.claimed.isEmpty())
        assertEquals(AppShell.BUSY_NOTICE, shell.notice.value)
        shell.dismissNotice()
        assertNull(shell.notice.value)

        // Asking counts too.
        helper.activity = RoleActivity.IDLE
        requester.activity = RoleActivity.LIVE
        clock += 10_000
        assertEquals(DeepLinkHandler.Outcome.BUSY, shell.onOpenLink(LINK))
        assertTrue(helper.claimed.isEmpty())
    }

    @Test fun unknownLinkIgnored() = runTest {
        for (text in listOf("https://example.com/s/$SESSION_ID#abc", "https://picplease.app/other", "picplease://s/x", "not a link")) {
            assertEquals(text, DeepLinkHandler.Outcome.IGNORED, shell.onOpenLink(text))
        }
        assertTrue(helper.claimed.isEmpty())
        assertEquals(0, helper.invalidLinks)
        assertNull(shell.notice.value)
        // Our path without a valid secret is a code problem, not a silent ignore.
        assertEquals(DeepLinkHandler.Outcome.INVALID, shell.onOpenLink("https://picplease.app/s/$SESSION_ID"))
        assertEquals(1, helper.invalidLinks)
    }

    @Test fun pushTapOpensReceiving() = runTest {
        requester.restoreTo = RoleActivity.LIVE to SESSION_ID
        // A cold start: the tap waits for the restore.
        assertEquals(NotificationRouter.Outcome.RECEIVING, shell.onPushTap(SESSION_ID.uppercase()))
        assertEquals(RootRouter.Screen.REQUESTER, shell.router.currentRole)
    }

    @Test fun staleTapGoesHome() = runTest {
        requester.restoreTo = RoleActivity.IDLE to null // The stored session is gone.
        assertEquals(NotificationRouter.Outcome.HOME, shell.onPushTap(SESSION_ID))
        assertEquals(RootRouter.Screen.HOME, shell.router.currentRole)

        // A stale tap while helping leaves the helper alone.
        helper.activity = RoleActivity.LIVE
        assertEquals(NotificationRouter.Outcome.IGNORED, shell.onPushTap(SESSION_ID))
        assertEquals(RootRouter.Screen.HELPER, shell.router.currentRole)
    }

    @Test fun restorePicksTheHelperIfBothLive() = runTest {
        helper.restoreTo = RoleActivity.LIVE
        requester.restoreTo = RoleActivity.LIVE to SESSION_ID
        shell.onLaunch()
        assertEquals(1, helper.restoreCalls)
        assertEquals(0, requester.restoreCalls)
        assertEquals(RootRouter.Screen.HELPER, shell.router.currentRole)
        // Launch runs once; later callers wait for the same restore.
        shell.onLaunch()
        assertEquals(1, helper.restoreCalls)
    }

    @Test fun goneSessionsLandOnHome() = runTest {
        shell.onLaunch()
        assertEquals(1, helper.restoreCalls)
        assertEquals(1, requester.restoreCalls)
        assertEquals(RootRouter.Screen.HOME, shell.router.currentRole)
    }

    private companion object {
        const val SESSION_ID = "3f2b8c1e-7d4a-4b6e-9a51-2c8e0f4d7a93"
        const val LINK = "https://picplease.app/s/$SESSION_ID#abc_DEF-123"
    }
}

class FakeHelperRole : HelperShellRole {
    override var activity = RoleActivity.IDLE
    var restoreTo = RoleActivity.IDLE
    var restoreCalls = 0
    val claimed = mutableListOf<SessionLink>()
    var invalidLinks = 0

    override suspend fun restore() {
        restoreCalls++
        activity = restoreTo
    }

    override suspend fun dismissLeftover() {
        if (activity == RoleActivity.LEFTOVER) activity = RoleActivity.IDLE
    }

    override suspend fun claim(link: SessionLink) {
        claimed += link
        activity = RoleActivity.LIVE
    }

    override fun openedInvalidLink() {
        invalidLinks++
        activity = RoleActivity.LEFTOVER
    }
}

class FakeRequesterRole : RequesterShellRole {
    override var activity = RoleActivity.IDLE
    override var sessionId: String? = null
    var restoreTo: Pair<RoleActivity, String?> = RoleActivity.IDLE to null
    var restoreCalls = 0

    override suspend fun restore() {
        restoreCalls++
        activity = restoreTo.first
        sessionId = restoreTo.second
    }

    override fun dismissLeftover() {
        if (activity == RoleActivity.LEFTOVER) activity = RoleActivity.IDLE
    }
}
