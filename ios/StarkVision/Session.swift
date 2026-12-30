import Foundation
import Combine

struct Turn: Identifiable {
    let id = UUID()
    let question: String
    let hadImage: Bool
    let answer: String
    let model: String
}

@MainActor
final class Session: ObservableObject {
    @Published private(set) var health: GatewayHealth?
    @Published private(set) var address = ""
    @Published private(set) var busy = false
    @Published private(set) var history: [Turn] = []
    @Published var draft = ""
    @Published var mode: VisionMode = .ask
    @Published var attachment: Data?
    @Published var message: String?
    private var conversationID: String?
    private var gateway: Gateway?
    private var request: Task<Void, Never>?
    private var generation = UUID()

    var paired: Bool { gateway != nil }
    var ready: Bool { health?.configured == true }
    var canSend: Bool {
        ready && !busy && (attachment != nil || !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }

    func restore() {
        guard gateway == nil, !busy else { return }
        do {
            guard let pairing = try PairingStore.load() else { return }
            gateway = try pairing.gateway()
            address = pairing.address
            refresh()
        } catch { message = error.localizedDescription }
    }

    func pair(address raw: String, token: String, allowHTTP: Bool) async throws {
        let origin = try GatewayOrigin(raw)
        let pairing = Pairing(address: origin.url.absoluteString,
                              token: token.trimmingCharacters(in: .whitespacesAndNewlines),
                              allowHTTP: origin.usesHTTP && allowHTTP)
        let connection = try pairing.gateway()
        let status = try await connection.health()
        try Task.checkCancellation()
        try PairingStore.save(pairing)
        cancel()
        resetConversation()
        gateway = connection
        address = pairing.address
        health = status
        message = nil
    }

    func refresh() {
        guard let gateway, !busy else { return }
        run {
            self.health = nil
            let status = try await gateway.health()
            try Task.checkCancellation()
            self.health = status
        }
    }

    func send(onAnswer: @escaping (String) -> Void) {
        guard canSend, let gateway else { return }
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        let image = attachment
        let question = text.isEmpty ? mode.prompt : text
        run {
            let reply = try await gateway.send(question, image: image, conversationID: self.conversationID,
                                               mode: self.mode, revision: self.health?.revision)
            try Task.checkCancellation()
            self.conversationID = reply.conversationID
            self.history.append(Turn(question: question, hadImage: image != nil,
                                     answer: reply.text, model: reply.model))
            self.draft = ""
            self.attachment = nil
            onAnswer(reply.text)
        }
    }

    func clear() {
        guard let gateway, let conversationID else { resetConversation(); return }
        run {
            try await gateway.clear(conversationID)
            try Task.checkCancellation()
            self.resetConversation()
        }
    }

    func forget() throws {
        try PairingStore.forget()
        cancel()
        gateway = nil
        address = ""
        health = nil
        message = nil
        resetConversation()
    }

    private func resetConversation() {
        conversationID = nil
        history.removeAll()
        draft = ""
        attachment = nil
    }

    private func run(_ operation: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return }
        busy = true
        message = nil
        let key = generation
        request = Task {
            defer {
                if key == generation {
                    busy = false
                    request = nil
                }
            }
            do { try await operation() }
            catch {
                if !Task.isCancelled { message = error.localizedDescription }
            }
        }
    }

    func cancel() {
        generation = UUID()
        request?.cancel()
        request = nil
        busy = false
    }
}
