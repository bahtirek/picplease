import Foundation
import Testing

@testable import PicPleaseCore
@testable import PicPleaseRequester

/// docs/mobile/tests.md, Requester store (16).
@MainActor
@Suite struct RequesterSessionStoreTests {
    let log = EventLog()
    let api: FakeRequesterAPI
    let tokens = InMemoryTokenStore()
    let gate = SleepGate()
    let ledger = PhotoLedger(fileURL: tempDirectory().appending(path: "ledger.json"))
    let realtime = AsyncStream<RealtimeEvent>.makeStream()
    let receivingBox = ReceivingBox()
    let defaults = testDefaults()

    @MainActor final class ReceivingBox {
        var made: [String: FakeReceiving] = [:]
    }

    init() {
        api = FakeRequesterAPI(log: log)
    }

    func makeStore(realtime connect: (@MainActor () -> AsyncStream<RealtimeEvent>)? = nil) -> RequesterSessionStore {
        let stream = realtime.stream
        let box = receivingBox
        return RequesterSessionStore(
            api: api, tokens: tokens, push: FakePush(log: log), ledger: ledger,
            realtime: connect ?? { stream },
            makeReceiving: { id in
                let fake = FakeReceiving()
                box.made[id] = fake
                return fake
            },
            now: { Samples.date }, sleep: { [gate] in try await gate.sleep($0) }, defaults: defaults)
    }

    func showingQR(_ id: String = "s1") async -> RequesterSessionStore {
        api.queueCreate(.success(Samples.created(id)))
        let store = makeStore()
        await store.startAsking()
        return store
    }

    @Test func createToShowingQR() async throws {
        let store = await showingQR()
        guard case .showingQR(let qr) = store.state else {
            Issue.record("state \(store.state)")
            return
        }
        #expect(qr.sessionId == "s1")
        #expect(qr.png == Data("png".utf8))
        #expect(tokens.load(.requester) == "s1.random")
        #expect(await eventually { gate.requested == [300] })  // countdown to expiresAt
        #expect(await eventually { log.items.contains("push s1") })
    }

    @Test func failedCreate() async {
        api.queueCreate(.failure(.rateLimited))
        let store = makeStore()
        await store.startAsking()
        #expect(store.state == .failed(.rateLimited))
        #expect(tokens.load(.requester) == nil)
    }

    @Test func claimEvent() async {
        let store = await showingQR()
        await store.handleEvent(.message(.sessionClaimed))
        #expect(store.state == .claimed)
    }

    @Test func firstPhotoToReceiving() async {
        let store = await showingQR()
        await store.handleEvent(.message(.sessionClaimed))
        await store.handleEvent(.message(.photoReady(photoId: "p1")))
        #expect(store.state == .receiving)
        #expect(receivingBox.made["s1"]?.ready == ["p1"])
    }

    @Test func expiryShowsNobodyScanned() async {
        let store = await showingQR()
        await store.handleEvent(.message(.sessionExpired))
        #expect(store.state == .nobodyScanned)
        #expect(tokens.load(.requester) == nil)
    }

    @Test func countdownAtZeroTriggersStatusCheck() async {
        let store = await showingQR()
        api.statusResult = .success(Samples.status("s1", .expired))
        #expect(await eventually { gate.waiting == 1 })
        gate.fire()
        #expect(await eventually { store.state == .nobodyScanned })
        #expect(log.items.contains("status s1"))
    }

    @Test func tryAgainMakesFreshSession() async {
        let store = await showingQR("s1")
        await store.handleEvent(.message(.sessionExpired))
        api.queueCreate(.success(Samples.created("s2")))
        await store.tryAgain()
        guard case .showingQR(let qr) = store.state else {
            Issue.record("state \(store.state)")
            return
        }
        #expect(qr.sessionId == "s2")
        #expect(log.count("create") == 2)
        #expect(tokens.load(.requester) == "s2.random")
    }

    @Test func stopCallsStopStaysOnReceivingThenSummaryOnWindowClosed() async {
        let store = await showingQR()
        await store.handleEvent(.message(.photoReady(photoId: "p1")))
        await store.stopReceiving()
        #expect(log.items.contains("stop s1"))
        #expect(!log.items.contains("revoke s1"))
        #expect(store.state == .stopped)  // Receiving with Stop hidden.
        let fake = receivingBox.made["s1"]
        #expect(fake?.closed == false)  // Nothing cancelled.
        #expect(tokens.load(.requester) == "s1.random")

        // Photos the helper already sent still arrive; the state stays stopped.
        await store.handleEvent(.message(.photoReady(photoId: "p2")))
        await store.applySnapshot(Samples.snapshot("s1", .stopped, pending: ["p3"]))
        #expect(store.state == .stopped)
        #expect(fake?.ready == ["p1", "p2"])
        #expect(fake?.applied == [["p3"]])
        await store.stopReceiving()
        #expect(log.count("stop") == 1)  // Stop is hidden; a second tap does nothing.

        fake?.savedCount = 3
        await store.handleEvent(.message(.windowClosed(delivered: 3)))
        #expect(store.state == .summary(received: 3))
        #expect(tokens.load(.requester) == nil)
    }

    @Test func cancelOnQRScreenRevokes() async {
        let store = await showingQR()
        await store.cancelAsking()
        #expect(log.items.contains("revoke s1"))
        #expect(!log.items.contains("stop s1"))
        #expect(store.state == .idle)
        #expect(tokens.load(.requester) == nil)
    }

