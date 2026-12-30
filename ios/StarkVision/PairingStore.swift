import Foundation
import Security

// Store the approved origin and the token together. Editing an address never
// forwards a saved token to the replacement origin.
struct Pairing: Codable {
    let address: String
    let token: String
    let allowHTTP: Bool

    func gateway() throws -> Gateway {
        try Gateway(origin: GatewayOrigin(address), token: token, allowHTTP: allowHTTP)
    }
}

enum SavedConnection: Codable {
    case direct(DirectAccount)
    case gateway(Pairing)

    static func decode(_ data: Data) throws -> SavedConnection {
        let decoder = JSONDecoder()
        if let current = try? decoder.decode(Self.self, from: data) { return current }
        // The first iOS release stored an unwrapped Pairing at this Keychain account.
        if let legacy = try? decoder.decode(Pairing.self, from: data) { return .gateway(legacy) }
        throw GatewayError("The saved connection is invalid. Add your provider again.")
    }
}

enum PairingStore {
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: Bundle.main.bundleIdentifier ?? "StarkVision",
         kSecAttrAccount as String: "gateway-pairing"]
    }

    static func load() throws -> SavedConnection? {
        var lookup = query
        lookup[kSecReturnData as String] = true
        lookup[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(lookup as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = item as? Data else {
            throw GatewayError("Unlock your phone to access the saved connection.")
        }
        return try SavedConnection.decode(data)
    }

    static func save(_ connection: SavedConnection) throws {
        let fields: [String: Any] = [
            kSecValueData as String: try JSONEncoder().encode(connection),
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]
        var status = SecItemUpdate(query as CFDictionary, fields as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(query.merging(fields) { _, value in value } as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw GatewayError("Could not save this connection in Keychain.") }
    }

    static func forget() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw GatewayError("Could not remove the connection from Keychain.")
        }
    }
}
