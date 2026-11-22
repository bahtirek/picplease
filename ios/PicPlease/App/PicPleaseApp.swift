import PicPleaseHelper
import PicPleaseRequester
import SwiftUI
import UIKit
import UserNotifications

/// The stores and the shell, once per process, so the app delegate (push taps on a cold start) and the
/// UI share them.
@MainActor
final class AppSession {
    static let shared = AppSession()

    let container: AppContainer
    let requester: RequesterSessionStore
    let helper: HelperSessionStore
    let shell: AppShell

    private init() {
        container = AppContainer.shared
        requester = container.makeRequesterStore()
        helper = container.makeHelperStore()
        shell = AppShell(helper: helper, requester: requester, linkHost: container.config.linkHost)
    }
}

@main
struct PicPleaseApp: App {
    @UIApplicationDelegateAdaptor private var delegate: AppDelegate
    @Environment(\.scenePhase) private var scenePhase
    private let session = AppSession.shared

    var body: some Scene {
        WindowGroup {
            RootView(requester: session.requester, helper: session.helper, shell: session.shell)
                .environment(session.container)
                .task { await session.shell.onLaunch() }
                // Universal links (Associated Domains) arrive as a URL or, on some launches, only as a
                // browsing activity. Both go to the shell, which drops a second delivery of the same link.
                .onOpenURL { url in Task { await session.shell.onOpenLink(url) } }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    guard let url = activity.webpageURL else { return }
                    Task { await session.shell.onOpenLink(url) }
                }
        }
        .onChange(of: scenePhase) { _, phase in
            let container = session.container
            switch phase {
            case .background:
                session.helper.enterBackground()
                session.requester.enterBackground()
                if container.uploads.counts.inFlight > 0 { RetryTask.schedule() }
            case .active:
                session.requester.enterForeground()
                Task { await session.helper.enterForeground() }
            default:
                break
            }
        }
    }
}

/// Forwards the APNs device token to PushRegistrar, push taps to the shell, keeps the background-session
/// handler, and registers the upload retry task before launch finishes.
final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(
        _ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        RetryTask.register { await AppContainer.forBackgroundWork().uploads.recover() }
        // Set before launch finishes, or a tap that cold-starts the app is lost.
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        AppContainer.shared.push.tokenReceived(token)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        AppContainer.shared.push.registrationFailed()
    }

    func application(
        _ application: UIApplication, handleEventsForBackgroundURLSession identifier: String,
        completionHandler: @escaping () -> Void
    ) {
        guard identifier == BackgroundUploader.sessionIdentifier else {
            completionHandler()
            return
        }
        AppContainer.forBackgroundWork().uploader.keepSystemCompletion(completionHandler)
    }

    // MARK: UNUserNotificationCenterDelegate

    // Completion-handler forms, finished on the main thread. The `async` forms ran their completion on a
    // concurrency thread, and UIKit aborted the app on a push tap (it asserts the main thread there).

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let sessionId = NotificationRouter.sessionId(from: response.notification.request.content.userInfo)
        nonisolated(unsafe) let done = completionHandler
        DispatchQueue.main.async {
            MainActor.assumeIsolated {
                done()
                Task { await AppSession.shared.shell.onPushTap(sessionId: sessionId) }
            }
        }
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        let sessionId = NotificationRouter.sessionId(from: notification.request.content.userInfo)
        nonisolated(unsafe) let done = completionHandler
        DispatchQueue.main.async {
            MainActor.assumeIsolated {
                let show = AppSession.shared.shell.shouldPresentPush(sessionId: sessionId)
                done(show ? [.banner, .list, .sound] : [])
            }
        }
    }
}
