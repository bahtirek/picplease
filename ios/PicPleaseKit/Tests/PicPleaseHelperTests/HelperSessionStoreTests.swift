import Foundation
import Testing

@testable import PicPleaseCore
@testable import PicPleaseHelper

/// docs/mobile/tests.md, Helper store (11).
@MainActor
@Suite struct HelperSessionStoreTests {
    let h = Harness()

    init() {
        h.api.claimResult = .success(Samples.claimed(Samples.sessionId))
    }

    @Test func validScanToShooting() async {
        let store = h.makeStore()
        store.startHelping()
        #expect(store.state == .scanning)
        await store.scanned(Samples.link)

        #expect(store.state == .shooting)
        #expect(store.sessionId == Samples.sessionId)
        #expect(h.log.items == ["claim \(Samples.sessionId) c2VjcmV0"])
        #expect(h.tokens.load(.helper) == "\(Samples.sessionId).random")
        #expect(h.coordinator.submit(Data("raw".utf8)))  // Uploads started for the session.
    }

    @Test func alreadyClaimed() async {
        h.api.claimResult = .failure(.alreadyClaimed)
        let store = h.makeStore()
        store.startHelping()
        await store.scanned(Samples.link)
        #expect(store.state == .codeProblem(.used))
        #expect(h.tokens.load(.helper) == nil)
    }

    @Test func unknownCode() async {
        let store = h.makeStore()
        store.startHelping()
        await store.scanned("https://example.com/s/\(Samples.sessionId)#c2VjcmV0")
        #expect(store.state == .codeProblem(.invalid))
        #expect(h.log.items.isEmpty)  // Not our link: no claim.

        // Our link, but the server does not know it.
        h.api.claimResult = .failure(.notFound)
        await store.resetToHome()
        store.startHelping()
        await store.scanned(Samples.link)
        #expect(store.state == .codeProblem(.invalid))
    }

    @Test func deepLinkSkipsScanning() async {
        let store = h.makeStore()
        await store.claim(SessionLink(sessionId: Samples.sessionId, secret: "c2VjcmV0"))
        #expect(store.state == .shooting)
        #expect(h.log.count("claim") == 1)
    }

    @Test func offlineClaimShowsError() async {
        h.api.claimResult = .failure(.network)
        let store = h.makeStore()
        store.startHelping()
        await store.scanned(Samples.link)
        #expect(store.state == .codeProblem(.offline))
        #expect(HelperWording.message(for: .offline) == "No connection. You need to be online to help.")
    }

    @Test func finishGoesToWrapUpOnceUrlsReady() async {
        let store = await h.shootingStore()
        let issueGate = SleepGate()
        h.api.issueGate = issueGate
        #expect(h.coordinator.submit(Data("raw".utf8)))
        #expect(await eventually { issueGate.waiting == 1 })

        let finishing = Task { await store.finishTapped() }
        #expect(await eventually { store.isFinishing })
        try? await Task.sleep(for: .milliseconds(20))
        #expect(h.log.count("finish") == 0)  // Waits for the URL.

        issueGate.fire()
        await finishing.value
        #expect(h.log.items.suffix(2) == ["put p1", "finish now"])
        #expect(store.state == .wrappingUp)  // The photo is still uploading.
        #expect(!store.isFinishing)
    }

    @Test func sessionEndedEvent() async {
        let store = await h.shootingStore()
        #expect(h.coordinator.submit(Data("raw".utf8)))
        _ = await eventually { h.job()?.status == .uploading }

        h.realtime.continuation.yield(.message(.sessionEnded))
        #expect(await eventually { store.state == .ended })
        #expect(h.job()?.status == .discarded)
        #expect(h.uploader.cancelled.count == 1)
        #expect(h.tokens.load(.helper) == nil)

        await store.resetToHome()
        #expect(store.state == .idle)
    }

    @Test func sessionFinishedEvent() async {
        let store = await h.shootingStore()
        #expect(h.coordinator.submit(Data("raw".utf8)))
        _ = await eventually { h.job()?.status == .uploading }

        store.handleEvent(.message(.sessionFinished))
        #expect(store.state == .wrappingUp)
        // The photo already handed off keeps going and is confirmed; then everything is sent.
        h.uploader.complete(h.job()!.id, .success)
        #expect(await eventually { store.state == .done })
        #expect(h.log.items.contains("confirm p1"))
    }

    @Test func finishedSnapshotOnForeground() async {
        let store = await h.shootingStore()
        store.enterBackground()
        h.clock.advance(10)
        await store.enterForeground()
        #expect(store.state == .shooting)  // Resumed within the grace.

        // The reconnect after returning brings a snapshot that says finished.
        h.realtime.continuation.yield(.message(.snapshot(Samples.snapshot("s1", .finished))))
        #expect(await eventually { store.state == .done })
        #expect(h.log.items == ["claim s1 secret", "finish 30", "resume"])
    }

    @Test func doneAndResetClearTheToken() async {
        let store = await h.shootingStore()
        store.handleEvent(.message(.sessionFinished))
        #expect(store.state == .done)
        store.doneTapped()
        #expect(store.state == .idle)
        #expect(await eventually { h.tokens.load(.helper) == nil })

        // Reset from the camera-denied screen finishes the session and clears the token too.
        let second = await h.shootingStore()
        second.cameraDenied()
        await second.resetToHome()
        #expect(second.state == .idle)
        #expect(h.log.items.last == "finish now")
        #expect(await eventually { h.tokens.load(.helper) == nil })
    }

    @Test func restoreWithGoneSession() async {
        h.tokens.save("s1.random", for: .helper)
        var job = UploadJob(sessionId: "s1", createdAt: Samples.date)
        job.fileName = "\(job.id).jpg"
        try? Data("jpeg".utf8).write(to: h.directory.appending(path: job.fileName!))
        h.jobStore.insert(job)
        h.api.statusError = .sessionGone

        let store = h.makeStore()
        await store.restore()
        #expect(store.state == .idle)
        #expect(h.tokens.load(.helper) == nil)
        #expect(h.queue.counts.inFlight == 0)
        #expect(h.queue.jobs.isEmpty)
    }
}
