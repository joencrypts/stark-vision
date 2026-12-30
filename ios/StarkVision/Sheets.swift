import SwiftUI

struct ConnectionSheet: View {
    @ObservedObject var session: Session
    @Binding var speakReplies: Bool
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @State private var direct = true
    @State private var provider = DirectProvider.openai
    @State private var model = ""
    @State private var base = ""
    @State private var apiKey = ""
    @State private var trusted = false
    @State private var address = ""
    @State private var token = ""
    @State private var allowHTTP = false
    @State private var error: String?
    @State private var attempt: Task<Void, Never>?
    @State private var confirmForget = false

    private var target: GatewayOrigin? { try? GatewayOrigin(address) }
    private var plaintext: Bool { target?.usesHTTP == true }
    private var endpoint: URL? { try? provider.endpoint(provider == .custom ? base : "") }
    private var canKeepKey: Bool {
        guard let current = session.profile, let endpoint else { return false }
        return current.provider == provider && current.base.absoluteString == endpoint.absoluteString
    }

    var body: some View {
        NavigationStack {
            Form {
                Picker("Connection", selection: $direct) {
                    Text("Direct").tag(true)
                    Text("Desktop").tag(false)
                }
                .pickerStyle(.segmented)
                .disabled(attempt != nil)
                .onChange(of: direct) { _, _ in clearSensitiveFields() }
                if direct { providerSection } else { desktopSection }
                if let error { Text(error).font(.footnote).foregroundStyle(.orange) }
                Section {
                    Toggle("Read replies aloud", isOn: $speakReplies)
                    DisclosureGroup("Control the preview by voice") {
                        Text("With iOS Voice Control on and this app open, try “Tap Start glasses preview” and “Tap Capture frame”. Say “Tap Send selected photo” only when you want to share it.")
                            .font(.callout)
                        Link("Set up Voice Control", destination: URL(string: "https://support.apple.com/guide/iphone/use-voice-control-iph2c21a3c88/ios")!)
                    }
                } footer: {
                    Text("Select your glasses in Control Center for audio. In glasses mode automatic playback requires Bluetooth. Hold to talk uses on-device Apple dictation.")
                }
                if session.hasConnection {
                    Section {
                        Button("Forget this connection", role: .destructive) { confirmForget = true }
                            .disabled(attempt != nil || session.busy)
                    } footer: {
                        Text(session.usesGateway
                             ? "Removes the pairing token and local history. Clear the chat first to delete gateway history."
                             : "Removes the API key from this iPhone and clears the local chat. Provider records are separate.")
                    }
                }
            }
            .scrollContentBackground(.hidden).background(Palette.background)
            .navigationTitle("Provider and voice").navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
            .onAppear {
                direct = !session.usesGateway
                address = session.address
                select(session.profile?.provider ?? .openai)
            }
            .onDisappear { attempt?.cancel(); clearSensitiveFields() }
            .onChange(of: phase) { _, value in
                if value == .background { attempt?.cancel(); clearSensitiveFields() }
            }
            .confirmationDialog("Forget the connection and clear this chat?", isPresented: $confirmForget) {
                Button("Forget", role: .destructive) {
                    do { try session.forget(); dismiss() }
                    catch { self.error = error.localizedDescription }
                }
            }
        }
        .privacySensitive()
    }

