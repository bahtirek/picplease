import CoreGraphics
import Testing

@testable import PicPleaseHelper

/// docs/mobile/tests.md, Camera zoom (2).
@Suite struct CameraZoomTests {
    @Test func zoomLabel() {
        #expect(HelperWording.zoom(1) == "1x")
        #expect(HelperWording.zoom(0.5) == "0.5x")
        #expect(HelperWording.zoom(1.46) == "1.5x")
        #expect(HelperWording.zoom(2.98) == "3x")
    }

    @Test func pinchStaysInRange() {
        // A triple camera: factor 1 is the ultra-wide, the main lens is at 2, the phone allows up to 123.
        let zoom = CameraZoom(minimum: 1, maximum: 123, main: 2)
        #expect(zoom.maximum == 20)  // 10x the main lens.
        #expect(zoom.shown(zoom.main) == 1)
        #expect(zoom.pinched(from: 2, scale: 2) == 4)
        #expect(zoom.shown(zoom.pinched(from: 2, scale: 0.1)) == 0.5)  // Out to the ultra-wide, no further.
        #expect(zoom.pinched(from: 2, scale: 50) == 20)

        // A single lens: the main lens is the widest.
        let single = CameraZoom(minimum: 1, maximum: 16, main: 1)
        #expect(single.pinched(from: 1, scale: 0.5) == 1)
        #expect(single.maximum == 10)
    }
}
