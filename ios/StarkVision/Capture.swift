import AVFoundation
import Combine
import CoreImage
import UIKit
import MWDATCore
import MWDATCamera

enum CameraSource: String, CaseIterable, Identifiable {
    case phone = "iPhone"
    case glasses = "Ray-Ban Meta"
    var id: String { rawValue }
    var symbol: String { self == .phone ? "iphone" : "eyeglasses" }
}

// All session mutations and sample callbacks stay on the same queue.
private final class PhoneVideo: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
    private let queue = DispatchQueue(label: "StarkVision.video")
    private let context = CIContext()
    private var session: AVCaptureSession?
    private var lastTime: TimeInterval = 0
    private let deliver: (UIImage?) -> Void

    init(deliver: @escaping (UIImage?) -> Void) { self.deliver = deliver }

    func start() {
        queue.async {
            let session = AVCaptureSession()
            let output = AVCaptureVideoDataOutput()
            guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
                  let input = try? AVCaptureDeviceInput(device: camera),
                  session.canAddInput(input) else { self.deliver(nil); return }
            session.addInput(input)
            guard session.canAddOutput(output) else { self.deliver(nil); return }
            if session.canSetSessionPreset(.hd1280x720) { session.sessionPreset = .hd1280x720 }
            session.addOutput(output)
            output.alwaysDiscardsLateVideoFrames = true
            output.setSampleBufferDelegate(self, queue: self.queue)
            if let connection = output.connection(with: .video), connection.isVideoRotationAngleSupported(90) {
                connection.videoRotationAngle = 90
            }
            self.session = session
            session.startRunning()
            if !session.isRunning { self.deliver(nil) }
        }
    }

    func stop() {
        queue.async {
            self.session?.stopRunning()
            self.session = nil
        }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer,
                       from connection: AVCaptureConnection) {
        let now = ProcessInfo.processInfo.systemUptime
        guard now - lastTime >= 0.1, let buffer = CMSampleBufferGetImageBuffer(sample) else { return }
        lastTime = now
        let image = CIImage(cvPixelBuffer: buffer)
        if let frame = context.createCGImage(image, from: image.extent) { deliver(UIImage(cgImage: frame)) }
    }
}

@MainActor
final class Capture: ObservableObject {
    @Published private(set) var source: CameraSource = .phone
    @Published private(set) var active = false
    @Published private(set) var preview: UIImage?
    @Published private(set) var message: String?
    @Published private(set) var registered = false
    @Published private(set) var registering = false
    private var phone: PhoneVideo?
    private var registration: Task<Void, Never>?
    private var startup: Task<Void, Never>?
    private var session: DeviceSession?
    private var camera: MWDATCamera.Camera?
    private var selector: AutoDeviceSelector?
    private var listeners: [any AnyListenerToken] = []
    private var generation = UUID()
    private var frameTime: TimeInterval = 0
    private var configured = false
    private let settings = Bundle.main.object(forInfoDictionaryKey: "MWDAT") as? [String: Any]
    var developerGlasses: Bool {
        #if DEBUG
        let appID = settings?["MetaAppID"] as? String ?? ""
        return appID.isEmpty || appID == "0"
        #else
        return false
        #endif
    }

    var glassesEnabled: Bool {
        if developerGlasses { return true }
        guard let appID = settings?["MetaAppID"] as? String, appID != "0",
              let token = settings?["ClientToken"] as? String,
              let team = settings?["TeamID"] as? String else { return false }
        return [appID, token, team].allSatisfy { !$0.isEmpty && !$0.contains("$(") }
    }

    func select(_ newSource: CameraSource) {
        stop()
        source = newSource
        if newSource == .glasses { configureGlasses() }
    }

    private func configureGlasses() {
        guard !configured else { return }
        guard glassesEnabled else {
            message = "Glasses need a configured Meta app and Apple team, or a Debug build with Meta AI Developer Mode."
            return
        }
        do {
            try Wearables.configure()
            configured = true
            let api = Wearables.shared
            updateRegistration(api.registrationState)
            registration = Task { [weak self] in
                for await state in api.registrationStateStream() { self?.updateRegistration(state) }
            }
        } catch { message = "Check your Meta app ID, client token and Apple team." }
    }

    private func updateRegistration(_ state: RegistrationState) {
        registering = state == .registering
        registered = state == .registered
        if registered { message = nil }
        if !registered, source == .glasses, active { stop("The glasses were disconnected.") }
    }

    func register() async {
        configureGlasses()
        guard configured, !registered, !registering else { return }
        registering = true
        do {
            try await Wearables.shared.startRegistration()
            updateRegistration(Wearables.shared.registrationState)
        } catch {
            registering = false
            message = "Open Meta AI, check the paired glasses and try again."
        }
    }

