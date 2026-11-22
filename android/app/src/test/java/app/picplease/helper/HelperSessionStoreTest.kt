package app.picplease.helper

import app.picplease.core.ApiError
import app.picplease.core.RealtimeEvent
import app.picplease.core.Role
import app.picplease.core.SessionState
import app.picplease.core.T0
import app.picplease.core.WireEvent
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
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

/** docs/mobile/tests.md, Helper store (11). */
@OptIn(ExperimentalCoroutinesApi::class)
class HelperSessionStoreTest {
    @get:Rule val folder = TemporaryFolder()

    private fun TestScope.harness() = Harness(this, folder.root).also {
        it.api.claimed = Samples.claimed(Samples.SESSION_ID)
    }

    @Test fun validScanToShooting() = runTest {
        val h = harness()
        val store = h.makeStore()
        store.startHelping()
        assertEquals(HelperState.Scanning, store.state.value)
        store.scanned(Samples.LINK)

        assertEquals(HelperState.Shooting, store.state.value)
        assertEquals(Samples.SESSION_ID, store.sessionId)
        assertEquals(listOf("claim ${Samples.SESSION_ID} c2VjcmV0"), h.log.items)
        assertEquals("${Samples.SESSION_ID}.random", h.tokens.load(Role.HELPER))
        assertTrue(h.coordinator.submit(Samples.RAW)) // Uploads started for the session.
    }

    @Test fun alreadyClaimed() = runTest {
        val h = harness()
        h.api.claimError = ApiError.ALREADY_CLAIMED
        val store = h.makeStore()
        store.startHelping()
        store.scanned(Samples.LINK)
        assertEquals(HelperState.CodeProblem(HelperCodeProblem.USED), store.state.value)
        assertNull(h.tokens.load(Role.HELPER))
    }

    @Test fun unknownCode() = runTest {
        val h = harness()
        val store = h.makeStore()
        store.startHelping()
        store.scanned("https://example.com/s/${Samples.SESSION_ID}#c2VjcmV0")
        assertEquals(HelperState.CodeProblem(HelperCodeProblem.INVALID), store.state.value)
        assertTrue(h.log.items.isEmpty()) // Not our link: no claim.

        // Our link, but the server does not know it.
        h.api.claimError = ApiError.NOT_FOUND
        store.resetToHome()
        store.startHelping()
        store.scanned(Samples.LINK)
        assertEquals(HelperState.CodeProblem(HelperCodeProblem.INVALID), store.state.value)
    }

    @Test fun deepLinkSkipsScanning() = runTest {
        val h = harness()
        val store = h.makeStore()
        store.claim(SessionLink(Samples.SESSION_ID, "c2VjcmV0"))
        assertEquals(HelperState.Shooting, store.state.value)
        assertEquals(1, h.log.count("claim"))
    }

    @Test fun offlineClaimShowsError() = runTest {
        val h = harness()
        h.api.claimError = ApiError.NETWORK
        val store = h.makeStore()
        store.startHelping()
        store.scanned(Samples.LINK)
        assertEquals(HelperState.CodeProblem(HelperCodeProblem.OFFLINE), store.state.value)
        assertEquals("No connection. You need to be online to help.", HelperWording.message(HelperCodeProblem.OFFLINE))
    }

    @Test fun finishGoesToWrapUpOnceUrlsReady() = runTest {
        val h = harness()
        val store = h.shootingStore()
        val issueGate = CompletableDeferred<Unit>().also { h.api.issueGate = it }
        assertTrue(h.coordinator.submit(Samples.RAW))
        runCurrent()

        h.scope.launch { store.finishTapped() }
        runCurrent()
        assertTrue(store.finishing.value)
        assertEquals(0, h.log.count("finish")) // Waits for the URL.

        issueGate.complete(Unit)
        runCurrent()
        // The finish goes out once the photo has its URL; the photo itself still drains.
        assertTrue(h.log.items.indexOf("finish now") > h.log.items.indexOf("issued p1"))
        assertTrue("put p1" in h.log.items)
        assertEquals(HelperState.WrappingUp, store.state.value) // The photo is still uploading.
        assertFalse(store.finishing.value)
    }

    @Test fun sessionEndedEvent() = runTest {
        val h = harness()
        val store = h.shootingStore()
        assertTrue(h.coordinator.submit(Samples.RAW))
        runCurrent()
        assertEquals(UploadJob.Status.UPLOADING, h.job()?.status)

        h.realtime.trySend(RealtimeEvent.Message(WireEvent.SessionEnded))
        runCurrent()
        assertEquals(HelperState.Ended, store.state.value)
        assertEquals(UploadJob.Status.DISCARDED, h.job()?.status)
        assertEquals(1, h.uploader.cancelled.size)
        assertNull(h.tokens.load(Role.HELPER))

        store.resetToHome()
        assertEquals(HelperState.Idle, store.state.value)
    }

    @Test fun sessionFinishedEvent() = runTest {
        val h = harness()
        val store = h.shootingStore()
        assertTrue(h.coordinator.submit(Samples.RAW))
        runCurrent()

        store.handleEvent(RealtimeEvent.Message(WireEvent.SessionFinished))
        assertEquals(HelperState.WrappingUp, store.state.value)
        // The photo already handed off keeps going and is confirmed; then everything is sent.
        h.uploader.complete(h.job()!!.id, UploadOutcome.Success)
        runCurrent()
        assertEquals(HelperState.Done, store.state.value)
        assertTrue("confirm p1" in h.log.items)
    }

    @Test fun finishedSnapshotOnForeground() = runTest {
        val h = harness()
        val store = h.shootingStore()
        store.enterBackground()
        advanceTimeBy(10_000)
        store.enterForeground()
        assertEquals(HelperState.Shooting, store.state.value) // Resumed within the grace.

        // The reconnect after returning brings a snapshot that says finished.
        h.realtime.trySend(RealtimeEvent.Message(Samples.snapshot("s1", SessionState.FINISHED)))
        runCurrent()
        assertEquals(HelperState.Done, store.state.value)
        assertEquals(listOf("claim s1 secret", "finish 30", "resume"), h.log.items)
    }

    @Test fun doneAndResetClearTheToken() = runTest {
        val h = harness()
        val store = h.shootingStore()
        store.handleEvent(RealtimeEvent.Message(WireEvent.SessionFinished))
        assertEquals(HelperState.Done, store.state.value)
        store.doneTapped()
        assertEquals(HelperState.Idle, store.state.value)
        runCurrent()
        assertNull(h.tokens.load(Role.HELPER))

        // Reset from the camera-denied screen finishes the session and clears the token too.
        val second = h.shootingStore()
        second.cameraDenied()
        second.resetToHome()
        assertEquals(HelperState.Idle, second.state.value)
        assertEquals("finish now", h.log.items.last())
        runCurrent()
        assertNull(h.tokens.load(Role.HELPER))
    }

    @Test fun restoreWithGoneSession() = runTest {
        val h = harness()
        h.tokens.save("s1.random", Role.HELPER)
        val job = UploadJob(id = "j1", sessionId = "s1", fileName = "j1.jpg", createdAt = T0)
        h.storedJob(job)
        h.api.statusError = ApiError.SESSION_GONE

        val store = h.makeStore()
        store.restore()
        runCurrent()
        assertEquals(HelperState.Idle, store.state.value)
        assertNull(h.tokens.load(Role.HELPER))
        assertEquals(0, h.queue.counts.value.inFlight)
        assertTrue(h.queue.jobs.isEmpty())
        assertFalse(folder.root.resolve("j1.jpg").exists())
    }
}
