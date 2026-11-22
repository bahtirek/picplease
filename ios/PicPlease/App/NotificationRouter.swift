/// Push taps. The only push is "photo ready" with the session id beside `aps` (backend notifications).
@MainActor
struct NotificationRouter {
    enum Outcome: Equatable {
        /// The tap is for the live requester session: its flow is on screen, and the reconnect on
        /// foreground brings the photos.
        case receiving
        /// Stale session and nothing else going on: Home.
        case home
        /// Stale session while something else is on screen: leave it as it is.
        case ignored
    }

    let helper: any HelperShellRole
    let requester: any RequesterShellRole

    nonisolated static func sessionId(from userInfo: [AnyHashable: Any]) -> String? {
        userInfo["sessionId"] as? String
    }

    func handleTap(sessionId: String?) -> Outcome {
        if let sessionId, helper.activity != .live, requester.activity == .live,
            requester.sessionId?.lowercased() == sessionId.lowercased()
        {
            return .receiving
        }
        return RootRouter(helper: helper, requester: requester).currentRole == .home ? .home : .ignored
    }

    /// A push that arrives while the app is open is shown only if it is not for the session on screen.
    func shouldPresent(sessionId: String?) -> Bool {
        handleTap(sessionId: sessionId) != .receiving
    }
}
