import Foundation

private func expectRejection(_ operation: () async throws -> Void) async {
    do {
        try await operation()
        fatalError("Expected this operation to be rejected")
    } catch {}
}

@main
struct GatewayTests {
    static func main() async throws {
        for raw in ["https://example.org", "http://localhost:8787", "http://10.2.3.4",
                    "http://172.16.0.1", "http://172.31.255.255", "http://192.168.10.2/",
                    "http://[::1]:8787", "http://[fd01::1]"] {
            _ = try GatewayOrigin(raw)
        }
        for raw in ["http://example.org", "http://172.15.255.255", "http://172.32.0.1",
                    "http://10.1.1.1.example.org", "http://192.169.0.1", "http://0.0.0.0",
                    "http://8.8.8.8", "http://[2001:4860::1]", "http://127.0.0.1@8.8.8.8",
                    "http://127.0.0.1:0", "http://127.0.0.1:65536", "http://user@192.168.1.2",
                    "http://127.0.0.1/path", "http://127.0.0.1?x=y", "http://127.0.0.1#abc",
                    "https://example.org/login", "https://user:pass@example.org",
                    "http://%31%32%37.0.0.1", "file:///tmp", "ftp://example.org", ""] {
            await expectRejection { _ = try GatewayOrigin(raw) }
        }
        let env = ProcessInfo.processInfo.environment
        let token = env["FIXTURE_TOKEN"]!
        let origin = try GatewayOrigin(env["FIXTURE_ORIGIN"]!)
        await expectRejection { _ = try Gateway(origin: origin, token: token, allowHTTP: false) }
        await expectRejection { _ = try Gateway(origin: origin, token: "bad\r\nheader", allowHTTP: true) }
        let api = try Gateway(origin: origin, token: token, allowHTTP: true)
        let status = try await api.health()
        precondition(status.configured && status.revision == 7)
        let first = try await api.send("Hello", image: nil, conversationID: nil, mode: .ask)
        precondition(first.text == "Hi" && first.provider == status.provider)
        let jpeg = Data([255, 216, 255, 224, 0, 0, 0, 0, 255, 217])
        let second = try await api.send("Read", image: jpeg, conversationID: first.conversationID,
                                        mode: .read, revision: status.revision)
        precondition(second.text == "Read it" && second.conversationID == first.conversationID)
        try await api.clear(first.conversationID)
        await expectRejection { try await api.clear("../health") }
        await expectRejection { _ = try await api.send("", image: nil, conversationID: nil, mode: .ask) }
        await expectRejection {
            _ = try await api.send("Large", image: Data(count: Gateway.maxImageBytes + 1),
                                   conversationID: nil, mode: .ask)
        }
        await expectRejection { _ = try await api.send("Bad", image: Data([2]), conversationID: nil, mode: .ask) }
        for (text, expected) in [("redirect", "Redirect blocked"), ("error", "Provider offline")] {
            do {
                _ = try await api.send(text, image: nil, conversationID: nil, mode: .translate)
                fatalError("Expected gateway error")
            } catch {
                precondition(error.localizedDescription.hasPrefix(expected))
            }
        }
        print("PASS origin policy, opt-in, authorization, chat, images, revision, errors, deletion and redirect refusal")
    }
}
