import Foundation
import ImageIO
import UniformTypeIdentifiers

public struct CompressError: Error, Equatable {}

/// Turns a captured photo into the JPEG that is uploaded. A fake in tests that do not need real images.
public protocol ImageCompressing: Sendable {
    func compress(_ data: Data, maxBytes: Int) async throws -> Data
}

/// Bakes in the orientation, resizes so the longest edge is at most 4032 (a
/// 12 MP photo stays full size; never upscales), encodes JPEG at
/// quality 0.8 and writes no metadata (no EXIF, GPS or TIFF; docs/mobile/helper.md). Runs off the main thread.
/// Like the web page: over `maxBytes`, it tries quality 0.5, then 0.35, then gives up.
public struct ImageCompressor: ImageCompressing {
    let maxEdge: Int
    let qualities: [Double]

    public init(maxEdge: Int = 4032, quality: Double = 0.8) {
        self.maxEdge = maxEdge
        self.qualities = [quality, 0.5, 0.35].filter { $0 <= quality }
    }

    public func compress(_ data: Data, maxBytes: Int) async throws -> Data {
        try await Task.detached(priority: .userInitiated) { [self] in
            try compressNow(data, maxBytes: maxBytes)
        }.value
    }

    func compressNow(_ data: Data, maxBytes: Int) throws -> Data {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
            let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
            let width = properties[kCGImagePropertyPixelWidth] as? Int,
            let height = properties[kCGImagePropertyPixelHeight] as? Int
        else { throw CompressError() }

        // The thumbnail API applies the EXIF orientation and scales in one pass without decoding a full copy.
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: min(maxEdge, max(width, height)),
            kCGImageSourceShouldCacheImmediately: true,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            throw CompressError()
        }
        for quality in qualities {
            let jpeg = try encode(image, quality: quality)
            if jpeg.count <= maxBytes { return jpeg }
        }
        throw CompressError()
    }

    private func encode(_ image: CGImage, quality: Double) throws -> Data {
        let output = NSMutableData()
        guard
            let destination = CGImageDestinationCreateWithData(
                output as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil)
        else { throw CompressError() }
        // Only the quality: no metadata dictionary is copied, so no location leaves the phone.
        let options: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: quality]
        CGImageDestinationAddImage(destination, image, options as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { throw CompressError() }
        return output as Data
    }
}
