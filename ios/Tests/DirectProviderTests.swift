import Foundation

private typealias Object = [String: Any]

// This protocol handles every URL in the test session. No provider is contacted.
private final class Fixture: URLProtocol {
    static var reply: (URLRequest) throws -> (Int, Data) = { _ in fatalError("Unexpected provider call") }
    static var count = 0

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        Self.count += 1
        do {
            let (code, data) = try Self.reply(request)
            let response = HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: "HTTP/1.1",
                                           headerFields: ["Content-Type": "application/json"])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self, didFailWithError: error) }
    }
}

private func body(_ request: URLRequest) throws -> Object {
    var payload = request.httpBody ?? Data()
    if let stream = request.httpBodyStream {
        stream.open()
        defer { stream.close() }
        var buffer = [UInt8](repeating: 0, count: 4096)
        while true {
            let n = stream.read(&buffer, maxLength: buffer.count)
            if n <= 0 { break }
            payload.append(contentsOf: buffer.prefix(n))
        }
    }
    return try JSONSerialization.jsonObject(with: payload) as! Object
}

private func json(_ data: Object) throws -> (Int, Data) {
    (200, try JSONSerialization.data(withJSONObject: data))
}

private func expectFailure(_ action: () throws -> Void) {
    do { try action(); fatalError("Expected local validation to fail") }
    catch { precondition(error is GatewayError) }
}

@main
struct DirectProviderTests {
    static let secret = UUID().uuidString
    static let jpeg = Data([255, 216, 255, 224, 0, 0, 0, 0, 255, 217])
    static let custom = "https://vision.example.invalid/api/v1"
    static let history = (0..<8).map { number in
        Turn(question: "Question \(number)", hadImage: true, answer: "Answer \(number)", model: "test")
    }

    static func main() async throws {
        for address in ["http://example.invalid", "http://127.0.0.1:8000", "file:///Users",
                        "https://u:p@example.invalid", "https://example.invalid#part", "https://example.invalid?k=v",
                        "https://example.invalid/v1/chat/completions", "https://example.invalid/v1/messages",
                        "https://example.invalid/../bad", "https://example.invalid:65536", "https://fake.invalid\\x"] {
            expectFailure { _ = try DirectProvider.custom.endpoint(address) }
        }
        expectFailure { _ = try DirectProvider.anthropic.endpoint(custom) }
        expectFailure { _ = try DirectAccount(provider: .custom, model: "vision", address: custom, key: secret, trustCustom: false) }
        expectFailure { _ = try DirectAccount(provider: .openai, model: "", address: "", key: "", trustCustom: false) }
        expectFailure { _ = try DirectAccount(provider: .gemini, model: "bad\nmodel", address: "", key: secret, trustCustom: false) }
        expectFailure { _ = try DirectAccount(provider: .xai, model: "", address: "", key: secret + "\r\nAuthorization", trustCustom: false) }

        let saved = try DirectAccount(provider: .custom, model: "vision", address: custom, key: secret, trustCustom: true)
        for other in ["https://other.invalid", custom + "/other"] {
            expectFailure {
                _ = try DirectAccount(provider: .custom, model: "vision", address: other, key: "",
                                      trustCustom: true, keeping: saved)
            }
        }
        expectFailure {
            _ = try DirectAccount(provider: .openrouter, model: "", address: "", key: "", trustCustom: false, keeping: saved)
        }
        let updated = try DirectAccount(provider: .custom, model: "new", address: custom + "/", key: "",
                                        trustCustom: true, keeping: saved)
        let stored = try JSONEncoder().encode(SavedConnection.direct(updated))
        guard case .direct(let restored) = try SavedConnection.decode(stored) else { fatalError("Wrong saved mode") }
        precondition(restored.model == "new")
        let legacy = Pairing(address: "http://127.0.0.1:8787", token: secret, allowHTTP: true)
        guard case .gateway(let pairing) = try SavedConnection.decode(JSONEncoder().encode(legacy)) else {
            fatalError("Legacy pairing was not restored")
        }
        precondition(pairing.address == legacy.address)
        precondition(Fixture.count == 0)

        for provider in DirectProvider.allCases {
            let account = try DirectAccount(provider: provider, model: provider == .custom ? "vision" : "",
                                            address: provider == .custom ? custom : "", key: secret, trustCustom: true)
            try await exercise(account, includeImage: true)
            try await exercise(account, includeImage: false)
        }
        try await exercise(restored, includeImage: true)
        try await exercise(DirectAccount(provider: .custom, model: "anonymous", address: custom,
                                         key: "", trustCustom: true), includeImage: false)
        try await exercise(DirectAccount(provider: .zhipu, model: "other-model", address: "",
                                         key: secret, trustCustom: false), includeImage: true)
        try await errors(saved)
        print("PASS direct provider requests, response filtering, key isolation, saved connections and local limits")
    }

