import CoreGraphics
import Foundation
import ImageIO
import Testing
import UniformTypeIdentifiers

@testable import PicPleaseHelper

/// docs/mobile/tests.md, ImageCompressor (4). Real ImageIO encoding and decoding.
@Suite struct ImageCompressorTests {
    let compressor = ImageCompressor()
    let maxBytes = 5 * 1024 * 1024

    @Test func longestEdgeAtMost1920() async throws {
        let output = try await compressor.compress(Self.jpeg(width: 4000, height: 3000), maxBytes: maxBytes)
        let size = try Self.size(of: output)
        #expect(size.width == 1920)
        #expect(size.height == 1440)
    }

    @Test func locationRemoved() async throws {
        let input = Self.jpeg(width: 640, height: 480, gps: true)
        #expect(try Self.properties(of: input)[kCGImagePropertyGPSDictionary] != nil)  // The fixture has it.

        let output = try await compressor.compress(input, maxBytes: maxBytes)
        let properties = try Self.properties(of: output)
        #expect(properties[kCGImagePropertyGPSDictionary] == nil)
        let exif = properties[kCGImagePropertyExifDictionary] as? [CFString: Any] ?? [:]
        #expect(exif[kCGImagePropertyExifDateTimeOriginal] == nil)
        #expect(exif[kCGImagePropertyExifUserComment] == nil)
    }

    @Test func rotatedPhotoUpright() async throws {
        // Stored landscape with orientation 6 (rotate 90° clockwise to view): left half red, right half blue.
        let input = Self.jpeg(width: 400, height: 200, orientation: 6)
        let output = try await compressor.compress(input, maxBytes: maxBytes)

        let size = try Self.size(of: output)
        #expect(size.width == 200 && size.height == 400)
        let orientation = try Self.properties(of: output)[kCGImagePropertyOrientation] as? Int
        #expect(orientation == nil || orientation == 1)
        // After turning clockwise the stored left (red) is on top.
        let top = try Self.pixel(of: output, x: 100, y: 40)
        let bottom = try Self.pixel(of: output, x: 100, y: 360)
        #expect(top.red > 200 && top.blue < 60)
        #expect(bottom.blue > 200 && bottom.red < 60)
    }

    @Test func noUpscaling() async throws {
        let output = try await compressor.compress(Self.jpeg(width: 800, height: 600), maxBytes: maxBytes)
        let size = try Self.size(of: output)
        #expect(size.width == 800 && size.height == 600)
    }

    // MARK: Fixtures

    static func jpeg(width: Int, height: Int, orientation: Int = 1, gps: Bool = false) -> Data {
        let context = CGContext(
            data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        context.setFillColor(red: 1, green: 0, blue: 0, alpha: 1)
        context.fill(CGRect(x: 0, y: 0, width: width / 2, height: height))
        context.setFillColor(red: 0, green: 0, blue: 1, alpha: 1)
        context.fill(CGRect(x: width / 2, y: 0, width: width - width / 2, height: height))
        let image = context.makeImage()!

        let data = NSMutableData()
        let destination = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil)!
        var properties: [CFString: Any] = [
            kCGImagePropertyOrientation: orientation,
            kCGImagePropertyExifDictionary: [
                kCGImagePropertyExifDateTimeOriginal: "2026:11:20 10:00:00",
                kCGImagePropertyExifUserComment: "fixture",
            ],
        ]
        if gps {
            properties[kCGImagePropertyGPSDictionary] = [
                kCGImagePropertyGPSLatitude: 48.8584, kCGImagePropertyGPSLatitudeRef: "N",
                kCGImagePropertyGPSLongitude: 2.2945, kCGImagePropertyGPSLongitudeRef: "E",
            ]
        }
        CGImageDestinationAddImage(destination, image, properties as CFDictionary)
        CGImageDestinationFinalize(destination)
        return data as Data
    }

    static func properties(of data: Data) throws -> [CFString: Any] {
        let source = try #require(CGImageSourceCreateWithData(data as CFData, nil))
        return try #require(CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any])
    }

    static func size(of data: Data) throws -> (width: Int, height: Int) {
        let properties = try properties(of: data)
        return (
            try #require(properties[kCGImagePropertyPixelWidth] as? Int),
            try #require(properties[kCGImagePropertyPixelHeight] as? Int)
        )
    }

    /// RGB at (x, y), y counted from the top.
    static func pixel(of data: Data, x: Int, y: Int) throws -> (red: Int, green: Int, blue: Int) {
        let source = try #require(CGImageSourceCreateWithData(data as CFData, nil))
        let image = try #require(CGImageSourceCreateImageAtIndex(source, 0, nil))
        var buffer = [UInt8](repeating: 0, count: image.width * image.height * 4)
        let context = try #require(
            CGContext(
                data: &buffer, width: image.width, height: image.height, bitsPerComponent: 8,
                bytesPerRow: image.width * 4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        // The bitmap's first row is the top of the image.
        let offset = (y * image.width + x) * 4
        return (Int(buffer[offset]), Int(buffer[offset + 1]), Int(buffer[offset + 2]))
    }
}
