import Foundation
import Darwin

enum VisionMode: String, CaseIterable, Identifiable, Codable {
    case ask, describe, read, translate
    var id: String { rawValue }
    var prompt: String {
        switch self {
        case .ask: return "What do you see?"
        case .describe: return "Describe this scene."
        case .read: return "Read the visible text."
        case .translate: return "Translate the visible text."
        }
    }
}

struct GatewayError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

// Validate an origin, never an arbitrary path. Avoid resolving a hostname before
// checking the HTTP policy: the later request could resolve it differently.
struct GatewayOrigin: Equatable {
    let url: URL
    var usesHTTP: Bool { url.scheme == "http" }

    init(_ raw: String) throws {
        let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let invalid = GatewayError("Enter an HTTPS origin or a private HTTP address with its port.")
        guard !value.contains("%"), !value.contains("\\"), !value.contains("@"),
              let components = URLComponents(string: value),
              let scheme = components.scheme?.lowercased(), ["https", "http"].contains(scheme),
              let host = components.host?.lowercased(), !host.isEmpty,
              components.user == nil, components.password == nil, components.query == nil,
              components.fragment == nil, ["", "/"].contains(components.path),
              (1...65535).contains(components.port ?? 1) else { throw invalid }
        var normalized = URLComponents()
        normalized.scheme = scheme
        normalized.port = components.port
        normalized.host = host == "localhost" ? "127.0.0.1" : host
        guard let url = normalized.url else { throw invalid }
        if scheme == "http", !Self.isPrivate(normalized.host ?? "") {
            throw GatewayError("HTTP needs a private IP address. Use HTTPS for names and public networks.")
        }
        self.url = url
    }

    private static func isPrivate(_ host: String) -> Bool {
        if host.hasPrefix("["), host.hasSuffix("]") {
            var address = in6_addr()
            let literal = String(host.dropFirst().dropLast())
            guard inet_pton(AF_INET6, literal, &address) == 1 else { return false }
            let bytes = withUnsafeBytes(of: address) { Array($0) }
            return (bytes[0] & 0xfe) == 0xfc || (bytes.dropLast().allSatisfy { $0 == 0 } && bytes.last == 1)
        }
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        let octets = parts.compactMap { UInt8($0) }
        guard parts.count == 4, octets.count == 4,
              octets.map({ String($0) }).joined(separator: ".") == host else { return false }
        return octets[0] == 127 || octets[0] == 10 ||
            (octets[0] == 192 && octets[1] == 168) ||
            (octets[0] == 172 && (16...31).contains(octets[1]))
    }
}

struct GatewayHealth: Decodable {
    let status: String
    let provider: String
    let model: String
    let configured: Bool
    let revision: Int?
}

struct GatewayReply: Decodable {
    let text: String
    let conversationID: String
    let provider: String
    let model: String
    enum CodingKeys: String, CodingKey {
        case text, provider, model
        case conversationID = "conversation_id"
    }
}

private struct ChatBody: Encodable {
    let text: String
    let images: [Data] // JSONEncoder encodes a Data value as bare base64.
    let conversation_id: String?
    let mode: VisionMode
    let revision: Int?
}

private struct ErrorBody: Decodable { let error: String }

final class BlockRedirects: NSObject, URLSessionTaskDelegate {
    static func session(protocols: [AnyClass]? = nil) -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        if let protocols { config.protocolClasses = protocols }
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.httpShouldSetCookies = false
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 90
        config.timeoutIntervalForResource = 120
        return URLSession(configuration: config, delegate: BlockRedirects(), delegateQueue: nil)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

final class Gateway {
    static let maxImageBytes = 4 * 1024 * 1024
    let origin: GatewayOrigin
    private let token: String
    private let session: URLSession

    init(origin: GatewayOrigin, token: String, allowHTTP: Bool) throws {
        guard !origin.usesHTTP || allowHTTP else {
            throw GatewayError("Confirm that you trust this local network before using HTTP.")
        }
        guard !token.isEmpty, token.utf8.count <= 4096,
              token.utf8.allSatisfy({ (33...126).contains($0) }) else {
            throw GatewayError("Enter the pairing token from your computer.")
        }
        self.origin = origin
        self.token = token
        session = BlockRedirects.session()
    }

    deinit { session.invalidateAndCancel() }

    func health() async throws -> GatewayHealth {
        var request = makeRequest("health", method: "GET")
        request.timeoutInterval = 10
        let data = try await perform(request)
        let health = try JSONDecoder().decode(GatewayHealth.self, from: data)
        guard health.status == "ok" else { throw GatewayError("The gateway is unavailable.") }
        return health
    }

    static func validate(text: String, image: Data?) throws {
        guard text.utf16.count <= 8000, image != nil || !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw GatewayError("Add a frame or a message of up to 8,000 characters.")
        }
        if let image, image.count < 10 || image.count > Self.maxImageBytes ||
            !image.starts(with: [0xff, 0xd8, 0xff]) || !image.suffix(2).elementsEqual([0xff, 0xd9]) {
            throw GatewayError("Choose a JPEG frame of 4 MiB or less.")
        }
    }

    func send(_ text: String, image: Data?, conversationID: String?, mode: VisionMode, revision: Int? = nil) async throws -> GatewayReply {
        try Self.validate(text: text, image: image)
        var request = makeRequest("chat", method: "POST")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let body = ChatBody(text: text, images: image.map { [$0] } ?? [],
                            conversation_id: conversationID, mode: mode, revision: revision)
        request.httpBody = try JSONEncoder().encode(body)
        let data = try await perform(request)
        return try JSONDecoder().decode(GatewayReply.self, from: data)
    }

    func clear(_ conversationID: String) async throws {
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-")
        guard !conversationID.isEmpty, conversationID.unicodeScalars.allSatisfy(allowed.contains) else {
            throw GatewayError("The conversation ID is invalid.")
        }
        _ = try await perform(makeRequest("conversations/" + conversationID, method: "DELETE"), success: 204)
    }

    private func makeRequest(_ path: String, method: String) -> URLRequest {
        var request = URLRequest(url: origin.url.appendingPathComponent(path))
        request.httpMethod = method
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        return request
    }

    private func perform(_ request: URLRequest, success: Int = 200) async throws -> Data {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw GatewayError("Invalid gateway response.") }
        guard http.statusCode == success else {
            if (300..<400).contains(http.statusCode) { throw GatewayError("Redirect blocked. Check the gateway address.") }
            let message = try? JSONDecoder().decode(ErrorBody.self, from: data).error
            throw GatewayError(message?.replacingOccurrences(of: token, with: "[redacted]") ??
                               "Gateway request failed (HTTP \(http.statusCode)).")
        }
        return data
    }
}
