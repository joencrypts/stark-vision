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
    @Published private(set) var profile: DirectProfile?
    @Published private(set) var health: GatewayHealth?
    @Published private(set) var address = ""
    @Published private(set) var busy = false
    @Published private(set) var history: [Turn] = []
    @Published var draft = ""
    @Published var mode: VisionMode = .ask
    @Published var attachment: Data?
    @Published var message: String?
    private var conversationID: String?
    private var account: DirectAccount?
    private var gateway: Gateway?
    private var request: Task<Void, Never>?
    private var generation = UUID()

    var usesGateway: Bool { gateway != nil }
    var hasConnection: Bool { account != nil || usesGateway }
    var ready: Bool { account != nil || health?.configured == true }
    var canSend: Bool {
        ready && !busy && (attachment != nil || !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }

    func restore() {
        guard !hasConnection, !busy else { return }
        do {
            switch try PairingStore.load() {
            case .direct(let saved):
                account = saved
                profile = saved.profile
            case .gateway(let pairing):
                gateway = try pairing.gateway()
                address = pairing.address
                refresh()
            case nil: break
            }
        } catch { message = error.localizedDescription }
    }

    func useProvider(_ provider: DirectProvider, model: String, base: String, key: String,
                     trustCustom: Bool, keepKey: Bool) throws {
        let next = try DirectAccount(provider: provider, model: model, address: base, key: key,
                                     trustCustom: trustCustom, keeping: keepKey ? account : nil)
        try PairingStore.save(.direct(next))
        cancel()
        if profile != next.profile || !keepKey || !key.isEmpty { resetConversation() }
        gateway = nil
        address = ""
        health = nil
        message = nil
        account = next
        profile = next.profile
    }

    func pair(address raw: String, token: String, allowHTTP: Bool) async throws {
        let origin = try GatewayOrigin(raw)
        let pairing = Pairing(address: origin.url.absoluteString,
                              token: token.trimmingCharacters(in: .whitespacesAndNewlines),
                              allowHTTP: origin.usesHTTP && allowHTTP)
        let connection = try pairing.gateway()
        let status = try await connection.health()
        try Task.checkCancellation()
        try PairingStore.save(.gateway(pairing))
        cancel()
        resetConversation()
        account = nil
        profile = nil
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
        guard canSend else { return }
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        let image = attachment
        let question = text.isEmpty ? mode.prompt : text
        run {
            let turn: Turn
            if let account = self.account {
                let answer = try await account.send(text: question, image: image, mode: self.mode,
                                                    history: self.history)
                try Task.checkCancellation()
                turn = Turn(question: question, hadImage: image != nil, answer: answer, model: account.model)
            } else if let gateway = self.gateway {
                let reply = try await gateway.send(question, image: image, conversationID: self.conversationID,
                                                   mode: self.mode, revision: self.health?.revision)
                try Task.checkCancellation()
                self.conversationID = reply.conversationID
                turn = Turn(question: question, hadImage: image != nil, answer: reply.text, model: reply.model)
            } else { return }
            self.history.append(turn)
            self.draft = ""
            self.attachment = nil
            onAnswer(turn.answer)
        }
    }

    func clear() {
        guard let gateway, let conversationID else { resetConversation(); message = nil; return }
        run {
            try await gateway.clear(conversationID)
            try Task.checkCancellation()
            self.resetConversation()
        }
    }

    func forget() throws {
        try PairingStore.forget()
        cancel()
        account = nil
        profile = nil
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
