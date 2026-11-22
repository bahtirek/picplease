package app.picplease.helper

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** docs/mobile/tests.md, CameraViewModel (6). */
@OptIn(ExperimentalCoroutinesApi::class)
class CameraViewModelTest {
    @get:Rule val folder = TemporaryFolder()
    private val connectivity = FakeConnectivity()

    private class Setup(val h: Harness, val model: CameraViewModel, val store: HelperSessionStore, val camera: FakeCamera)

    private suspend fun TestScope.setup(denied: Boolean = false): Setup {
        val h = Harness(this, folder.root)
        val camera = FakeCamera(h.log).apply { if (denied) permission = CameraPermission.DENIED }
        val store = h.shootingStore()
        val model = CameraViewModel(camera, h.coordinator, connectivity, store, h.scope)
        model.appear()
        runCurrent()
        return Setup(h, model, store, camera)
    }

    @Test fun shutterBlockedOffline() = runTest {
        val s = setup()
        connectivity.set(false)
        runCurrent()
        assertFalse(s.model.isOnline.value)
        assertFalse(s.model.isShutterEnabled)

        s.model.shutterTapped()
        assertEquals(0, s.h.log.count("capture"))
        assertTrue(s.h.queue.jobs.isEmpty())

        connectivity.set(true)
        runCurrent()
        assertTrue(s.model.isShutterEnabled)
    }

    @Test fun fullBufferShowsAlertWithNoBackendCall() = runTest {
        val s = setup()
        repeat(5) { s.model.shutterTapped() }
        runCurrent()
        assertEquals(5, s.h.log.count("put"))
        assertTrue(s.model.isBufferFull)
        assertFalse(s.model.isShutterEnabled)
        assertEquals("All 5 sending, one second…", HelperWording.BUFFER_FULL)

        s.model.shutterTapped()
        runCurrent()
        assertEquals(5, s.h.log.count("capture"))
        assertEquals(5, s.h.log.count("issue"))
    }

    @Test fun captureCompressEnqueue() = runTest {
        val s = setup()
        s.model.shutterTapped()
        assertTrue(s.model.showSendingToast.value)
        runCurrent()

        val items = s.h.log.items.filter { it in listOf("capture", "compress", "put p1") }
        assertEquals(listOf("capture", "compress", "put p1"), items)
        assertEquals(1, s.h.queue.jobs.size)
        assertEquals(1, s.model.counts.value.inFlight)

        advanceTimeBy(CameraViewModel.TOAST_MILLIS + 1)
        assertFalse(s.model.showSendingToast.value)
    }

    @Test fun alertDismissesWhenSlotFrees() = runTest {
        val s = setup()
        repeat(5) { s.model.shutterTapped() }
        runCurrent()
        assertTrue(s.model.isBufferFull)

        s.h.uploader.complete(s.h.job(0)!!.id, UploadOutcome.Success)
        runCurrent()
        assertFalse(s.model.isBufferFull)
        assertTrue(s.model.isShutterEnabled)
        assertEquals(1, s.model.counts.value.sent)
    }

    @Test fun finishWaitsForPendingUrls() = runTest {
        val s = setup()
        val issueGate = CompletableDeferred<Unit>().also { s.h.api.issueGate = it }
        s.model.shutterTapped()
        runCurrent()

        s.h.scope.launch { s.model.finishTapped() }
        runCurrent()
        assertTrue(s.model.finishing.value)
        assertFalse(s.model.isShutterEnabled)
        assertEquals(0, s.h.log.count("finish"))

        issueGate.complete(Unit)
        runCurrent()
        assertTrue(s.h.log.items.indexOf("finish now") > s.h.log.items.indexOf("issued p1"))
        assertEquals(HelperState.WrappingUp, s.store.state.value)
    }

    @Test fun deniedCamera() = runTest {
        val s = setup(denied = true)
        assertEquals(HelperState.CameraDenied, s.store.state.value)
        assertEquals(0, s.h.log.count("camera start"))
    }
}