    @Test func restoreInStoppedResumesReceivingWithStopHidden() async {
        tokens.save("s1.random", for: .requester)
        api.statusResult = .success(Samples.status("s1", .stopped))
        let store = makeStore()
        await store.restore()
        #expect(store.state == .stopped)
        realtime.continuation.yield(.message(.snapshot(Samples.snapshot("s1", .stopped, pending: ["p7"]))))
        #expect(await eventually { receivingBox.made["s1"]?.applied == [["p7"]] })
        #expect(store.state == .stopped)
        #expect(log.count("stop") == 0)

        // A stop that got no answer before the app was killed is sent again on restore.
        let other = makeStore()
        tokens.save("s2.random", for: .requester)
        defaults.set("s2", forKey: RequesterSessionStore.stopPendingKey)
        api.statusResult = .success(Samples.status("s2", .claimed))
        await other.restore()
        #expect(log.items.contains("stop s2"))
        #expect(other.state == .stopped)
        #expect(defaults.string(forKey: RequesterSessionStore.stopPendingKey) == nil)
    }

    @Test func stopAnsweredClosedGoesToSummary() async {
        let store = await showingQR()
        #expect(await eventually { gate.waiting == 1 })  // The countdown, cancelled by the claim.
        await store.handleEvent(.message(.sessionClaimed))
        #expect(await eventually { gate.waiting == 0 })
        // No answer first: Stop stays hidden and the call is retried with the realtime backoff.
        api.queueStop(.failure(.network), .success(.closed))
        await store.stopReceiving()
        #expect(store.state == .stopped)
        #expect(await eventually { gate.waiting == 1 })
        #expect(gate.requested.last == RealtimeClient.backoff(0))
        gate.fire()
        #expect(await eventually { store.state == .summary(received: 0) })
        #expect(log.count("stop s1") == 2)
        #expect(receivingBox.made["s1"]?.closed == true)
        #expect(tokens.load(.requester) == nil)
    }

    @Test func windowClosedToSummary() async {
        let store = await showingQR()
        await store.handleEvent(.message(.photoReady(photoId: "p1")))
        receivingBox.made["s1"]?.savedCount = 1
        await store.handleEvent(.message(.windowClosed(delivered: 1)))
        #expect(store.state == .summary(received: 1))
        #expect(tokens.load(.requester) == nil)
        store.finishAndReset()
        #expect(store.state == .idle)
    }

    @Test func snapshotResync() async {
        let store = await showingQR()
        // Missed the claim and two photos while disconnected.
        await store.applySnapshot(Samples.snapshot("s1", .claimed, pending: ["p1", "p2"]))
        #expect(store.state == .receiving)
        #expect(receivingBox.made["s1"]?.applied == [["p1", "p2"]])

        let quiet = await showingQR("s2")
        await quiet.applySnapshot(Samples.snapshot("s2", .claimed))
        #expect(quiet.state == .claimed)
    }

    @Test func backgroundClosesConnectionAndForegroundReconnects() async {
        var latest: AsyncStream<RealtimeEvent>.Continuation?
        let log = self.log
        api.queueCreate(.success(Samples.created("s1")))
        let store = makeStore(realtime: {
            log.add("open")
            let (stream, continuation) = AsyncStream<RealtimeEvent>.makeStream()
            continuation.onTermination = { _ in log.add("close") }
            latest = continuation
            return stream
        })
        await store.startAsking()
        await store.handleEvent(.message(.sessionClaimed))
        #expect(log.count("open") == 1)

        store.enterBackground()
        #expect(await eventually { log.count("close") == 1 })
        store.enterBackground()
        store.enterForeground()
        store.enterForeground()
        #expect(log.count("open") == 2)  // One reconnect, however many calls.

        // The snapshot after reconnecting brings the photo sent while in the background.
        latest?.yield(.message(.snapshot(Samples.snapshot("s1", .claimed, pending: ["p1"]))))
        #expect(await eventually { store.state == .receiving })
        #expect(receivingBox.made["s1"]?.applied == [["p1"]])
    }

    @Test func foregroundWithoutSessionDoesNotConnect() async {
        let store = makeStore(realtime: { [log] in
            log.add("open")
            return AsyncStream { _ in }
        })
        store.enterBackground()
        store.enterForeground()
        #expect(log.count("open") == 0)
        #expect(store.state == .idle)
    }

    @Test func restoreWithGoneTokenReturnsToIdle() async throws {
        tokens.save("s1.random", for: .requester)
        try ledger.markSaved("p1", sessionId: "s1", location: .cameraRoll(assetId: "a1"))
        api.statusResult = .failure(.unauthorized)
        let store = makeStore()
        await store.restore()
        #expect(store.state == .idle)
        #expect(tokens.load(.requester) == nil)
        #expect(ledger.status("p1") == nil)

        // A live one resumes receiving and listens for the snapshot.
        tokens.save("s3.random", for: .requester)
        api.statusResult = .success(Samples.status("s3", .claimed))
        await store.restore()
        #expect(store.state == .claimed)
        realtime.continuation.yield(.message(.snapshot(Samples.snapshot("s3", .claimed, pending: ["p7"]))))
        #expect(await eventually { store.state == .receiving })
    }
}
