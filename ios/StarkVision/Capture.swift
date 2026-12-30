import AVFoundation
import Combine
import CoreImage
import UIKit
import MWDATCore
import MWDATCamera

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
    @Published private(set) var flow = CaptureFlow()
    @Published private(set) var glassesName: String?
    var source: CameraSource { flow.source }
    var active: Bool { flow.active }
    private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }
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
    private var discovery: Task<Void, Never>?
    private var watchdog: Task<Void, Never>?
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

    deinit {
        registration?.cancel()
        discovery?.cancel()
        watchdog?.cancel()
    }

    func select(_ newSource: CameraSource) {
        stop()
        flow.select(newSource)
        if newSource == .glasses { configureGlasses() }
    }

    func configureGlasses() {
        guard !configured else { return }
        guard glassesEnabled else {
            message = "Use a signed Meta integration or a Debug build with Meta AI Developer Mode."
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
            // Keep discovery alive between previews so createSession can select a
            // device immediately. Discovery alone never opens either camera.
            let selector = AutoDeviceSelector(wearables: api)
            self.selector = selector
            updateDevice(selector.activeDevice)
            discovery = Task { [weak self] in
                for await id in selector.activeDeviceStream() { self?.updateDevice(id) }
            }
        } catch { message = error.localizedDescription }
    }

    private func updateDevice(_ id: DeviceIdentifier?) {
        if let session, id != session.deviceId {
            stop("Glasses disconnected or changed. Check Meta AI, then start a new preview.")
        }
        guard let id else { glassesName = nil; return }
        let name = Wearables.shared.deviceForIdentifier(id)?.name ?? ""
        glassesName = name.isEmpty ? "Meta glasses" : name
    }

    private func updateRegistration(_ state: RegistrationState) {
        registering = state == .registering
        let wasRegistered = registered
        registered = state == .registered
        guard source == .glasses else { return }
        if registered && !wasRegistered { message = nil }
        if !registered, active { stop("The glasses were disconnected.") }
    }

    func register() async {
        configureGlasses()
        guard configured, !registered, !registering, source == .glasses else { return }
        registering = true
        message = nil
        do {
            try await Wearables.shared.startRegistration()
            updateRegistration(Wearables.shared.registrationState)
        } catch {
            updateRegistration(Wearables.shared.registrationState)
            if !registered { message = error.localizedDescription }
        }
    }

    func checkConnection() {
        configureGlasses()
        guard configured else { return }
        updateRegistration(Wearables.shared.registrationState)
        updateDevice(selector?.activeDevice)
        if !registered {
            message = registering
                ? "Finish connecting in Meta AI. If you cancelled, reopen Meta AI and check the glasses."
                : "Open Meta AI, check the paired glasses, then try connecting again."
        } else if glassesName == nil {
            message = "Put on your glasses and check Bluetooth and the connection in Meta AI."
        } else {
            message = nil
        }
    }

    func handleCallback(_ url: URL) async {
        guard CaptureFlow.acceptsCallback(url, scheme: settings?["AppLinkURLScheme"] as? String) else { return }
        configureGlasses()
        guard configured else { return }
        do {
            _ = try await Wearables.shared.handleUrl(url)
            updateRegistration(Wearables.shared.registrationState)
        } catch {
            updateRegistration(Wearables.shared.registrationState)
            message = error.localizedDescription
        }
    }

    func start() {
        guard !active else { return }
        message = nil
        flow.start(now: now)
        let id = flow.id
        watchdog = Task { [weak self] in
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(1)) } catch { return }
                guard let self, flow.id == id else { return }
                if flow.timedOut(now: now) {
                    stop(source == .glasses
                         ? "No live frame. Check the glasses connection in Meta AI, then try again."
                         : "No live frame from this iPhone. Try again.")
                    return
                }
            }
        }
        startup = Task { [weak self] in
            guard let self, flow.id == id else { return }
            if source == .phone {
                let allowed = await AVCaptureDevice.requestAccess(for: .video)
                guard flow.id == id else { return }
                guard allowed else { stop("Allow Camera in iPhone Settings to preview a frame."); return }
                let video = PhoneVideo { [weak self] image in
                    Task { @MainActor in
                        guard let self, self.flow.id == id else { return }
                        guard let image else { self.stop("The rear camera is unavailable."); return }
                        self.publish(image, id: id)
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
        guard configured, registered, let selector else { stop("Connect the glasses in Meta AI first."); return }
        guard selector.activeDevice != nil else {
            stop("Put on your glasses. Check Bluetooth and confirm they are connected in Meta AI.")
            return
        }
        do {
            let device = try Wearables.shared.createSession(deviceSelector: selector)
            session = device
            listeners.append(device.errorPublisher.listen { [weak self] error in
                Task { @MainActor in
                    guard let self, self.flow.id == id else { return }
                    self.stop(error.localizedDescription)
                }
            })
            let states = device.stateStream()
            try device.start()
            for await state in states {
                guard flow.id == id else { return }
                switch state {
                case .started:
                    guard flow.phase == .connecting else { continue }
                    let permission = try await Wearables.shared.checkPermissionStatus(.camera)
                    guard flow.id == id else { return }
                    flow.checkedPermission(permission == .granted, for: id)
                    if flow.phase == .starting { try beginStream(device, id: id) }
                case .stopped, .paused:
                    stop("The glasses session ended. Put on your glasses and try again.")
                    return
                default: break
                }
            }
            if flow.id == id { stop("The glasses session ended. Start a new preview.") }
        } catch {
            if flow.id == id { stop(error.localizedDescription) }
        }
    }

    // The device session must survive Meta AI's temporary permission handoff.
    // No camera capability exists until the user returns and taps Start again.
    func requestPermission() async {
        guard flow.phase == .needsPermission, session?.state == .started else { return }
        let id = flow.id
        flow.requestPermission()
        do {
            let permission = try await Wearables.shared.requestPermission(.camera)
            guard flow.id == id else { return }
            guard permission == .granted else { stop("Allow camera access in Meta AI, then try again."); return }
            flow.approved(for: id)
        } catch {
            if flow.id == id { stop(error.localizedDescription) }
        }
    }

    func resumePreview() {
        guard flow.phase == .approved, let session else { return }
        flow.resume(now: now)
        do { try beginStream(session, id: flow.id) }
        catch { stop(error.localizedDescription) }
    }

    private func beginStream(_ device: DeviceSession, id: UUID) throws {
        // The Personal Team build uses the lower-bandwidth Bluetooth Classic link.
        #if DEBUG
        let config = StreamConfiguration(videoCodec: .raw, audioCodec: nil, resolution: .low, frameRate: 7)
        #else
        let config = StreamConfiguration(videoCodec: .raw, audioCodec: nil, resolution: .high, frameRate: 15)
        #endif
        guard device.state == .started, let camera = try device.addCamera(config: config) else {
            stop("Could not start the glasses camera."); return
        }
        self.camera = camera
        let stream = camera.stream
        listeners.append(stream.videoFramePublisher.listen { [weak self] frame in
            Task { @MainActor in
                guard let self, self.flow.id == id,
                      let image = frame.makeUIImage() else { return }
                self.publish(image, id: id)
            }
        })
        listeners.append(stream.statePublisher.listen { [weak self] state in
            Task { @MainActor in
                guard let self, self.flow.id == id else { return }
                // The initial stopped event can arrive after start() has advanced the stream.
                if state == .paused || (state == .stopped && self.camera?.stream.state == .stopped) {
                    self.stop("Glasses preview stopped.")
                }
            }
        })
        listeners.append(stream.errorPublisher.listen { [weak self] error in
            Task { @MainActor in
                guard let self, self.flow.id == id else { return }
                self.stop(error.localizedDescription)
            }
        })
        stream.start()
    }

    private func publish(_ image: UIImage, id: UUID) {
        guard flow.acceptFrame(for: id, now: now) else { return }
        preview = image
    }

    func takeFrame() throws -> Data {
        guard let preview, flow.freshFrame(now: now) else {
            throw GatewayError("Wait for a live preview and try again.")
        }
        guard let jpeg = preview.jpegData(compressionQuality: 0.8), jpeg.count <= Gateway.maxImageBytes else {
            throw GatewayError("Could not capture a JPEG under 4 MiB.")
        }
        stop()
        return jpeg
    }

    func stop(_ reason: String? = nil) {
        flow.stop()
        watchdog?.cancel()
        watchdog = nil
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
        preview = nil
        message = reason
    }
}
