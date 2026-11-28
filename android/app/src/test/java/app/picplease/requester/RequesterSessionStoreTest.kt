package app.picplease.requester

import app.picplease.core.ApiError
import app.picplease.core.MemoryTokenStore
import app.picplease.core.RealtimeClient
import app.picplease.core.RealtimeEvent
import app.picplease.core.Role
import app.picplease.core.SessionState
import app.picplease.core.T0
import app.picplease.core.WireEvent
import app.picplease.core.sessionStatus
import java.io.File
import java.time.Instant
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.consumeAsFlow
import kotlinx.coroutines.flow.onCompletion
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

@OptIn(ExperimentalCoroutinesApi::class)
class RequesterSessionStoreTest {
    @get:Rule val folder = TemporaryFolder()

    private val api = FakeRequesterApi()
    private val tokens = MemoryTokenStore()
    private val ledger by lazy { PhotoLedger(File(folder.root, "ledger.json")) }
    private val registered = mutableListOf<String>()
    private val channels = mutableListOf<Channel<RealtimeEvent>>()
    private var closedConnections = 0
    private val receivings = mutableListOf<FakeReceiving>()
    private val stopPending = InMemoryStopPending()

    private fun TestScope.store() = RequesterSessionStore(
        api = api,
        tokens = tokens,
        push = { registered += it },
        ledger = ledger,
        scope = workScope(),
        realtime = {
            val channel = Channel<RealtimeEvent>(Channel.UNLIMITED).also { channels += it }
            channel.consumeAsFlow().onCompletion { closedConnections += 1 }
        },
        makeReceiving = { FakeReceiving().also { receivings += it } },
        now = { T0.plusMillis(testScheduler.currentTime) },
        stopPending = stopPending,
    )

    private fun TestScope.send(event: WireEvent) {
        channels.last().trySend(RealtimeEvent.Message(event))
        runCurrent()
    }

    private suspend fun TestScope.asking(): RequesterSessionStore = store().also {
        it.startAsking()
        runCurrent()
    }

    private fun snapshot(state: SessionState, vararg pending: String) = WireEvent.Snapshot(
        WireEvent.SnapshotData(Role.REQUESTER, sessionStatus("s1", state), pending.map { pendingPhoto(it) }),
    )

    @Test fun createToShowingQR() = runTest {
        val store = asking()
        val state = store.state.value as RequesterState.ShowingQR
        assertEquals("s1", state.qr.sessionId)
        assertEquals("https://picplease.app/s/s1#x", state.qr.link)
        assertTrue(state.qr.png.isNotEmpty())
        assertEquals("s1.token", tokens.load(Role.REQUESTER))
        assertEquals(1, channels.size)
        assertEquals(listOf("s1"), registered)
    }

    @Test fun failedCreate() = runTest {
        api.createError = ApiError.NETWORK
        val store = asking()
        assertEquals(RequesterState.Failed(ApiError.NETWORK), store.state.value)
        assertNull(tokens.load(Role.REQUESTER))
        assertTrue(channels.isEmpty())
    }

    @Test fun claimEvent() = runTest {
        val store = asking()
        send(WireEvent.SessionClaimed)
        assertEquals(RequesterState.Claimed, store.state.value)
    }

    @Test fun firstPhotoToReceiving() = runTest {
        val store = asking()
        send(WireEvent.SessionClaimed)
        send(WireEvent.PhotoReady("p1"))
        assertEquals(RequesterState.Receiving, store.state.value)
        assertEquals(listOf("p1"), receivings.single().ready)
    }

    @Test fun expiryShowsNobodyScanned() = runTest {
        val store = asking()
        send(WireEvent.SessionExpired)
        assertEquals(RequesterState.NobodyScanned, store.state.value)
        assertNull(tokens.load(Role.REQUESTER))
        assertEquals(1, closedConnections)
    }

    @Test fun countdownAtZeroTriggersStatusCheck() = runTest {
        api.statusState = SessionState.PENDING
        val store = asking()
        advanceTimeBy(600_001)
        assertTrue(api.calls.contains("status s1"))
        // Still pending: the app asks again before giving up.
        assertTrue(store.state.value is RequesterState.ShowingQR)
        api.statusState = SessionState.EXPIRED
        advanceTimeBy(3_001)
        assertEquals(RequesterState.NobodyScanned, store.state.value)

        // A claim the event missed shows Claimed instead.
        api.statusState = SessionState.CLAIMED
        store.tryAgain()
        advanceTimeBy(600_001 + 1)
        assertEquals(RequesterState.Claimed, store.state.value)
    }

    @Test fun tryAgainMakesFreshSession() = runTest {
        val store = asking()
        send(WireEvent.SessionExpired)
        store.tryAgain()
        runCurrent()
        assertEquals("s2", (store.state.value as RequesterState.ShowingQR).qr.sessionId)
        assertEquals("s2.token", tokens.load(Role.REQUESTER))
        assertEquals(2, channels.size)
    }

