import Foundation
import Observation
import os

/// The app entry's three ways in (docs/mobile/shell.md): launch, an opened link, a push tap.
/// Links and taps wait for the launch restore, so a cold start sees the restored session first.
@MainActor
@Observable
final class AppShell {
    /// Shown once as an alert, for example when a link arrives while a session is in progress.
    var notice: String?

    static let busyNotice = "You're already in a session. Finish it first, then scan the new session code."

    let router: RootRouter
    private let restorer: SessionRestorer
    private let links: DeepLinkHandler
    private let notifications: NotificationRouter
    @ObservationIgnored private var launchTask: Task<Void, Never>?
    /// iOS may hand the same universal link over twice (as a URL and as a browsing activity).
    @ObservationIgnored private var lastLink: (url: URL, at: Date)?
    private static let duplicateWindow: TimeInterval = 5
    /// Never logs the fragment: it is the pairing secret.
    private static let log = Logger(subsystem: "app.picplease.ios", category: "shell")

    init(helper: any HelperShellRole, requester: any RequesterShellRole, linkHost: String) {
        router = RootRouter(helper: helper, requester: requester)
        restorer = SessionRestorer(helper: helper, requester: requester)
        links = DeepLinkHandler(linkHost: linkHost, helper: helper, requester: requester)
        notifications = NotificationRouter(helper: helper, requester: requester)
    }

    /// Starts the restore once; later calls wait for the same one.
    func onLaunch() async {
        if launchTask == nil {
            let restorer = self.restorer
            launchTask = Task { await restorer.restoreAll() }
        }
        await launchTask?.value
    }

    @discardableResult
    func onOpenLink(_ url: URL, now: Date = Date()) async -> DeepLinkHandler.Outcome {
        Self.log.info(
            "link host=\(url.host() ?? "-", privacy: .public) path=\(url.path(), privacy: .public) fragment=\(url.fragment() != nil, privacy: .public)"
        )
        guard links.canHandle(url) else {
            Self.log.info("link ignored: not ours")
            return .ignored
        }
        if let last = lastLink, last.url == url, now.timeIntervalSince(last.at) < Self.duplicateWindow {
            Self.log.info("link ignored: delivered twice")
            return .ignored
        }
        lastLink = (url, now)
        await onLaunch()
        let outcome = await links.handle(url)
        Self.log.info("link outcome=\(String(describing: outcome), privacy: .public)")
        if outcome == .busy { notice = Self.busyNotice }
        return outcome
    }

    @discardableResult
    func onPushTap(sessionId: String?) async -> NotificationRouter.Outcome {
        await onLaunch()
        return notifications.handleTap(sessionId: sessionId)
    }

    func shouldPresentPush(sessionId: String?) -> Bool {
        notifications.shouldPresent(sessionId: sessionId)
    }
}
