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

enum PairingStore {
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: Bundle.main.bundleIdentifier ?? "StarkVision",
         kSecAttrAccount as String: "gateway-pairing"]
    }

    static func load() throws -> Pairing? {
        var lookup = query
        lookup[kSecReturnData as String] = true
        lookup[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(lookup as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = item as? Data else {
            throw GatewayError("Unlock your phone to access the saved connection.")
        }
        return try JSONDecoder().decode(Pairing.self, from: data)
    }

    static func save(_ pairing: Pairing) throws {
        let fields: [String: Any] = [
            kSecValueData as String: try JSONEncoder().encode(pairing),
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