    @Test fun stopCallsStopStaysOnReceivingThenSummaryOnWindowClosed() = runTest {
        val store = asking()
        send(WireEvent.SessionClaimed)
        send(WireEvent.PhotoReady("p1"))
        store.stopReceiving()
        assertTrue(api.calls.contains("stop s1"))
        assertFalse(api.calls.contains("revoke s1"))
        assertEquals(RequesterState.Stopped, store.state.value) // Receiving with Stop hidden.
        val fake = receivings.single()
        assertEquals(0, fake.closed) // Nothing cancelled.
        assertEquals("s1.token", tokens.load(Role.REQUESTER))

        // Photos the helper already sent still arrive; the state stays stopped.
        send(WireEvent.PhotoReady("p2"))
        send(snapshot(SessionState.STOPPED, "p3"))
        assertEquals(RequesterState.Stopped, store.state.value)
        assertEquals(listOf("p1", "p2", "p3"), fake.ready)
        store.stopReceiving()
        assertEquals(1, api.calls.count { it.startsWith("stop") }) // Stop is hidden; a second tap does nothing.

        fake.savedCount = 3
        send(WireEvent.WindowClosed(3))
        assertEquals(RequesterState.Summary(3), store.state.value)
        assertNull(tokens.load(Role.REQUESTER))
        store.finishAndReset()
        assertEquals(RequesterState.Idle, store.state.value)
    }

    @Test fun cancelOnQRScreenRevokes() = runTest {
        val store = asking()
        store.cancelAsking()
        assertTrue(api.calls.contains("revoke s1"))
        assertFalse(api.calls.contains("stop s1"))
        assertEquals(RequesterState.Idle, store.state.value)
        assertNull(tokens.load(Role.REQUESTER))
    }

    @Test fun restoreInStoppedResumesReceivingWithStopHidden() = runTest {
        tokens.save("s1.tok", Role.REQUESTER)
        api.statusState = SessionState.STOPPED
        val store = store()
        store.restore()
        runCurrent()
        assertEquals(RequesterState.Stopped, store.state.value)
        send(snapshot(SessionState.STOPPED, "p7"))
        assertEquals(listOf("p7"), receivings.single().ready)
        assertEquals(RequesterState.Stopped, store.state.value)
        assertFalse(api.calls.any { it.startsWith("stop") })

        // A stop that got no answer before the app was killed is sent again on restore.
        tokens.save("s2.tok", Role.REQUESTER)
        stopPending.set("s2")
        api.statusState = SessionState.CLAIMED
        val other = store()
        other.restore()
        assertTrue(api.calls.contains("stop s2"))
        assertEquals(RequesterState.Stopped, other.state.value)
        assertNull(stopPending.get())
    }

    @Test fun stopAnsweredClosedGoesToSummary() = runTest {
        val store = asking()
        send(WireEvent.SessionClaimed)
        // No answer first: Stop stays hidden and the call is retried with the realtime backoff.
        api.stopResults += ApiError.NETWORK
        api.stopResults += SessionState.CLOSED
        store.stopReceiving()
        assertEquals(RequesterState.Stopped, store.state.value)
        advanceTimeBy((RealtimeClient.backoff(0) * 1000).toLong() - 1)
        runCurrent()
        assertEquals(1, api.calls.count { it == "stop s1" })
        advanceTimeBy(2)
        runCurrent()
        assertEquals(2, api.calls.count { it == "stop s1" })
        assertEquals(RequesterState.Summary(0), store.state.value)
        assertEquals(1, receivings.single().closed)
        assertNull(tokens.load(Role.REQUESTER))
    }

    @Test fun windowClosedToSummary() = runTest {
        val store = asking()
        send(WireEvent.SessionClaimed)
        receivings.single().savedCount = 2
        send(WireEvent.WindowClosed(2))
        assertEquals(RequesterState.Summary(2), store.state.value)
        assertNull(tokens.load(Role.REQUESTER))
    }

    @Test fun snapshotResync() = runTest {
        val store = asking()
        send(snapshot(SessionState.CLAIMED))
        assertEquals(RequesterState.Claimed, store.state.value)
        send(snapshot(SessionState.CLAIMED, "p1", "p2"))
        assertEquals(RequesterState.Receiving, store.state.value)
        assertEquals(listOf("p1", "p2"), receivings.single().ready)
        send(snapshot(SessionState.CLOSED))
        assertEquals(RequesterState.Summary(0), store.state.value)
    }

    @Test fun restoreWithGoneTokenReturnsToIdle() = runTest {
        tokens.save("s9.tok", Role.REQUESTER)
        ledger.markSaved("p1", "s9", SavedLocation.CameraRoll("u"))
        api.statusState = null // network error: keep the token for the next launch
        val store = store()
        store.restore()
        assertEquals("s9.tok", tokens.load(Role.REQUESTER))

        api.statusState = SessionState.EXPIRED
        store.restore()
        assertEquals(RequesterState.Idle, store.state.value)
        assertNull(tokens.load(Role.REQUESTER))
        assertNull(ledger.status("p1"))

        tokens.save("s8.tok", Role.REQUESTER)
        api.statusState = SessionState.CLAIMED
        store.restore()
        runCurrent()
        assertEquals(RequesterState.Claimed, store.state.value)
        assertEquals("s8", store.sessionId)
        assertEquals(1, channels.size)
    }

    @Test fun backgroundClosesConnectionAndForegroundReconnects() = runTest {
        val store = asking()
        send(WireEvent.SessionClaimed)
        store.enterBackground()
        runCurrent()
        assertEquals(1, closedConnections)
        store.enterForeground()
        runCurrent()
        assertEquals(2, channels.size)
        send(WireEvent.PhotoReady("p1"))
        assertEquals(RequesterState.Receiving, store.state.value)
    }

    @Test fun foregroundWithoutSessionDoesNotConnect() = runTest {
        val store = store()
        store.enterForeground()
        runCurrent()
        assertTrue(channels.isEmpty())
        assertEquals(RequesterState.Idle, store.state.value)
    }
}
