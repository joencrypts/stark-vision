import Foundation

enum CameraSource: String {
    case glasses = "Meta glasses"
    case phone = "iPhone camera"
    var symbol: String { self == .phone ? "iphone" : "eyeglasses" }
}

// No permission response, stale SDK callback or device change may start a camera.
// The user explicitly picks the phone fallback and explicitly resumes after Meta AI.
struct CaptureFlow {
    enum Phase { case idle, connecting, needsPermission, authorizing, approved, starting, live }

    private(set) var source: CameraSource = .glasses
    private(set) var phase: Phase = .idle
    private(set) var id = UUID()
    private var started: TimeInterval = 0
    private var lastFrame: TimeInterval?

    var active: Bool { phase != .idle }

    // Only the camera-free DAT session can survive the permission round trip.
    var keepSessionForPermission: Bool {
        source == .glasses && (phase == .authorizing || phase == .approved)
    }

    mutating func select(_ source: CameraSource) {
        guard !active else { return }
        self.source = source
    }

    mutating func start(now: TimeInterval) {
        guard !active else { return }
        started = now
        phase = source == .glasses ? .connecting : .starting
    }

    mutating func checkedPermission(_ granted: Bool, for id: UUID) {
        guard self.id == id, phase == .connecting else { return }
        phase = granted ? .starting : .needsPermission
    }

    mutating func requestPermission() {
        guard phase == .needsPermission else { return }
        phase = .authorizing
    }

    mutating func approved(for id: UUID) {
        guard self.id == id, phase == .authorizing else { return }
        phase = .approved
    }

    mutating func resume(now: TimeInterval) {
        guard phase == .approved else { return }
        started = now
        phase = .starting
    }

    mutating func acceptFrame(for id: UUID, now: TimeInterval) -> Bool {
        guard self.id == id, phase == .starting || phase == .live else { return false }
        if let lastFrame, now - lastFrame < 0.1 { return false }
        lastFrame = now
        phase = .live
        return true
    }

    func freshFrame(now: TimeInterval) -> Bool {
        guard phase == .live, let lastFrame else { return false }
        return now - lastFrame < 1.5
    }

    func timedOut(now: TimeInterval) -> Bool {
        switch phase {
        // Give DAT time to surface its own link error before the UI watchdog fires.
        case .connecting, .starting: return now - started >= 35
        case .live: return now - (lastFrame ?? started) >= 5
        default: return false
        }
    }

    mutating func stop() {
        phase = .idle
        id = UUID()
        lastFrame = nil
    }

    static func acceptsCallback(_ url: URL, scheme: String?) -> Bool {
        guard let scheme, let received = url.scheme,
              scheme.lowercased() == received.lowercased() + "://",
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }
        return components.queryItems?.contains(where: { $0.name == "metaWearablesAction" }) == true
    }
}