    private static func exercise(_ account: DirectAccount, includeImage: Bool) async throws {
        let provider = account.provider
        let image = jpeg.base64EncodedString()
        let url = "data:image/jpeg;base64," + image
        Fixture.reply = { request in
            let root = provider == .custom ? custom : provider.preset.base
            precondition(request.httpMethod == "POST")
            precondition(request.url?.absoluteString == root + "/" + provider.route)
            let payload = try body(request)
            precondition(payload["model"] as? String == account.model)
            let messages = payload[provider == .xai ? "input" : "messages"] as! [Object]
            precondition(messages.count == (provider == .anthropic ? 13 : 14))
            precondition(messages.dropLast().last?["content"] as? String == "Answer 7")
            precondition(messages[provider == .anthropic ? 0 : 1]["content"] as? String == "Question 2")
            let instruction = (provider == .anthropic ? payload["system"] : messages.first?["content"]) as! String
            precondition(instruction.contains("Transcribe visible text"))
            let content = messages.last!["content"]
            let parts = content as? [Object]
            if provider == .anthropic {
                precondition(request.value(forHTTPHeaderField: "x-api-key") == secret)
                precondition(request.value(forHTTPHeaderField: "Authorization") == nil)
                precondition(request.value(forHTTPHeaderField: "anthropic-version") == "2026-10-21")
                precondition(parts?.last?["text"] as? String == "Now")
                if includeImage {
                    let source = parts?.first?["source"] as! Object
                    precondition(source["data"] as? String == image && source["media_type"] as? String == "image/jpeg")
                }
                return try json(["content": [["type": "thinking", "text": "hidden"], ["type": "text", "text": "Okay"]]])
            }
            precondition(request.value(forHTTPHeaderField: "Authorization") == (account.model == "anonymous" ? nil : "Bearer " + secret))
            if provider == .xai {
                precondition(payload["store"] as? Bool == false && payload["max_output_tokens"] as? Int == 4096)
                precondition(parts?.last?["type"] as? String == "input_text")
                if includeImage { precondition(parts?.first?["image_url"] as? String == url) }
                let output: [Object] = [
                    ["type": "message", "role": "user", "content": [["type": "output_text", "text": "hidden"]]],
                    ["type": "message", "role": "assistant", "content": [["type": "output_text", "text": "Okay"]]]
                ]
                return try json(["output": output])
            }
            precondition(payload["stream"] as? Bool == false)
            precondition(payload[provider == .openai ? "max_completion_tokens" : "max_tokens"] as? Int == 4096)
            if includeImage {
                precondition(parts?.first?["text"] as? String == "Now")
                let target = parts?.last?["image_url"] as! Object
                let bare = provider == .zhipu && account.model.hasPrefix("glm-4.6v")
                precondition(target["url"] as? String == (bare ? image : url))
            } else { precondition(content as? String == "Now") }
            return try json(["choices": [["message": ["content": " Okay "]]]])
        }
        let reply = try await account.send(text: "Now", image: includeImage ? jpeg : nil,
                                           mode: .read, history: history, protocols: [Fixture.self])
        precondition(reply == "Okay")
    }

    private static func errors(_ account: DirectAccount) async throws {
        for code in [307, 401, 429, 500, 200, -1, -2, -3] {
            Fixture.reply = { _ in
                if code == -1 { return (200, Data(repeating: 0, count: 1024 * 1024 + 1)) }
                if code == -2 { return try json(["choices": [["message": ["content": "partial"], "finish_reason": "length"]]]) }
                if code == -3 { throw NSError(domain: secret, code: 123) }
                return (code, Data(secret.utf8))
            }
            do {
                _ = try await account.send(text: "Test", image: nil, mode: .ask, history: [], protocols: [Fixture.self])
                fatalError("Expected provider failure")
            } catch {
                precondition(error is GatewayError && !error.localizedDescription.contains(secret))
                if code == 307 { precondition(error.localizedDescription.contains("Redirect")) }
                if code == -1 { precondition(error.localizedDescription.contains("1 MiB")) }
                if code == -2 { precondition(error.localizedDescription.contains("cut short")) }
            }
        }
    }
}
