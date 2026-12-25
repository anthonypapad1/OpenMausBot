// Values both ends derive from a token. Wire spec: companion/src/e2e/README.md, sections 1 and 2.
import CryptoKit
import Foundation

/// Unpadded base64url that accepts exactly one spelling of each value.
public enum StrictBase64URL {
    public static func encode(_ bytes: Data) -> String {
        bytes.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    public static func decode(_ text: String) -> Data? {
        guard text.utf8.count % 4 != 1, text.utf8.allSatisfy(isSymbol) else { return nil }
        let standard = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        let padding = String(repeating: "=", count: (4 - text.utf8.count % 4) % 4)
        guard let bytes = Data(base64Encoded: standard + padding), encode(bytes) == text else { return nil }
        return bytes
    }

    private static func isSymbol(_ byte: UInt8) -> Bool {
        switch byte {
        case UInt8(ascii: "A")...UInt8(ascii: "Z"), UInt8(ascii: "a")...UInt8(ascii: "z"),
             UInt8(ascii: "0")...UInt8(ascii: "9"), UInt8(ascii: "-"), UInt8(ascii: "_"):
            return true
        default:
            return false
        }
    }
}

enum SecureLinkCredentials {
    static let keyIdBytes = 16
    static let hostIdBytes = 16

    static func credentialHash(_ token: String) -> Data {
        Data(SHA256.hash(data: Data(token.utf8)))
    }

    static func keyId(_ transportKey: Data) -> Data {
        Data(SHA256.hash(data: transportKey).prefix(keyIdBytes))
    }

    static func psk(credentialHash: Data, keyId: Data) -> Data {
        hmac(key: credentialHash, Data("omb-e2e psk v1".utf8) + keyId)
    }

    static func admission(credentialHash: Data, hostId: Data) -> Data {
        hmac(key: credentialHash, Data("omb-relay admission v1".utf8) + hostId)
    }

    static func hmac(key: Data, _ message: Data) -> Data {
        Data(HMAC<SHA256>.authenticationCode(for: message, using: SymmetricKey(data: key)))
    }

    /// Full-length, and the time taken does not depend on where the bytes differ.
    static func sameBytes(_ a: Data, _ b: Data) -> Bool {
        guard a.count == b.count else { return false }
        return zip(a, b).reduce(UInt8(0)) { $0 | ($1.0 ^ $1.1) } == 0
    }
}
