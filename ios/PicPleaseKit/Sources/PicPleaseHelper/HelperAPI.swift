import Foundation
import PicPleaseCore

/// The API calls the helper side uses. `ApiClient` in the app, a fake in tests.
public protocol HelperAPI: Sendable {
    func claimSession(_ sessionId: String, secret: String) async throws(ApiError) -> ClaimedSession
    func getStatus(_ sessionId: String, as role: Role) async throws(ApiError) -> SessionStatus
    func issueUploadUrl(_ sessionId: String) async throws(ApiError) -> UploadTicket
    func confirmUpload(_ photoId: String) async throws(ApiError)
    func requestFinish(_ sessionId: String, graceSeconds: Int?) async throws(ApiError) -> SessionStatus
    func resume(_ sessionId: String) async throws(ApiError) -> SessionStatus
}

extension ApiClient: HelperAPI {}

/// A pairing link read from a QR code or opened as a link.
public struct SessionLink: Equatable, Sendable {
    public let sessionId: String
    public let secret: String

    public init(sessionId: String, secret: String) {
        self.sessionId = sessionId
        self.secret = secret
    }
}

/// `https://picplease.app/s/{sessionId}#{secret}` (docs/mobile/decisions.md). The secret is the fragment.
public enum SessionLinkParser {
    /// Same rules as the web page: a UUID session id and a base64url secret of 1 to 200 characters.
    public static func parse(_ text: String, host: String) -> SessionLink? {
        guard let url = URL(string: text.trimmingCharacters(in: .whitespacesAndNewlines)) else { return nil }
        return parse(url, host: host)
    }

    public static func parse(_ url: URL, host: String) -> SessionLink? {
        guard url.scheme?.lowercased() == "https", url.host()?.lowercased() == host.lowercased() else { return nil }
        let parts = url.path().split(separator: "/", omittingEmptySubsequences: true)
        guard parts.count == 2, parts[0] == "s", UUID(uuidString: String(parts[1])) != nil else { return nil }
        guard let secret = url.fragment(percentEncoded: false), (1...200).contains(secret.count),
            secret.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") })
        else { return nil }
        return SessionLink(sessionId: String(parts[1]).lowercased(), secret: secret)
    }
}

enum HelperStorage {
    /// Application Support/PicPlease/Uploads, excluded from iCloud backup. Holds the job list and the JPEGs.
    static var uploadsDirectory: URL {
        var url = URL.applicationSupportDirectory.appending(path: "PicPlease/Uploads", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
        return url
    }
}
