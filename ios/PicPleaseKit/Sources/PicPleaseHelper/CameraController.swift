@preconcurrency import AVFoundation
import SwiftUI
import UIKit

/// Back camera, photo output only. Session work runs on its own queue, never the main thread.
/// Live shots only: there is no gallery picker. Flash and the front camera are not in the spec.
/// Pinch to zoom and tap to focus. The back camera is the phone's multi-lens one when it has it, so zooming
/// switches lenses as the system camera does; it starts at the main lens (1x).
@MainActor
public final class CameraController: CameraControlling {
    let session = AVCaptureSession()
    private let output = AVCapturePhotoOutput()
    private let queue = DispatchQueue(label: "app.picplease.camera")
    private var configured = false
    private var pending: PhotoDelegate?
    private var device: AVCaptureDevice?
    private var range = CameraZoom(minimum: 1, maximum: 1, main: 1)
    private var factor: CGFloat = 1
    private var pinchStart: CGFloat = 1

    public init() {}

    public func requestPermission() async -> CameraPermission {
        await CameraAccess.request()
    }

    public func start() {
        let session = self.session
        let output = self.output
        let needsSetup = !configured
        configured = true
        var device: AVCaptureDevice?
        if needsSetup {
            device = Self.backCamera()
            self.device = device
            if let device {
                range = Self.zoomRange(of: device)
                factor = range.main
            }
        }
        let main = range.main
        queue.async {
            if needsSetup {
                session.beginConfiguration()
                session.sessionPreset = .photo
                if let device, let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input),
                    session.canAddOutput(output)
                {
                    session.addInput(input)
                    session.addOutput(output)
                    output.maxPhotoQualityPrioritization = .speed
                }
                session.commitConfiguration()
                if let device, (try? device.lockForConfiguration()) != nil {
                    device.videoZoomFactor = main
                    if device.isFocusModeSupported(.continuousAutoFocus) { device.focusMode = .continuousAutoFocus }
                    device.unlockForConfiguration()
                }
            }
            if !session.isRunning { session.startRunning() }
        }
    }

    /// A pinch began: later scales are relative to the zoom now.
    public func pinchBegan() {
        pinchStart = factor
    }

    /// Zooms to `scale` times the zoom when the pinch began; returns the zoom as shown (1 is the main lens).
    @discardableResult
    public func pinched(scale: CGFloat) -> CGFloat {
        factor = range.pinched(from: pinchStart, scale: scale)
        if let device {
            let factor = self.factor
            queue.async {
                guard (try? device.lockForConfiguration()) != nil else { return }
                device.videoZoomFactor = factor
                device.unlockForConfiguration()
            }
        }
        return range.shown(factor)
    }

    /// Focuses and meters at a point of the image (0...1 in the camera's own coordinates), then keeps
    /// adjusting there.
    public func focus(at point: CGPoint) {
        guard let device else { return }
        queue.async {
            guard (try? device.lockForConfiguration()) != nil else { return }
            if device.isFocusPointOfInterestSupported, device.isFocusModeSupported(.continuousAutoFocus) {
                device.focusPointOfInterest = point
                device.focusMode = .continuousAutoFocus
            }
            if device.isExposurePointOfInterestSupported, device.isExposureModeSupported(.continuousAutoExposure) {
                device.exposurePointOfInterest = point
                device.exposureMode = .continuousAutoExposure
            }
            device.unlockForConfiguration()
        }
    }

    /// The multi-lens back camera when the phone has one, else the main lens.
    private static func backCamera() -> AVCaptureDevice? {
        AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInTripleCamera, .builtInDualWideCamera, .builtInDualCamera, .builtInWideAngleCamera],
            mediaType: .video, position: .back
        ).devices.first
    }

    private static func zoomRange(of device: AVCaptureDevice) -> CameraZoom {
        // With an ultra-wide lens the factor 1 is the ultra-wide; the main lens starts at the first switch-over.
        let hasUltraWide = device.constituentDevices.contains { $0.deviceType == .builtInUltraWideCamera }
        let main =
            hasUltraWide
            ? (device.virtualDeviceSwitchOverVideoZoomFactors.first.map { CGFloat(truncating: $0) } ?? 1) : 1
        return CameraZoom(
            minimum: device.minAvailableVideoZoomFactor, maximum: device.maxAvailableVideoZoomFactor, main: main)
    }

    public func stop() {
        let session = self.session
        queue.async {
            if session.isRunning { session.stopRunning() }
        }
    }

    public func capture() async throws -> Data {
        guard pending == nil else { throw CaptureFailed() }
        let settings = AVCapturePhotoSettings()
        settings.photoQualityPrioritization = .speed
        // Portrait-only app: the file carries the orientation tag, which the compressor bakes in.
        if let connection = output.connection(with: .video), connection.isVideoRotationAngleSupported(90) {
            connection.videoRotationAngle = 90
        }
        defer { pending = nil }
        return try await withCheckedThrowingContinuation { continuation in
            let delegate = PhotoDelegate(continuation: continuation)
            pending = delegate
            output.capturePhoto(with: settings, delegate: delegate)
        }
    }
}

