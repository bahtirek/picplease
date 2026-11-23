import Foundation

/// Where a received photo was saved.
public enum SavedLocation: Codable, Sendable, Equatable {
    /// Photos library asset (`PHAsset.localIdentifier`).
    case cameraRoll(assetId: String)
    /// In-app gallery file name (photo access denied).
    case gallery(fileName: String)
}

/// Local record of received photos, written to disk on every change so a crash between saving and
/// acknowledging never saves the same photo twice (docs/mobile/requester.md, step 1 and 6).
public final class PhotoLedger: @unchecked Sendable {
    public enum Status: String, Codable, Sendable {
        case saved
        case acknowledged
    }

    /// `savedAt` orders the Receiving list; `removed` hides a photo the user removed.
    public struct Entry: Codable, Sendable, Equatable {
        public let photoId: String
        public let sessionId: String
        public var status: Status
        public let location: SavedLocation
        public var savedAt: Date
        public var removed: Bool

        public init(
            photoId: String, sessionId: String, status: Status, location: SavedLocation, savedAt: Date,
            removed: Bool = false
        ) {
            self.photoId = photoId
            self.sessionId = sessionId
            self.status = status
            self.location = location
            self.savedAt = savedAt
            self.removed = removed
        }

        /// Files written before `savedAt` and `removed` existed still load.
        public init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            photoId = try container.decode(String.self, forKey: .photoId)
            sessionId = try container.decode(String.self, forKey: .sessionId)
            status = try container.decode(Status.self, forKey: .status)
            location = try container.decode(SavedLocation.self, forKey: .location)
            savedAt = try container.decodeIfPresent(Date.self, forKey: .savedAt) ?? .distantPast
            removed = try container.decodeIfPresent(Bool.self, forKey: .removed) ?? false
        }
    }

    private let fileURL: URL
    private let lock = NSLock()
    private var entries: [String: Entry]

    /// - Parameter fileURL: JSON file; created on first write.
    public init(fileURL: URL) {
        self.fileURL = fileURL
        if let data = try? Data(contentsOf: fileURL),
            let stored = try? JSONDecoder().decode([String: Entry].self, from: data)
        {
            entries = stored
        } else {
            entries = [:]
        }
    }

    /// Application Support/PicPlease/photo-ledger.json, excluded from backup.
    public static func live() -> PhotoLedger {
        PhotoLedger(fileURL: StoragePaths.appDirectory.appending(path: "photo-ledger.json"))
    }

    public func status(_ photoId: String) -> Status? {
        lock.withLock { entries[photoId]?.status }
    }

    public func entry(_ photoId: String) -> Entry? {
        lock.withLock { entries[photoId] }
    }

    public func markSaved(
        _ photoId: String, sessionId: String, location: SavedLocation, savedAt: Date = Date()
    ) throws {
        try mutate {
            $0[photoId] = Entry(
                photoId: photoId, sessionId: sessionId, status: .saved, location: location, savedAt: savedAt)
        }
    }

    /// The user removed the saved photo: it stays recorded (never saved again) but leaves the list.
    public func markRemoved(_ photoId: String) throws {
        try mutate { $0[photoId]?.removed = true }
        try? FileManager.default.removeItem(at: thumbnailURL(photoId))
    }

    /// Every photo saved for the session, oldest first, so Receiving shows them again after a restart.
    public func received(sessionId: String) -> [Entry] {
        lock.withLock {
            entries.values.filter { $0.sessionId == sessionId }.sorted {
                ($0.savedAt, $0.photoId) < ($1.savedAt, $1.photoId)
            }
        }
    }

    /// A small copy of a received photo, kept next to the ledger: with add-only photo access the app cannot
    /// read the camera roll back after a restart.
    public func thumbnailURL(_ photoId: String) -> URL {
        thumbnailsDirectory.appending(path: "\(photoId).jpg")
    }

    private var thumbnailsDirectory: URL {
        fileURL.deletingLastPathComponent().appending(path: "thumbnails", directoryHint: .isDirectory)
    }

    public func markAcknowledged(_ photoId: String) throws {
        try mutate { $0[photoId]?.status = .acknowledged }
    }

    /// Saved but not yet acknowledged, for one session.
    public func unacknowledged(sessionId: String) -> [Entry] {
        lock.withLock {
            entries.values.filter { $0.sessionId == sessionId && $0.status == .saved }.sorted {
                $0.photoId < $1.photoId
            }
        }
    }

    public func clear() throws {
        try mutate { $0.removeAll() }
        try? FileManager.default.removeItem(at: thumbnailsDirectory)
    }

    private func mutate(_ change: (inout [String: Entry]) -> Void) throws {
        try lock.withLock {
            var next = entries
            change(&next)
            let data = try JSONEncoder().encode(next)
            try FileManager.default.createDirectory(
                at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: fileURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            entries = next
        }
    }
}

enum StoragePaths {
    /// Application Support/PicPlease, excluded from iCloud backup.
    static var appDirectory: URL {
        var url = URL.applicationSupportDirectory.appending(path: "PicPlease", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
        return url
    }
}
