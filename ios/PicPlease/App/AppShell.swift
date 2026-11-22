import Foundation
import Observation

/// The app entry's three ways in (docs/mobile/shell.md): launch, an opened link, a push tap.
/// Links and taps wait for the launch restore, so a cold start sees the restored session first.
@MainActor
@Observable
final class AppShell {
    /// Shown once as an alert, for example when a link arrives while a session is in progress.
    var notice: String?

    static let busyNotice = "Finish your current session first, then open the link again."

    let router: RootRouter
    private let restorer: SessionRestorer
    private let links: DeepLinkHandler
    private let notifications: NotificationRouter
    @ObservationIgnored private var launchTask: Task<Void, Never>?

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
    func onOpenLink(_ url: URL) async -> DeepLinkHandler.Outcome {
        guard links.canHandle(url) else { return .ignored }
        await onLaunch()
        let outcome = await links.handle(url)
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