public struct CaptureFailed: Error {}

private final class PhotoDelegate: NSObject, AVCapturePhotoCaptureDelegate, @unchecked Sendable {
    private var continuation: CheckedContinuation<Data, Error>?

    init(continuation: CheckedContinuation<Data, Error>) {
        self.continuation = continuation
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        if let data = photo.fileDataRepresentation(), error == nil {
            continuation?.resume(returning: data)
        } else {
            continuation?.resume(throwing: CaptureFailed())
        }
        continuation = nil
    }
}

enum CameraAccess {
    static func request() async -> CameraPermission {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: return .granted
        case .notDetermined:
            return await AVCaptureDevice.requestAccess(for: .video) ? .granted : .denied
        default: return .denied
        }
    }
}

/// Reads QR codes with the back camera and reports each string once.
@MainActor
public final class QRScanner {
    let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "app.picplease.scanner")
    private let reader = MetadataReader()
    private var configured = false

    public init() {}

    public func requestPermission() async -> CameraPermission {
        await CameraAccess.request()
    }

    public func start(onCode: @escaping @MainActor (String) -> Void) {
        reader.onCode = { text in Task { @MainActor in onCode(text) } }
        let session = self.session
        let reader = self.reader
        let needsSetup = !configured
        configured = true
        queue.async {
            if needsSetup {
                session.beginConfiguration()
                let output = AVCaptureMetadataOutput()
                if let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
                    let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input),
                    session.canAddOutput(output)
                {
                    session.addInput(input)
                    session.addOutput(output)
                    output.setMetadataObjectsDelegate(reader, queue: .main)
                    output.metadataObjectTypes = [.qr]
                }
                session.commitConfiguration()
            }
            if !session.isRunning { session.startRunning() }
        }
    }

    public func stop() {
        let session = self.session
        queue.async {
            if session.isRunning { session.stopRunning() }
        }
    }
}

private final class MetadataReader: NSObject, AVCaptureMetadataOutputObjectsDelegate, @unchecked Sendable {
    var onCode: (@Sendable (String) -> Void)?
    private var last: String?

    func metadataOutput(
        _ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection
    ) {
        guard let code = objects.compactMap({ ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }).first,
            code != last
        else { return }
        last = code
        onCode?(code)
    }
}

/// The live camera image for a capture session. With the handlers set, a pinch reports its scale (relative
/// to its start) and a tap reports where it landed, on screen and in the camera's own coordinates.
struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession
    var onPinchBegan: (() -> Void)? = nil
    var onPinch: ((CGFloat) -> Void)? = nil
    var onTap: ((_ onScreen: CGPoint, _ inCamera: CGPoint) -> Void)? = nil

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.previewLayer.session = session
        view.previewLayer.videoGravity = .resizeAspectFill
        view.addGestureRecognizer(
            UIPinchGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.pinch(_:))))
        view.addGestureRecognizer(
            UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tap(_:))))
        return view
    }

    func updateUIView(_ uiView: PreviewView, context: Context) {
        context.coordinator.parent = self
    }

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

    @MainActor
    final class Coordinator: NSObject {
        var parent: CameraPreview

        init(parent: CameraPreview) {
            self.parent = parent
        }

        @objc func pinch(_ gesture: UIPinchGestureRecognizer) {
            switch gesture.state {
            case .began:
                parent.onPinchBegan?()
                parent.onPinch?(gesture.scale)
            case .changed: parent.onPinch?(gesture.scale)
            default: break
            }
        }

        @objc func tap(_ gesture: UITapGestureRecognizer) {
            guard let view = gesture.view as? PreviewView else { return }
            let point = gesture.location(in: view)
            parent.onTap?(point, view.previewLayer.captureDevicePointConverted(fromLayerPoint: point))
        }
    }

    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }
}
