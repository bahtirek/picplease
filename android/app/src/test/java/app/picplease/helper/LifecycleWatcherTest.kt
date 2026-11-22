package app.picplease.helper

import app.picplease.core.SessionState
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** docs/mobile/tests.md, LifecycleWatcher (4). */
@OptIn(ExperimentalCoroutinesApi::class)
class LifecycleWatcherTest {
    @get:Rule val folder = TemporaryFolder()

    private fun TestScope.setup(): Pair<Harness, LifecycleWatcher> {
        val h = Harness(this, folder.root)
        return h to LifecycleWatcher(h.api, 30, h.scope, h::now)
    }

    @Test fun backgroundSendsGraceFinish() = runTest {
        val (h, watcher) = setup()
        watcher.didEnterBackground("s1")
        runCurrent()
        assertEquals(listOf("finish 30"), h.log.items)
    }

    @Test fun foregroundWithinGraceResumes() = runTest {
        val (h, watcher) = setup()
        watcher.didEnterBackground("s1")
        advanceTimeBy(29_000)
        assertEquals(LifecycleWatcher.Return.KEEP_SHOOTING, watcher.willEnterForeground("s1"))
        assertEquals(listOf("finish 30", "resume"), h.log.items)
    }

    @Test fun foregroundAfterGraceChecksStatus() = runTest {
        val (h, watcher) = setup()
        watcher.didEnterBackground("s1")
        advanceTimeBy(45_000)
        h.api.statusState = SessionState.FINISHED
        assertEquals(LifecycleWatcher.Return.FINISHED, watcher.willEnterForeground("s1"))
        assertEquals(listOf("finish 30", "status s1"), h.log.items)

        // Gone while away.
        watcher.didEnterBackground("s1")
        advanceTimeBy(45_000)
        h.api.statusState = SessionState.REVOKED
        assertEquals(LifecycleWatcher.Return.GONE, watcher.willEnterForeground("s1"))
    }

    @Test fun rapidFlappingSendsNoDuplicates() = runTest {
        val (h, watcher) = setup()
        val finishGate = CompletableDeferred<Unit>().also { h.api.finishGate = it }
        repeat(3) { watcher.didEnterBackground("s1") }
        advanceTimeBy(1_000)
        val first = h.scope.async { watcher.willEnterForeground("s1") }
        val second = h.scope.async { watcher.willEnterForeground("s1") }
        runCurrent()
        // The resume waits for the finish still in flight.
        assertEquals(0, h.log.count("resume"))
        finishGate.complete(Unit)
        assertEquals(LifecycleWatcher.Return.KEEP_SHOOTING, first.await())
        assertEquals(LifecycleWatcher.Return.KEEP_SHOOTING, second.await())
        assertEquals(listOf("finish 30", "resume"), h.log.items)
    }
}
