package app.picplease.helper

import org.junit.Assert.assertEquals
import org.junit.Test

/** docs/mobile/tests.md, Camera zoom: the label (CameraX keeps the pinch in range on Android). */
class CameraZoomTest {
    @Test fun zoomLabel() {
        assertEquals("1x", HelperWording.zoom(1f))
        assertEquals("0.5x", HelperWording.zoom(0.5f))
        assertEquals("1.5x", HelperWording.zoom(1.46f))
        assertEquals("3x", HelperWording.zoom(2.98f))
    }
}
