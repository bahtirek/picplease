import Foundation
import Observation
import PicPleaseCore

/// The helper's screen state (docs/mobile/helper.md).
public enum HelperState: Equatable, Sendable {
    case idle
    case scanning
    case claiming
    case shooting
    /// Finished; photos may still be sending in the background.
    case wrappingUp
    /// Finished and everything is sent.
    case done
    case codeProblem(CodeProblem)
    /// The requester stopped, or the session is otherwise gone (a modal).
    case ended
    case cameraDenied
}

public enum CodeProblem: Equatable, Sendable {
    /// `ALREADY_CLAIMED`.
    case used
    /// Not our link, unknown, expired, revoked or finished.
    case invalid
    /// No connection or no usable answer.
    case offline

    static func from(_ error: ApiError) -> CodeProblem {
        switch error {
        case .alreadyClaimed: .used
        case .network, .rateLimited, .server, .malformed: .offline
        case .notFound, .sessionGone, .sessionFinished, .unauthorized, .invalidRequest, .uploadLimitReached:
            .invalid
        }
    }
}

/// Owns the helper session: scan or link, claim, shooting, the three ways of finishing, restore.
@MainActor
@Observable
public final class HelperSessionStore {
    public private(set) var state: HelperState = .idle
    public private(set) var sessionId: String?
    /// Finish was tapped and the app waits for URLs (up to 10 s) before finishing.
    public private(set) var isFinishing = false

    /// How long Finish waits for captured photos to get their URL.
    static let finishUrlWait: TimeInterval = 10

    private let api: HelperAPI
    private let tokens: TokenStoring
    private let uploads: HelperUploads
    private let lifecycle: LifecycleWatcher
    private let linkHost: String
    private let fallbackLimits: SessionLimits
    private let realtime: @MainActor () -> AsyncStream<RealtimeEvent>

    @ObservationIgnored private var eventsTask: Task<Void, Never>?
    @ObservationIgnored private var drainTask: Task<Void, Never>?

    public init(
        api: HelperAPI,
        tokens: TokenStoring,
        uploads: HelperUploads,
        lifecycle: LifecycleWatcher,
        config: AppConfig,
        realtime: @escaping @MainActor () -> AsyncStream<RealtimeEvent>
    ) {
        self.api = api
        self.tokens = tokens
        self.uploads = uploads
        self.lifecycle = lifecycle
        self.linkHost = config.linkHost
        self.fallbackLimits = config.fallbackLimits
        self.realtime = realtime
        uploads.onSessionFinished = { [weak self] id in
            guard let self, self.sessionId == id, self.state == .shooting || self.state == .cameraDenied else { return }
            self.wrapUp()
        }
        uploads.onSessionGone = { [weak self] id in
            guard let self, self.sessionId == id, self.state == .shooting || self.state == .cameraDenied else { return }
            self.end()
        }
    }

    // MARK: Actions

    /// Home: "Help someone".
    public func startHelping() {
        guard state == .idle else { return }
        state = .scanning
    }

    /// The scanner read a QR code. Anything that is not our link is a code problem.
    public func scanned(_ text: String) async {
        guard state == .scanning else { return }
        guard let link = SessionLinkParser.parse(text, host: linkHost) else {
            state = .codeProblem(.invalid)
            return
        }
        await claim(link)
    }

    /// From a scan or a link opened while idle: claim, save the token, start the connection and uploads.
    public func claim(_ link: SessionLink) async {
        guard state == .idle || state == .scanning else { return }
        state = .claiming
        let claimed: ClaimedSession
        do {
            claimed = try await api.claimSession(link.sessionId, secret: link.secret)
        } catch {
            state = .codeProblem(.from(error))
            return
        }
        do {
            try tokens.save(claimed.helperToken, for: .helper)
        } catch {
            state = .codeProblem(.offline)
            return
        }
        begin(claimed.sessionId, limits: claimed.limits)
    }

    /// A link for our domain and `/s/` path that does not parse (no secret, bad session id).
    public func openedInvalidLink() {
        guard state == .idle || state == .scanning else { return }
        state = .codeProblem(.invalid)
    }

    /// The camera (scanner or shutter) is not allowed.
    public func cameraDenied() {
        guard state == .scanning || state == .shooting else { return }
        state = .cameraDenied
    }

    /// Way A: wait up to 10 s until every captured photo has its URL, finish now, then Wrap-up.
    public func finishTapped() async {
        guard state == .shooting, !isFinishing, let sessionId else { return }
        isFinishing = true
        defer { isFinishing = false }
        uploads.stop()
        await uploads.waitForUrls(timeout: Self.finishUrlWait)
        guard state == .shooting else { return }
        do {
            _ = try await api.requestFinish(sessionId, graceSeconds: nil)
        } catch .sessionGone, .unauthorized {
            end()
            return
        } catch {
            // Already finished, or no answer: the idle rule finishes it on the server.
        }
        guard state == .shooting else { return }
        wrapUp()
    }