    func handleCallback(_ url: URL) async {
        guard let scheme = settings?["AppLinkURLScheme"] as? String,
              let received = url.scheme, scheme.lowercased() == received.lowercased() + "://" else { return }
        configureGlasses()
        guard configured else { return }
        do {
            _ = try await Wearables.shared.handleUrl(url)
            updateRegistration(Wearables.shared.registrationState)
        } catch { message = "Meta AI could not finish connecting. Check the callback scheme." }
    }

    func start() {
        guard !active else { return }
        message = nil
        active = true
        let id = generation
        startup = Task { [weak self] in
            guard let self else { return }
            if source == .phone {
                let allowed = await AVCaptureDevice.requestAccess(for: .video)
                guard generation == id else { return }
                guard allowed else { stop("Allow Camera in iPhone Settings to preview a frame."); return }
                let video = PhoneVideo { [weak self] image in
                    Task { @MainActor in
                        guard let self, self.generation == id else { return }
                        guard let image else { self.stop("The rear camera is unavailable."); return }
                        self.publish(image)
                    }
                }
                phone = video
                video.start()
            } else {
                await startGlasses(id)
            }
        }
    }

    private func startGlasses(_ id: UUID) async {
        guard configured, registered else { stop("Connect the glasses in Meta AI first."); return }
        do {
            let api = Wearables.shared
            let selector = AutoDeviceSelector(wearables: api)
            self.selector = selector
            let device = try api.createSession(deviceSelector: selector)
            session = device
            listeners.append(device.errorPublisher.listen { [weak self] error in
                Task { @MainActor in
                    guard let self, self.generation == id else { return }
                    self.stop(error.localizedDescription)
                }
            })
            let states = device.stateStream()
            try device.start()
            for await state in states {
                guard generation == id else { return }
                switch state {
                case .started:
                    if camera == nil { try await beginStream(device, id: id) }
                case .stopped, .paused:
                    stop("The glasses session ended. Put on your glasses and try again.")
                    return
                default: break
                }
            }
        } catch {
            if generation == id { stop(error.localizedDescription) }
        }
    }

    private func beginStream(_ device: DeviceSession, id: UUID) async throws {
        let api = Wearables.shared
        var permission = try await api.checkPermissionStatus(.camera)
        guard generation == id else { return }
        if permission != .granted { permission = try await api.requestPermission(.camera) }
        guard generation == id else { return }
        guard permission == .granted else { stop("Allow camera access in Meta AI."); return }
        let config = StreamConfiguration(videoCodec: .raw, audioCodec: nil, resolution: .medium, frameRate: 24)
        guard device.state == .started, let camera = try device.addCamera(config: config) else {
            stop("Could not start the glasses camera."); return
        }
        self.camera = camera
        let stream = camera.stream
        listeners.append(stream.videoFramePublisher.listen { [weak self] frame in
            Task { @MainActor in
                guard let self, self.generation == id,
                      ProcessInfo.processInfo.systemUptime - self.frameTime >= 0.1,
                      let image = frame.makeUIImage() else { return }
                self.publish(image)
            }
        })
        listeners.append(stream.statePublisher.listen { [weak self] state in
            Task { @MainActor in
                guard let self, self.generation == id else { return }
                if state == .paused || state == .stopped { self.stop("Glasses preview stopped.") }
            }
        })
        listeners.append(stream.errorPublisher.listen { [weak self] error in
            Task { @MainActor in
                guard let self, self.generation == id else { return }
                self.stop(error.localizedDescription)
            }
        })
        stream.start()
    }

    private func publish(_ image: UIImage) {
        frameTime = ProcessInfo.processInfo.systemUptime
        preview = image
    }

    func takeFrame() throws -> Data {
        guard active, let preview, ProcessInfo.processInfo.systemUptime - frameTime < 1.5 else {
            throw GatewayError("Wait for a live preview and try again.")
        }
        guard let jpeg = preview.jpegData(compressionQuality: 0.8), jpeg.count <= Gateway.maxImageBytes else {
            throw GatewayError("Could not capture a JPEG under 4 MiB.")
        }
        stop()
        return jpeg
    }

    func stop(_ reason: String? = nil) {
        generation = UUID()
        startup?.cancel()
        startup = nil
        phone?.stop()
        phone = nil
        let oldListeners = listeners
        listeners.removeAll()
        if !oldListeners.isEmpty { Task { for listener in oldListeners { await listener.cancel() } } }
        camera?.stop()
        camera = nil
        session?.stop()
        session = nil
        selector = nil
        active = false
        preview = nil
        frameTime = 0
        message = reason
    }
}