    private var providerSection: some View {
        Section {
            Picker("Provider", selection: Binding(get: { provider }, set: select)) {
                ForEach(DirectProvider.allCases) { choice in
                    Text(choice.preset.name).tag(choice)
                }
            }
            if provider == .custom {
                TextField("https://example.com/v1", text: $base)
                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    .onChange(of: base) { _, _ in apiKey = ""; trusted = false; error = nil }
                if let endpoint {
                    Text("This service will receive your key, messages and images. Confirm the full address before saving.")
                        .font(.footnote).foregroundStyle(.orange)
                    Toggle("I trust \(endpoint.absoluteString)", isOn: $trusted)
                } else if !base.isEmpty {
                    Text("Use the HTTPS base URL without a completion path, query or credentials.")
                        .font(.footnote).foregroundStyle(.orange)
                }
            } else {
                LabeledContent("Sends to", value: endpoint?.host ?? "")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            LabeledContent("Model") {
                TextField("Vision model ID", text: $model)
                    .multilineTextAlignment(.trailing)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            if provider != .custom && model != provider.preset.model {
                Button("Use default model") { model = provider.preset.model }.font(.footnote)
            }
            SecureField(canKeepKey ? "New API key (optional)" : (provider == .custom ? "API key (optional)" : "API key"),
                        text: $apiKey)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
                .privacySensitive()
            Button("Save provider") {
                do {
                    try session.useProvider(provider, model: model, base: provider == .custom ? base : "",
                                            key: apiKey, trustCustom: trusted, keepKey: canKeepKey)
                    clearSensitiveFields()
                    dismiss()
                } catch { self.error = error.localizedDescription }
            }
            .disabled(session.busy || endpoint == nil ||
                      (provider == .custom ? (!trusted || model.isEmpty) : (!canKeepKey && apiKey.isEmpty)))
        } header: {
            Text("Connect from this iPhone")
        } footer: {
            Text("The key stays in this device’s Keychain and authenticates requests only when you send. Provider charges may apply. Changing connections clears this chat.")
        }
    }

    @ViewBuilder private var desktopSection: some View {
        if session.usesGateway {
            Section("Current gateway") {
                Text(session.address).textSelection(.enabled)
                if let health = session.health {
                    LabeledContent("Provider", value: health.provider)
                    LabeledContent("Model", value: health.model)
                }
                Button("Refresh status") { session.refresh() }.disabled(session.busy || attempt != nil)
                if let message = session.message { Text(message).foregroundStyle(.orange) }
            }
        }
        Section {
            TextField("https://computer.local:8788", text: $address)
                .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                .onChange(of: address) { _, _ in token = ""; allowHTTP = false; error = nil }
            SecureField("Pairing token", text: $token)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
            if !address.isEmpty && target == nil {
                Text("Use HTTPS, or HTTP with a private IP such as 192.168.1.12:8787.")
                    .foregroundStyle(.orange).font(.footnote)
            }
            if plaintext {
                Text("HTTP sends the token, messages and images without encryption. Anyone who can monitor this network could read them. Prefer trusted HTTPS.")
                    .font(.footnote).foregroundStyle(.orange)
                Toggle("I trust this private network", isOn: $allowHTTP)
            }
            if attempt != nil {
                ProgressView("Checking connection…")
            } else {
                Button("Test and save") { connect() }
                    .disabled(session.busy || target == nil || token.isEmpty || (plaintext && !allowHTTP))
            }
        } header: {
            Text(session.usesGateway ? "Replace connection" : "Pair with desktop")
        } footer: {
            Text("Use the token from your desktop gateway. Choose the provider and model there. Saving a new connection replaces any saved key and clears this phone’s current chat.")
        }
        .disabled(attempt != nil)
    }

    private func select(_ next: DirectProvider) {
        clearSensitiveFields()
        provider = next
        if let saved = session.profile, saved.provider == next {
            model = saved.model
            base = next == .custom ? saved.base.absoluteString : ""
        } else {
            model = next.preset.model
            base = ""
        }
    }

    private func clearSensitiveFields() {
        apiKey = ""
        token = ""
        trusted = false
        allowHTTP = false
        error = nil
    }

    private func connect() {
        error = nil
        attempt = Task {
            defer { attempt = nil }
            do {
                try await session.pair(address: address, token: token, allowHTTP: allowHTTP)
                token = ""
                dismiss()
            } catch {
                if !Task.isCancelled { self.error = error.localizedDescription }
            }
        }
    }
}

struct HistorySheet: View {
    @ObservedObject var session: Session
    @ObservedObject var voice: Voice
    @Environment(\.dismiss) private var dismiss
    @State private var confirmClear = false

    var body: some View {
        NavigationStack {
            List {
                ForEach(session.history) { turn in
                    VStack(alignment: .leading, spacing: 10) {
                        if turn.hadImage {
                            Label("Frame sent", systemImage: "photo").font(.caption).foregroundStyle(.secondary)
                        }
                        Text(turn.question).font(.headline)
                        Text(turn.answer).textSelection(.enabled)
                        Button("Read aloud", systemImage: "speaker.wave.2") { voice.read(turn.answer) }
                            .buttonStyle(.borderless)
                    }.padding(.vertical, 8)
                }
                if let message = session.message { Text(message).foregroundStyle(.orange) }
            }
            .scrollContentBackground(.hidden).background(Palette.background)
            .overlay {
                if session.history.isEmpty {
                    ContentUnavailableView("No messages yet", systemImage: "text.bubble",
                                           description: Text("This chat stays in memory until you clear it or close the app."))
                }
            }
            .navigationTitle("Current chat")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    Button("Clear", role: .destructive) { confirmClear = true }
                        .disabled(session.busy || session.history.isEmpty)
                }
                ToolbarItem(placement: .bottomBar) {
                    Button("Stop speech", systemImage: "stop.circle") { voice.silence() }
                }
            }
            .confirmationDialog(session.usesGateway ? "Clear this chat on the phone and gateway?" : "Clear this chat on the phone?", isPresented: $confirmClear) {
                Button("Clear chat", role: .destructive) { voice.silence(); session.clear() }
            }
            .onDisappear { voice.silence() }
        }
        .privacySensitive()
    }
}
