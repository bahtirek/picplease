import Foundation
import Testing

@testable import PicPleaseCore
@testable import PicPleaseHelper

/// docs/mobile/tests.md, LifecycleWatcher (4).
@MainActor
@Suite struct LifecycleWatcherTests {
    let log = EventLog()
    let api: FakeHelperAPI
    let clock = TestClock()
    let watcher: LifecycleWatcher

    init() {
        api = FakeHelperAPI(log: log)
        let clock = self.clock
        watcher = LifecycleWatcher(
            api: api, graceSeconds: 30, backgroundTask: ImmediateBackgroundTask(), now: { clock.now })
    }

    @Test func backgroundSendsGraceFinish() async {
        watcher.didEnterBackground(sessionId: "s1")
        #expect(await eventually { log.items == ["finish 30"] })
    }

    @Test func foregroundWithinGraceResumes() async {
        watcher.didEnterBackground(sessionId: "s1")
        clock.advance(29)
        #expect(await watcher.willEnterForeground(sessionId: "s1") == .keepShooting)
        #expect(log.items == ["finish 30", "resume"])
    }

    @Test func foregroundAfterGraceChecksStatus() async {
        watcher.didEnterBackground(sessionId: "s1")
        clock.advance(45)
        api.statusState = .finished
        #expect(await watcher.willEnterForeground(sessionId: "s1") == .finished)
        #expect(log.items == ["finish 30", "status s1"])

        // Gone while away.
        watcher.didEnterBackground(sessionId: "s1")
        clock.advance(45)
        api.statusState = .revoked
        #expect(await watcher.willEnterForeground(sessionId: "s1") == .gone)
    }

    @Test func rapidFlappingSendsNoDuplicates() async {
        let finishGate = SleepGate()
        api.finishGate = finishGate
        watcher.didEnterBackground(sessionId: "s1")
        watcher.didEnterBackground(sessionId: "s1")
        watcher.didEnterBackground(sessionId: "s1")
        clock.advance(1)
        async let first = watcher.willEnterForeground(sessionId: "s1")
        async let second = watcher.willEnterForeground(sessionId: "s1")
        // The resume waits for the finish still in flight.
        #expect(await eventually { finishGate.waiting == 1 })
        #expect(log.count("resume") == 0)
        finishGate.fire()
        let results = await [first, second]
        #expect(results == [.keepShooting, .keepShooting])
        #expect(log.items == ["finish 30", "resume"])
    }
}
