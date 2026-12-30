import AVFoundation
import Combine
import Speech
import os

@MainActor
final class Voice: ObservableObject {
    @Published private(set) var listening = false
    @Published private(set) var finishing = false
    @Published private(set) var preparing = false
    @Published var error: String?
    @Published private(set) var microphone: String?
    @Published private(set) var audioOutput = AVAudioSession.sharedInstance().currentRoute.outputs.first?.portName
    private var routeObserver: AnyCancellable?
    private var bluetoothPlayback = false
    private let synthesizer = AVSpeechSynthesizer()
    private let engine = AVAudioEngine()
    private var recognition: SFSpeechRecognitionTask?
    private var recognizer: SFSpeechRecognizer?
    private var audioSink: OSAllocatedUnfairLock<SFSpeechAudioBufferRecognitionRequest?>?
    private var hasTap = false
    private var generation = UUID()

    init() {
        routeObserver = NotificationCenter.default.publisher(for: AVAudioSession.routeChangeNotification)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] _ in
                guard let self else { return }
                let route = AVAudioSession.sharedInstance().currentRoute
                self.audioOutput = route.outputs.first?.portName
                if self.bluetoothPlayback && self.bluetoothOutput == nil { self.silence() }
                if self.listening, route.inputs.first?.portName != self.microphone {
                    self.fail("Audio input changed. Check your connection and hold to talk again.")
                }
            }
    }

    private var bluetoothOutput: AVAudioSessionPortDescription? {
        AVAudioSession.sharedInstance().currentRoute.outputs.first {
            [.bluetoothA2DP, .bluetoothHFP, .bluetoothLE].contains($0.portType)
        }
    }

    var busy: Bool { listening || finishing || preparing }

    func begin(update: @escaping (String) -> Void) {
        guard !busy else { return }
        silence()
        preparing = true
        error = nil
        let key = generation
        Task { [weak self] in
            let status: SFSpeechRecognizerAuthorizationStatus = await withCheckedContinuation { continuation in
                SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
            }
            guard let self, generation == key else { return }
            guard status == .authorized else { fail("Allow Speech Recognition in Settings."); return }
            guard let recognizer = SFSpeechRecognizer(locale: .current), recognizer.supportsOnDeviceRecognition,
                  recognizer.isAvailable else {
                fail("On-device dictation is unavailable for this language. Type your question instead.")
                return
            }
            let granted = await AVAudioApplication.requestRecordPermission()
            guard generation == key else { return }
            guard granted else { fail("Allow Microphone in Settings."); return }

            do {
                let audio = AVAudioSession.sharedInstance()
                let selected = bluetoothOutput?.portName
                try audio.setCategory(.playAndRecord, mode: .measurement, options: [.allowBluetoothHFP])
                try audio.setActive(true)
                // Prefer the headset the user chose in Control Center, never an
                // unrelated nearby microphone. iOS determines the final route.
                if let selected, let headset = audio.availableInputs?.first(where: {
                    $0.portType == .bluetoothHFP && $0.portName == selected
                }) {
                    try audio.setPreferredInput(headset)
                }
                microphone = audio.currentRoute.inputs.first?.portName
                let input = engine.inputNode
                let format = input.outputFormat(forBus: 0)
                guard format.sampleRate > 0, format.channelCount > 0 else {
                    fail("No microphone is available."); return
                }
                let request = SFSpeechAudioBufferRecognitionRequest()
                request.requiresOnDeviceRecognition = true
                request.shouldReportPartialResults = true
                // Each tap owns a separate sink. A late buffer cannot reach a new session or
                // race endAudio(), and the audio callback never waits for the main actor.
                let sink = OSAllocatedUnfairLock<SFSpeechAudioBufferRecognitionRequest?>(uncheckedState: request)
                audioSink = sink
                self.recognizer = recognizer
                input.installTap(onBus: 0, bufferSize: 1024, format: format) { @Sendable buffer, _ in
                    _ = sink.withLockIfAvailableUnchecked { $0?.append(buffer) }
                }
                hasTap = true
                engine.prepare()
                try engine.start()
                preparing = false
                listening = true
                recognition = recognizer.recognitionTask(with: request) { [weak self] result, failure in
                    let text = result?.bestTranscription.formattedString
                    let final = result?.isFinal == true
                    Task { @MainActor in
                        guard let self, self.generation == key else { return }
                        if let text { update(text) }
                        if final { self.cancel() }
                        else if failure != nil { self.fail("Dictation stopped. Check the text before sending.") }
                    }
                }
            } catch { fail("Could not start dictation. Check your audio input.") }
        }
    }

    func finish() {
        if preparing { cancel(); return }
        guard listening else { return }
        listening = false
        finishing = true
        let key = generation
        closeInput()
        Task {
            try? await Task.sleep(for: .seconds(2))
            if key == generation { cancel() }
        }
    }

    func cancel() {
        generation = UUID()
        preparing = false
        listening = false
        finishing = false
        closeInput()
        recognition?.cancel()
        recognition = nil
        recognizer = nil
    }

    private func closeInput() {
        microphone = nil
        if hasTap {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
            hasTap = false
        }
        audioSink?.withLockUnchecked { request in
            request?.endAudio()
            request = nil
        }
        audioSink = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func fail(_ message: String) {
        error = message
        cancel()
    }

    func read(_ text: String, requireBluetooth: Bool = false) {
        guard !busy else { return }
        silence()
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
        } catch { self.error = "Unable to start spoken audio."; return }
        guard !requireBluetooth || bluetoothOutput != nil else {
            error = "Choose your glasses as the Bluetooth audio output, or tap Read aloud to use the current speaker."
            return
        }
        bluetoothPlayback = requireBluetooth
        synthesizer.speak(AVSpeechUtterance(string: text))
    }

    func silence() {
        bluetoothPlayback = false
        synthesizer.stopSpeaking(at: .immediate)
    }
}
