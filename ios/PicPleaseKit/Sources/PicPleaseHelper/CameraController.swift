@preconcurrency import AVFoundation
import SwiftUI
import UIKit

/// Back camera, photo output only. Session work runs on its own queue, never the main thread.
/// Live shots only: there is no gallery picker. Flash and the front camera are not in the spec.
@MainActor
public final class CameraController: CameraControlling {
    let session = AVCaptureSession()
    private let output = AVCapturePhotoOutput()
    private let queue = DispatchQueue(label: "app.picplease.camera")
    private var configured = false
    private var pending: PhotoDelegate?

    public init() {}

    public func requestPermission() async -> CameraPermission {
        await CameraAccess.request()
    }

    public func start() {
        let session = self.session
        let output = self.output
        let needsSetup = !configured
        configured = true
        queue.async {
            if needsSetup {
                session.beginConfiguration()
                session.sessionPreset = .photo
                if let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
                    let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input),
                    session.canAddOutput(output)
                {
                    session.addInput(input)
                    session.addOutput(output)
                    output.maxPhotoQualityPrioritization = .speed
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

/// The live camera image for a capture session.
struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.previewLayer.session = session
        view.previewLayer.videoGravity = .resizeAspectFill
        return view
    }

    func updateUIView(_ uiView: PreviewView, context: Context) {}

    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }
}
