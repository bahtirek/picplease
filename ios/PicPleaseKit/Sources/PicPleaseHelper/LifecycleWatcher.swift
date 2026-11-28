import Foundation
import PicPleaseCore

/// Runs short work that must finish after the app leaves the screen. `UIApplication.beginBackgroundTask`
/// in the app; tests just run it.
public protocol BackgroundTaskRunning: Sendable {
    func run(_ name: String, _ work: @escaping @Sendable () async -> Void) async
}

/// Way B of finishing (docs/mobile/helper.md): leaving the app sends `requestFinish(30)` once; coming back
/// in under 30 seconds calls `resume()`; later it checks the status and wraps up. Calls run one after another, so a
/// quick background-foreground flip never resumes before the finish went out, and repeated background
/// events send one finish.
@MainActor
public final class LifecycleWatcher {
    public enum Return: Equatable, Sendable {
        /// Still claimed: keep shooting.
        case keepShooting
        /// Finished while away: Wrap-up.
        case finished
        /// Revoked, expired or closed: Session ended.
        case gone
    }

    private let api: HelperAPI
    private let graceSeconds: Int
    private let backgroundTask: BackgroundTaskRunning
    private let now: @Sendable () -> Date
    private var graceSentAt: Date?
    private var last: Task<Void, Never>?

    public init(
        api: HelperAPI, graceSeconds: Int, backgroundTask: BackgroundTaskRunning,
        now: @escaping @Sendable () -> Date = { Date() }
    ) {
        self.api = api
        self.graceSeconds = graceSeconds
        self.backgroundTask = backgroundTask
        self.now = now
    }

    public func didEnterBackground(sessionId: String) {
        guard graceSentAt == nil else { return }
        graceSentAt = now()
        let previous = last
        let api = self.api
        let grace = graceSeconds
        let runner = backgroundTask
        last = Task {
            await previous?.value
            await runner.run("finish-grace") {
                _ = try? await api.requestFinish(sessionId, graceSeconds: grace)
            }
        }
    }

    public func willEnterForeground(sessionId: String) async -> Return {
        guard let sentAt = graceSentAt else { return .keepShooting }
        graceSentAt = nil
        let previous = last
        let task = Task { () -> Return in
            await previous?.value
            return await self.check(sessionId, away: self.now().timeIntervalSince(sentAt))
        }
        last = Task { _ = await task.value }
        return await task.value
    }

    /// Forget a sent grace (the session finished another way).
    public func reset() {
        graceSentAt = nil
    }

    private func check(_ sessionId: String, away: TimeInterval) async -> Return {
        if away < TimeInterval(graceSeconds) {
            do {
                let status = try await api.resume(sessionId)
                return Self.map(status.state)
            } catch .sessionFinished {
                return .finished
            } catch .sessionGone, .unauthorized {
                return .gone
            } catch {
                return .keepShooting  // No answer: carry on; the realtime snapshot corrects it.
            }
        }
        // Away longer than the grace: wrap up, as the web page does. A session still claimed (the grace
        // finish did not land, or the server has not run it yet) is finished now.
        do {
            switch try await api.getStatus(sessionId, as: .helper).state {
            case .pending, .claimed:
                _ = try? await api.requestFinish(sessionId, graceSeconds: nil)
                return .finished
            case .finished: return .finished
            case .stopped, .revoked, .expired, .closed: return .gone
            }
        } catch .sessionGone, .unauthorized, .notFound {
            return .gone
        } catch {
            return .finished
        }
    }

    static func map(_ state: SessionState) -> Return {
        switch state {
        case .pending, .claimed: .keepShooting
        case .finished: .finished
        case .stopped, .revoked, .expired, .closed: .gone
        }
    }
}
