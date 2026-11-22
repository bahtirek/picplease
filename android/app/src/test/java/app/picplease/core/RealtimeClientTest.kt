package app.picplease.core

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class RealtimeClientTest {
    private val tokens = MemoryTokenStore().apply { save("s1.requester-secret", Role.REQUESTER) }
    private val config = AppConfig.make(AppConfig.Environment.RELEASE)
    private val claimed = """{"type":"session.claimed","data":{}}"""
    private val snapshot =
        """{"type":"snapshot","data":{"role":"requester","session":${statusJson()},"pendingPhotos":[]}}"""

    private fun TestScope.collect(client: RealtimeClient): MutableList<RealtimeEvent> {
        val events = mutableListOf<RealtimeEvent>()
        backgroundScope.launch { client.events().collect { events += it } }
        runCurrent()
        return events
    }

    private fun client(connector: WebSocketConnector, heartbeat: Long? = null, jitter: Double = 1.0) =
        RealtimeClient(config, Role.REQUESTER, tokens, connector, heartbeat, jitter = { jitter })

    @Test fun tokenSentFirst() = runTest {
        val socket = FakeWebSocket()
        collect(client(FakeConnector(socket)))
        assertEquals("""{"type":"auth","token":"s1.requester-secret"}""", socket.sent.first())
    }

    @Test fun reconnectWithGrowingDelay() = runTest {
        val times = mutableListOf<Long>()
        val connector = WebSocketConnector {
            times += testScheduler.currentTime
            FakeWebSocket().apply { serverClose(1006) }
        }
        collect(client(connector))
        advanceTimeBy(7_001)
        assertEquals(listOf(0L, 1_000L, 3_000L, 7_000L), times)
        assertEquals(30.0, client(connector).backoff(10), 0.0)
    }

    @Test fun noReconnectAfterSessionGoneClose() = runTest {
        val socket = FakeWebSocket().apply { serverClose(4410) }
        val connector = FakeConnector(socket)
        val events = collect(client(connector))
        advanceTimeBy(60_000)
        assertEquals(listOf(RealtimeEvent.SessionGone), events)
        assertEquals(1, connector.connected.size)
    }

    @Test fun missedHeartbeatReconnects() = runTest {
        val first = FakeWebSocket().apply { pingFails = true }
        val connector = FakeConnector(first, FakeWebSocket())
        val events = collect(client(connector, heartbeat = 25_000))
        advanceTimeBy(25_001)
        assertTrue(first.closed)
        assertEquals(listOf(RealtimeEvent.Disconnected), events)
        advanceTimeBy(1_000)
        assertEquals(2, connector.connected.size)
    }

    @Test fun unknownMessagesIgnored() = runTest {
        val socket = FakeWebSocket()
        val events = collect(client(FakeConnector(socket)))
        socket.push("""{"type":"something.new","data":{}}""")
        socket.push("not json")
        socket.push(claimed)
        runCurrent()
        assertEquals(listOf(RealtimeEvent.Message(WireEvent.SessionClaimed)), events)
    }

    @Test fun snapshotAfterEveryReconnect() = runTest {
        val first = FakeWebSocket()
        val second = FakeWebSocket()
        val events = collect(client(FakeConnector(first, second)))
        first.push(snapshot)
        first.serverClose(1006)
        runCurrent()
        advanceTimeBy(1_001)
        second.push(snapshot)
        runCurrent()
        assertEquals(3, events.size)
        assertTrue(events[0] is RealtimeEvent.Message && (events[0] as RealtimeEvent.Message).event is WireEvent.Snapshot)
        assertEquals(RealtimeEvent.Disconnected, events[1])
        assertTrue((events[2] as RealtimeEvent.Message).event is WireEvent.Snapshot)
        assertTrue(second.sent.first().contains("auth"))
    }

    @Test fun noTokenEndsWithSessionGone() = runTest {
        tokens.clearAll()
        val connector = FakeConnector()
        val events = collect(client(connector))
        assertEquals(listOf(RealtimeEvent.SessionGone), events)
        assertEquals(0, connector.connected.size)
    }

    @Test fun jitterScalesDelay() = runTest {
        val times = mutableListOf<Long>()
        val connector = WebSocketConnector {
            times += testScheduler.currentTime
            FakeWebSocket().apply { serverClose(1006) }
        }
        collect(client(connector, jitter = 0.5))
        advanceTimeBy(1_501)
        assertEquals(listOf(0L, 500L, 1_500L), times)
    }
}

class WireEventTest {
    @Test fun decodesTheSevenTypes() {
        val status = statusJson()
        assertTrue(WireEvent.decode("""{"type":"snapshot","data":{"role":"requester","session":$status,"pendingPhotos":[{"photoId":"p1","sizeBytes":3,"uploadedAt":"2026-11-21T10:00:00.123Z"}]}}""") is WireEvent.Snapshot)
        assertEquals(WireEvent.SessionClaimed, WireEvent.decode("""{"type":"session.claimed","data":{"sessionId":"s1"}}"""))
        assertEquals(WireEvent.PhotoReady("p9"), WireEvent.decode("""{"type":"photo.ready","data":{"photoId":"p9"}}"""))
        assertEquals(WireEvent.SessionExpired, WireEvent.decode("""{"type":"session.expired","data":{}}"""))
        assertEquals(WireEvent.WindowClosed(4), WireEvent.decode("""{"type":"window.closed","data":{"delivered":4}}"""))
        assertEquals(WireEvent.SessionEnded, WireEvent.decode("""{"type":"session.ended","data":{}}"""))
        assertEquals(WireEvent.SessionFinished, WireEvent.decode("""{"type":"session.finished","data":{}}"""))
    }

    @Test fun helperSnapshotHasNoPendingPhotos() {
        val event = WireEvent.decode("""{"type":"snapshot","data":{"role":"helper","session":${statusJson()}}}""")
        val data = (event as WireEvent.Snapshot).snapshot
        assertEquals(Role.HELPER, data.role)
        assertEquals(null, data.pendingPhotos)
    }
}
