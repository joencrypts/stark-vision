import SwiftUI

struct ConnectionSheet: View {
    @ObservedObject var session: Session
    @Binding var speakReplies: Bool
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @State private var address = ""
    @State private var token = ""
    @State private var allowHTTP = false
    @State private var error: String?
    @State private var attempt: Task<Void, Never>?
    @State private var confirmForget = false

    private var target: GatewayOrigin? { try? GatewayOrigin(address) }
    private var plaintext: Bool { target?.usesHTTP == true }

    var body: some View {
        NavigationStack {
            Form {
                if session.paired {
                    Section("Current gateway") {
                        Text(session.address).textSelection(.enabled)
                        if let health = session.health {
                            LabeledContent("Provider", value: health.provider)
                            LabeledContent("Model", value: health.model)
                        }
                        Button("Refresh status") { session.refresh() }.disabled(session.busy)
                        if let message = session.message { Text(message).foregroundStyle(.orange) }
                    }
                }
                Section {
                    TextField("https://computer.local:8788", text: $address)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .onChange(of: address) { _, _ in allowHTTP = false }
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
                    if let error { Text(error).foregroundStyle(.orange) }
                    if attempt != nil {
                        ProgressView("Checking connection…")
                    } else {
                        Button("Test and save") { connect() }
                            .disabled(session.busy || target == nil || token.isEmpty || (plaintext && !allowHTTP))
                    }
                } header: {
                    Text(session.paired ? "Replace connection" : "Pair with desktop")
                } footer: {
                    Text("Use the token from your desktop gateway. Choose the provider and model there. Saving a new connection clears this phone’s current chat.")
                }
                .disabled(attempt != nil)
                Section {
                    Toggle("Read replies aloud", isOn: $speakReplies)
                } footer: {
                    Text("Hold to talk uses on-device Apple dictation. Review the text and tap Send when ready.")
                }
                if session.paired {
                    Section {
                        Button("Forget this connection", role: .destructive) { confirmForget = true }
                            .disabled(attempt != nil || session.busy)
                    } footer: {
                        Text("Removes the token from Keychain and clears this phone’s history. To delete gateway history too, clear the chat first.")
                    }
                }
            }
            .scrollContentBackground(.hidden).background(Palette.background)
            .navigationTitle("Connection").navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
            .onAppear { address = session.address }
            .onDisappear { attempt?.cancel(); token = "" }
            .onChange(of: phase) { _, value in
                if value == .background { attempt?.cancel(); token = "" }
            }
            .confirmationDialog("Forget the gateway and clear the local chat?", isPresented: $confirmForget) {
                Button("Forget", role: .destructive) {
                    do { try session.forget(); dismiss() }
                    catch { self.error = error.localizedDescription }
                }
            }
        }
        .privacySensitive()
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
            .confirmationDialog("Clear this chat on the phone and gateway?", isPresented: $confirmClear) {
                Button("Clear chat", role: .destructive) { voice.silence(); session.clear() }
            }
            .onDisappear { voice.silence() }
        }
        .privacySensitive()
    }
}
