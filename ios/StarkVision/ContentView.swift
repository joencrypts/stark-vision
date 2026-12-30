import SwiftUI

struct ContentView: View {
    @Environment(\.scenePhase) private var phase
    @StateObject private var session = Session()
    @StateObject private var camera = Capture()
    @StateObject private var voice = Voice()
    @AppStorage("speakReplies") private var speakReplies = false
    @State private var showConnection = false
    @State private var history = false
    @GestureState private var holding = false
    @FocusState private var composing: Bool

    var body: some View {
        VStack(spacing: 0) {
            header
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    viewfinder
                    if let notice = camera.message {
                        Text(notice).font(.footnote).foregroundStyle(.secondary)
                    }
                    if !session.hasConnection {
                        connectionPrompt
                    } else if !session.ready && !session.busy {
                        Button(session.health == nil ? "Retry connection" : "Finish setup on your computer, then refresh") {
                            session.refresh()
                        }
                    }
                    Picker("Mode", selection: $session.mode) {
                        ForEach(VisionMode.allCases) { mode in
                            Text(mode.rawValue.capitalized).tag(mode)
                        }
                    }
                    .pickerStyle(.segmented)
                    .disabled(session.busy)
                    if let error = session.message ?? voice.error {
                        HStack(alignment: .top) {
                            Text(error).font(.callout).textSelection(.enabled)
                            Spacer()
                            Button("Dismiss", systemImage: "xmark") {
                                session.message = nil
                                voice.error = nil
                            }.labelStyle(.iconOnly)
                        }
                        .foregroundStyle(.orange)
                    }
                    if let turn = session.history.last {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack {
                                Text(turn.model).font(.caption.weight(.medium)).foregroundStyle(Palette.mint)
                                Spacer()
                                Button("Read aloud", systemImage: "speaker.wave.2") { voice.read(turn.answer) }
                                    .labelStyle(.iconOnly)
                                Button("Stop speech", systemImage: "stop.circle") { voice.silence() }
                                    .labelStyle(.iconOnly)
                            }
                            Text(turn.answer).textSelection(.enabled).lineSpacing(3)
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 24)
            }
            .scrollDismissesKeyboard(.interactively)
            composer
        }
        .background(Palette.background.ignoresSafeArea())
        .overlay {
            if phase != .active { Palette.background.ignoresSafeArea() }
        }
        .onAppear {
            session.restore()
            camera.configureGlasses()
        }
        .onOpenURL { url in Task { await camera.handleCallback(url) } }
        .onChange(of: phase) { _, value in
            if value != .active {
                endCapture(keepPermission: camera.flow.keepSessionForPermission)
                session.attachment = nil
            }
            if value == .background { session.cancel() }
        }
        .sheet(isPresented: $showConnection) { ConnectionSheet(session: session, speakReplies: $speakReplies) }
        .sheet(isPresented: $history) { HistorySheet(session: session, voice: voice) }
    }

    private var header: some View {
        HStack(spacing: 12) {
            Image(systemName: "viewfinder.circle.fill")
                .font(.system(size: 32, weight: .medium))
                .foregroundStyle(Palette.mint)
            VStack(alignment: .leading, spacing: 2) {
                Text("Stark Vision").font(.title2.bold())
                if let profile = session.profile {
                    Text("\(profile.provider.preset.name) · \(profile.model)")
                        .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                } else if let status = session.health {
                    Text(status.configured ? "\(status.provider) · \(status.model)" : "Provider setup needed")
                        .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                } else {
                    Text(session.hasConnection ? "Gateway offline" : "Choose a provider")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            Spacer()
            Button("History", systemImage: "clock.arrow.circlepath") {
                endCapture()
                history = true
            }
            Button("Provider and voice", systemImage: "slider.horizontal.3") {
                endCapture()
                showConnection = true
            }
        }
        .buttonStyle(.borderless)
        .labelStyle(.iconOnly)
        .disabled(session.busy)
        .padding(20)
    }

    private var connectionPrompt: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Connect OpenAI or another provider").font(.headline)
            Text("Add your API key to ask about a frame. You can try the preview without a key.")
                .foregroundStyle(.secondary).font(.callout)
            Button("Choose provider") { endCapture(); showConnection = true }
                .buttonStyle(.bordered)
        }
    }

    private var viewfinder: some View {
        VStack(spacing: 12) {
            if let data = session.attachment, let image = UIImage(data: data) {
                Image(uiImage: image).resizable().scaledToFit()
                    .frame(maxWidth: .infinity, maxHeight: 260)
                    .accessibilityLabel("Frame ready to send")
                HStack {
                    Label(camera.source == .glasses ? "Glasses frame" : "iPhone frame", systemImage: camera.source.symbol)
                    Spacer()
                    Button("Remove") { session.attachment = nil }
                }
            } else {
                HStack {
                    Label(camera.source.rawValue, systemImage: camera.source.symbol)
                        .font(.headline)
                    Spacer()
                    Text(cameraStatus)
                        .font(.subheadline)
                        .foregroundStyle(camera.preview == nil ? Color.secondary : Palette.mint)
                }
                if camera.active {
                    activePreview
                    Button("Stop", role: .cancel) { camera.stop() }.frame(minHeight: 44)
                } else if camera.source == .glasses {
                    glassesControls
                    Button("Use iPhone camera instead", systemImage: "iphone") {
                        camera.select(.phone)
                    }
                    .font(.subheadline).foregroundStyle(.secondary).frame(minHeight: 44)
                } else {
                    Text("The rear camera is off. Start a preview to use it instead of your glasses.")
                        .font(.callout).foregroundStyle(.secondary)
                    Button("Start iPhone preview") { composing = false; camera.start() }
                        .buttonStyle(PrimaryAction())
                    Button("Back to Meta glasses", systemImage: "eyeglasses") { camera.select(.glasses) }
                        .frame(minHeight: 44)
                }
            }
        }
        .padding(16)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 24))
        .disabled(session.busy)
    }

    private var cameraStatus: String {
        if camera.preview != nil { return "Live preview" }
        if camera.source == .phone { return "Camera off" }
        if camera.registering { return "Connecting" }
        if !camera.registered { return "Setup" }
        if camera.glassesName == nil { return "Searching" }
        return "Available"
    }

    @ViewBuilder private var glassesControls: some View {
        if camera.registered {
            if let name = camera.glassesName {
                Text(name).font(.title3.weight(.medium)).frame(maxWidth: .infinity, alignment: .leading)
                Text("Look at what you want to ask about. Only a frame you send will reach your model.")
                    .font(.callout).foregroundStyle(.secondary)
                Button(camera.message == nil ? "Start glasses preview" : "Retry glasses preview") {
                    composing = false
                    camera.start()
                }
                .buttonStyle(PrimaryAction())
            } else {
                Text("Meta AI approved this app. Put on your glasses and check the Bluetooth connection in Meta AI.")
                    .font(.callout).foregroundStyle(.secondary)
                Button("Check connection") { camera.checkConnection() }.buttonStyle(PrimaryAction())
            }
        } else {
            Text("Wear your paired glasses and turn on Bluetooth. Approve Stark Vision in Meta AI.")
                .font(.callout).foregroundStyle(.secondary)
            if camera.developerGlasses {
                Text("Verify your developer account and enable Developer Mode in Meta AI.").font(.footnote).foregroundStyle(.secondary)
                DisclosureGroup("Where is Developer Mode?") {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Open Meta AI settings, then App Info. Tap the app version number five times and choose Enable.")
                        Text("Use the verified Meta account linked to your glasses. This setting is separate from iPhone Developer Mode.")
                        Link("Meta verification guide", destination: URL(string: "https://wearables.developer.meta.com/docs/develop/verification")!)
                    }
                    .font(.callout).padding(.vertical, 8)
                }
                .font(.subheadline)
            }
            if camera.registering {
                ProgressView("Waiting for Meta AI…")
                Button("Check connection") { camera.checkConnection() }.frame(minHeight: 44)
            } else {
                Button("Connect in Meta AI") {
                    composing = false
                    Task { await camera.register() }
                }
                .buttonStyle(PrimaryAction())
                .disabled(!camera.glassesEnabled)
            }
        }
    }

    @ViewBuilder private var activePreview: some View {
        switch camera.flow.phase {
        case .needsPermission:
            Text("Meta AI needs your permission to use the glasses camera.").font(.callout)
            Button("Allow in Meta AI") { Task { await camera.requestPermission() } }
                .buttonStyle(PrimaryAction())
        case .authorizing:
            ProgressView("Waiting for camera permission…").frame(minHeight: 80)
        case .approved:
            Text("Camera access approved. Start when you’re ready.").font(.callout)
            Button("Start glasses preview") { camera.resumePreview() }.buttonStyle(PrimaryAction())
        case .live:
            if let image = camera.preview {
                Image(uiImage: image).resizable().scaledToFit()
                    .frame(maxWidth: .infinity, maxHeight: 270)
                    .accessibilityLabel("Live camera preview")
            }
            if camera.source == .glasses && session.ready {
                Button("Capture and send", systemImage: "arrow.up.circle") {
                    capture(sendNow: true)
                }
                .buttonStyle(PrimaryAction()).disabled(voice.busy)
                .accessibilityInputLabels(["Capture and send", "Send glasses frame"])
                .accessibilityHint("Sends one frame and your question to the selected model immediately.")
                Text("Sends your question and one frame to " + (session.profile?.provider.preset.name ?? "your gateway") + ".")
                    .font(.footnote).foregroundStyle(.secondary)
                Button("Capture frame", systemImage: "camera.aperture") { capture(sendNow: false) }
                    .buttonStyle(.bordered)
            } else {
                Button("Capture frame", systemImage: "camera.aperture") { capture(sendNow: false) }
                    .buttonStyle(PrimaryAction())
            }
        case .connecting:
            ProgressView("Connecting to glasses…").frame(minHeight: 120)
        case .starting:
            ProgressView("Starting camera…").frame(minHeight: 120)
        case .idle:
            EmptyView()
        }
    }

    private func capture(sendNow: Bool) {
        guard phase == .active, !session.busy else { return }
        if sendNow && (!session.ready || voice.busy) { return }
        do {
            session.attachment = try camera.takeFrame()
            if sendNow { send() }
        } catch { session.message = error.localizedDescription }
    }

    private func send() {
        guard phase == .active, session.canSend, !voice.busy, !camera.active else { return }
        composing = false
        voice.silence()
        session.send { answer in
            if speakReplies && phase == .active {
                voice.read(answer, requireBluetooth: camera.source == .glasses)
            }
        }
    }

    private var composer: some View {
        VStack(spacing: 12) {
            HStack(alignment: .bottom, spacing: 12) {
                TextField(session.mode == .ask ? "Ask a question" : session.mode.prompt,
                          text: $session.draft, axis: .vertical)
                    .lineLimit(1...4).focused($composing).disabled(voice.busy || session.busy)
                    .padding(14).background(Palette.surface, in: RoundedRectangle(cornerRadius: 18))
                if session.busy {
                    Button("Cancel", systemImage: "stop.fill") { session.cancel() }
                        .labelStyle(.iconOnly).frame(width: 48, height: 48)
                } else {
                    Button(action: send) {
                        Image(systemName: "arrow.up").font(.title2.bold()).frame(width: 48, height: 48)
                            .foregroundStyle(Palette.background).background(Palette.mint, in: Circle())
                    }
                    .accessibilityLabel(session.attachment == nil ? "Send text" : "Send message and one frame")
                    .accessibilityInputLabels(session.attachment == nil ? ["Send text"] : ["Send message and one frame", "Send selected photo"])
                    .disabled(!session.canSend || voice.busy || camera.active)
                    .opacity(session.canSend && !voice.busy && !camera.active ? 1 : 0.4)
                }
            }
            if speakReplies, let output = voice.audioOutput, !voice.busy {
                Label(output, systemImage: "speaker.wave.2")
                    .font(.caption).foregroundStyle(.secondary)
                    .accessibilityLabel("Audio output " + output)
            }
            if session.busy {
                ProgressView().frame(height: 44)
            } else {
                Label(micLabel, systemImage: voice.listening ? "waveform" : "mic.fill")
                    .font(.body.weight(.medium)).foregroundStyle(Palette.mint)
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .contentShape(Rectangle())
                    .gesture(DragGesture(minimumDistance: 0).updating($holding) { _, state, _ in state = true })
                    .onChange(of: holding) { _, held in
                        if held { beginDictation() } else { voice.finish() }
                    }
                    .accessibilityAddTraits(.isButton)
                    .accessibilityAction { if voice.busy { voice.finish() } else { beginDictation() } }
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 10)
        .background(Palette.background)
    }

    private var micLabel: String {
        if voice.preparing { return "Starting microphone…" }
        if voice.listening {
            if let mic = voice.microphone { return "Release to finish · " + mic }
            return "Release to finish"
        }
        if voice.finishing { return "Finishing dictation…" }
        return "Hold to talk"
    }

    private func beginDictation() {
        guard phase == .active, !session.busy else { return }
        composing = false
        let prefix = session.draft.isEmpty ? "" : session.draft + " "
        voice.begin { text in session.draft = prefix + text }
    }

    private func endCapture(keepPermission: Bool = false) {
        composing = false
        if !keepPermission { camera.stop() }
        voice.cancel()
        voice.silence()
    }
}
