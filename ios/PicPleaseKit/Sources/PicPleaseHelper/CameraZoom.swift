import CoreGraphics
import Foundation

/// The zoom a pinch can reach, in the camera's own zoom factors. `main` is the factor of the main (1x) lens:
/// on a camera with an ultra-wide lens the factor 1 is the ultra-wide, so the main lens sits above it.
public struct CameraZoom: Equatable, Sendable {
    public let minimum: CGFloat
    public let maximum: CGFloat
    public let main: CGFloat

    /// The most a pinch zooms in, as a multiple of the main lens.
    public static let maxOverMain: CGFloat = 10

    public init(minimum: CGFloat, maximum: CGFloat, main: CGFloat) {
        let low = max(minimum, 1)
        self.minimum = low
        self.main = min(max(main, low), max(maximum, low))
        self.maximum = max(min(maximum, self.main * Self.maxOverMain), low)
    }

    /// The factor for a pinch: `scale` times the factor when the pinch began, kept in range.
    public func pinched(from start: CGFloat, scale: CGFloat) -> CGFloat {
        min(max(start * scale, minimum), maximum)
    }

    /// The zoom as people see it, relative to the main lens (0.5 is the ultra-wide).
    public func shown(_ factor: CGFloat) -> CGFloat {
        factor / main
    }
}

extension HelperWording {
    /// "1x", "1.5x", "0.5x": one decimal, none for whole numbers.
    static func zoom(_ value: CGFloat) -> String {
        let rounded = (value * 10).rounded() / 10
        if rounded == rounded.rounded() { return "\(Int(rounded))x" }
        return String(format: "%.1fx", Double(rounded))
    }
}
