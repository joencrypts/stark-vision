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
                    viewfinder
                    if let notice = camera.message {
                        Text(notice).font(.footnote).foregroundStyle(.secondary)
                    }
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
        .onAppear { session.restore() }
        .onOpenURL { url in Task { await camera.handleCallback(url) } }
        .onChange(of: phase) { _, value in
            if value != .active {
                endCapture()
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
            Text("Add your API key").font(.title3.bold())
            Text("Choose a vision model. Questions and attached images go straight from this iPhone to your provider.")
                .foregroundStyle(.secondary).font(.callout)
            Button("Choose provider") { endCapture(); showConnection = true }
                .buttonStyle(PrimaryAction())
        }
    }

    private var viewfinder: some View {
        VStack(spacing: 12) {
            if let data = session.attachment, let image = UIImage(data: data) {
                Image(uiImage: image).resizable().scaledToFit()
                    .frame(maxWidth: .infinity, maxHeight: 260)
                    .accessibilityLabel("Frame ready to send")
                HStack {
                    Label("One frame attached", systemImage: "photo").font(.callout)
                    Spacer()
                    Button("Remove") { session.attachment = nil }
                }
            } else {
                HStack {
                    Menu {
                        ForEach(CameraSource.allCases) { source in
                            Button(source.rawValue, systemImage: source.symbol) { camera.select(source) }
                        }
                    } label: {
                        Label(camera.source.rawValue, systemImage: camera.source.symbol)
                        Image(systemName: "chevron.down").font(.caption2)
                    }
                    .disabled(camera.active)
                    Spacer()
                    Text(camera.active ? "Local preview" : "Camera off")
                        .foregroundStyle(camera.active ? Palette.mint : Color.secondary)
                }.font(.subheadline)
                if camera.active {
                    if let image = camera.preview {
                        Image(uiImage: image).resizable().scaledToFit()
                            .frame(maxWidth: .infinity, maxHeight: 270)
                            .accessibilityLabel("Live camera preview")
                    } else {
                        ProgressView("Starting camera…").frame(minHeight: 120)
                    }
                    HStack(spacing: 16) {
                        Button("Stop") { camera.stop() }
                        Button("Use frame", systemImage: "camera.aperture") {
                            do { session.attachment = try camera.takeFrame() }
                            catch { session.message = error.localizedDescription }
                        }
                        .buttonStyle(PrimaryAction()).disabled(camera.preview == nil)
                    }
                } else if camera.source == .glasses && !camera.registered {
                    if camera.developerGlasses {
                        Text("Use a verified Meta developer account and enable Developer Mode for your glasses in Meta AI.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                    Button(camera.registering ? "Waiting for Meta AI…" : "Connect in Meta AI") {
                        Task { await camera.register() }
                    }
                    .disabled(camera.registering || !camera.glassesEnabled)
                } else {
                    Button {
                        composing = false
                        camera.start()
                    } label: {
                        VStack(spacing: 12) {
                            Image(systemName: "viewfinder").font(.system(size: 48, weight: .light))
                            Text("Start preview").font(.headline)
                        }
                        .frame(maxWidth: .infinity, minHeight: 128)
                        .contentShape(Rectangle())
                    }
                    Text("Only an attached frame leaves your phone when you send.")
                        .font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                }
            }
        }
        .padding(16)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 24))
        .disabled(session.busy)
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
                    Button {
                        composing = false
                        camera.stop()
                        voice.silence()
                        session.send { answer in
                            if speakReplies && phase == .active { voice.read(answer) }
                        }
                    } label: {
                        Image(systemName: "arrow.up").font(.title2.bold()).frame(width: 48, height: 48)
                            .foregroundStyle(Palette.background).background(Palette.mint, in: Circle())
                    }
                    .accessibilityLabel(session.attachment == nil ? "Send text" : "Send message and one frame")
                    .disabled(!session.canSend || voice.busy)
                    .opacity(session.canSend && !voice.busy ? 1 : 0.4)
                }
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
        if voice.listening { return "Release to finish" }
        if voice.finishing { return "Finishing dictation…" }
        return "Hold to talk"
    }

    private func beginDictation() {
        guard phase == .active, !session.busy else { return }
        composing = false
        let prefix = session.draft.isEmpty ? "" : session.draft + " "
        voice.begin { text in session.draft = prefix + text }
    }

    private func endCapture() {
        composing = false
        camera.stop()
        voice.cancel()
        voice.silence()
    }
}