    public func enterBackground() {
        guard state == .shooting, let sessionId else { return }
        lifecycle.didEnterBackground(sessionId: sessionId)
    }

    public func enterForeground() async {
        guard state == .shooting, let sessionId else { return }
        let result = await lifecycle.willEnterForeground(sessionId: sessionId)
        guard state == .shooting, self.sessionId == sessionId else { return }
        switch result {
        case .keepShooting: break
        case .finished: wrapUp()
        case .gone: end()
        }
    }

    /// Wrap-up or Done → Home. Uploads still running keep the token until they are confirmed.
    public func doneTapped() {
        guard state == .wrappingUp || state == .done, let sessionId else { return }
        leave(sessionId)
    }

    /// Code problem, Session ended, Camera denied → Home. A session still claimed is finished.
    public func resetToHome() async {
        switch state {
        case .codeProblem, .ended, .scanning:
            break
        case .cameraDenied:
            if let sessionId {
                uploads.stop()
                _ = try? await api.requestFinish(sessionId, graceSeconds: nil)
            }
        default:
            return
        }
        guard let sessionId else {
            state = .idle
            return
        }
        leave(sessionId)
    }

    /// On launch: recover uploads, then pick up a stored session that is still live.
    public func restore() async {
        await uploads.recover()
        guard state == .idle, let id = tokens.sessionId(for: .helper) else { return }
        let status: SessionStatus
        do {
            status = try await api.getStatus(id, as: .helper)
        } catch .network {
            return  // Keep the token; the next launch tries again.
        } catch {
            forget(id)
            return
        }
        guard state == .idle else { return }
        switch status.state {
        case .claimed:
            // The limits are not stored; the fallback matches what the server sends today.
            begin(id, limits: fallbackLimits)
            // A grace finish sent before the app was killed may still be pending.
            if case .finished? = try? await api.resume(id).state { wrapUp() }
        case .finished:
            sessionId = id
            wrapUp()
        case .pending, .stopped, .expired, .revoked, .closed:
            forget(id)
        }
    }

    // MARK: Events

    public func handleEvent(_ event: RealtimeEvent) {
        switch event {
        case .message(.snapshot(let snapshot)):
            applySnapshot(snapshot)
        case .message(.sessionEnded), .sessionGone:
            if state == .shooting || state == .cameraDenied { end() }
        case .message(.sessionFinished):
            if state == .shooting || state == .cameraDenied { wrapUp() }
        case .message, .disconnected:
            break
        }
    }

    public func applySnapshot(_ snapshot: WireEvent.Snapshot) {
        guard state == .shooting || state == .cameraDenied else { return }
        switch snapshot.session.state {
        case .pending, .claimed: break
        case .finished: wrapUp()
        case .stopped, .expired, .revoked, .closed: end()
        }
    }

    // MARK: Private

    private func begin(_ id: String, limits: SessionLimits) {
        sessionId = id
        uploads.start(sessionId: id, limits: limits)
        state = .shooting
        connect()
    }

    private func connect() {
        eventsTask?.cancel()
        let stream = realtime()
        eventsTask = Task { [weak self] in
            for await event in stream {
                guard let self, !Task.isCancelled else { return }
                self.handleEvent(event)
            }
        }
    }

    /// Finished (any of the three ways): photos without a URL are dropped, the rest drain.
    private func wrapUp() {
        guard let sessionId else { return }
        stopLive()
        uploads.handleSessionFinished(sessionId)
        state = uploads.counts.inFlight == 0 ? .done : .wrappingUp
        guard state == .wrappingUp else { return }
        let counts = uploads.observeCounts()
        drainTask?.cancel()
        drainTask = Task { [weak self] in
            for await value in counts where value.inFlight == 0 {
                guard let self, self.state == .wrappingUp else { return }
                self.state = .done
                return
            }
        }
    }

    /// Gone: discard everything and show the Session ended modal.
    private func end() {
        guard let sessionId else { return }
        stopLive()
        uploads.handleSessionEnded(sessionId)
        try? tokens.clear(.helper)
        state = .ended
    }

    /// Back to Home. The token is cleared now, or once the last upload of the session is confirmed.
    private func leave(_ id: String) {
        stopLive()
        drainTask?.cancel()
        drainTask = nil
        sessionId = nil
        state = .idle
        let counts = uploads.observeCounts()
        let tokens = self.tokens
        let uploads = self.uploads
        Task {
            for await value in counts where value.inFlight == 0 {
                // A new session may have been claimed meanwhile; its token is not ours to clear.
                if tokens.sessionId(for: .helper) == id { try? tokens.clear(.helper) }
                uploads.clear(id)
                return
            }
        }
    }

    private func forget(_ id: String) {
        uploads.handleSessionEnded(id)
        uploads.clear(id)
        try? tokens.clear(.helper)
    }

    private func stopLive() {
        eventsTask?.cancel()
        eventsTask = nil
        lifecycle.reset()
        uploads.stop()
    }
}
