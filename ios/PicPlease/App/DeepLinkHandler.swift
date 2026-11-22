import Foundation
import PicPleaseHelper

/// Pairing links opened from outside the app (the normal camera, a message): `https://picplease.app/s/{id}#{secret}`.
@MainActor
struct DeepLinkHandler {
    enum Outcome: Equatable {
        /// Not our link: nothing happens.
        case ignored
        /// Already helping or asking: nothing changes, the user sees a short message.
        case busy
        /// Our path, but it does not parse: the helper's code problem screen.
        case invalid
        case claimed
    }

    let linkHost: String
    let helper: any HelperShellRole
    let requester: any RequesterShellRole

    /// Our domain and a `/s/` path.
    func canHandle(_ url: URL) -> Bool {
        url.scheme?.lowercased() == "https" && url.host()?.lowercased() == linkHost.lowercased()
            && url.path().hasPrefix("/s/")
    }

    func handle(_ url: URL) async -> Outcome {
        guard canHandle(url) else { return .ignored }
        guard helper.activity != .live, requester.activity != .live else { return .busy }
        requester.dismissLeftover()
        await helper.dismissLeftover()
        guard let link = SessionLinkParser.parse(url, host: linkHost) else {
            helper.openedInvalidLink()
            return .invalid
        }
        await helper.claim(link)
        return .claimed
    }
}
