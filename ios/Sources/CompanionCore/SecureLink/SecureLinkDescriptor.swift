// The `e2e` pairing descriptor and the pin a connection keeps from it.
// Wire spec: companion/src/e2e/README.md, sections 3, 11 and 13.
import Foundation

public enum SecureLinkRoutes: String, Codable, Sendable {
    case any
    /// The computer restricted this phone to Wi-Fi and Tailscale.
    case local
}

/// What the computer advertises in its QR code, its pair response and its endpoint list.
public struct SecureLinkDescriptor: Codable, Hashable, Sendable {
    /// The same pattern as RELAY_HOST in companion/src/e2e/descriptor.ts; the two must match.
    static let relayHostPattern = #"^relay[1-9][0-9]?\.openmausbot\.com$"#
    static let maxCharacters = 1024
    static let maxRelays = 4

    public let v: Int
    /// base64url of the computer's 65-byte transport key.
    public let k: String
    /// base64url of the 16-byte host id; present only with `r`.
    public let h: String?
    /// Relay hosts in the order to try.
    public let r: [String]?
    public let routes: SecureLinkRoutes?

    public enum Rejection: Error, Equatable, Sendable {
        /// A newer version: say "update the app", and never fall back to plain pairing.
        case update
        case malformed(String)
    }

    /// The text of the QR link's `e2e` parameter.
    public static func parse(_ text: String) throws -> SecureLinkDescriptor {
        guard text.utf8.count <= maxCharacters else { throw Rejection.malformed("too_long") }
        guard let json = StrictBase64URL.decode(text) else { throw Rejection.malformed("base64") }
        do {
            return try JSONDecoder().decode(SecureLinkDescriptor.self, from: json)
        } catch let rejection as Rejection {
            throw rejection
        } catch {
            throw Rejection.malformed("json")
        }
    }

    private enum CodingKeys: String, CodingKey { case v, k, h, r, routes }

    public init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        guard let version = try? fields.decode(Int.self, forKey: .v), (1...(1 << 53 - 1)).contains(version) else {
            throw Rejection.malformed("version")
        }
        guard version == 1 else { throw Rejection.update }
        guard let key = try? fields.decode(String.self, forKey: .k),
              let point = StrictBase64URL.decode(key),
              (try? Noise.publicKey(point)) != nil
        else { throw Rejection.malformed("key") }
        guard fields.contains(.h) == fields.contains(.r) else { throw Rejection.malformed("relay_pair") }
        if fields.contains(.routes) {
            guard let named = try? fields.decode(SecureLinkRoutes.self, forKey: .routes) else {
                throw Rejection.malformed("routes")
            }
            routes = named
        } else {
            routes = nil
        }
        v = version
        k = key
        guard fields.contains(.h) else {
            h = nil
            r = nil
            return
        }
        guard let host = try? fields.decode(String.self, forKey: .h),
              StrictBase64URL.decode(host)?.count == SecureLinkCredentials.hostIdBytes
        else { throw Rejection.malformed("host_id") }
        guard let relays = try? fields.decode([String].self, forKey: .r), (1...Self.maxRelays).contains(relays.count) else {
            throw Rejection.malformed("relays")
        }
        guard relays.allSatisfy(Self.isRelayHost) else { throw Rejection.malformed("relay_host") }
        h = host
        r = relays
    }

    static func isRelayHost(_ host: String) -> Bool {
        // `$` also matches before a trailing newline, so the match must span the whole string.
        host.range(of: relayHostPattern, options: .regularExpression) == host.startIndex..<host.endIndex
    }
}

/// The computer's key, fixed at pairing, and the encrypted routes to it. A connection that holds one is never
/// reached over plain HTTP or the hosted tunnel again.
public struct SecureLinkPin: Codable, Hashable, Sendable {
    public let key: String
    public private(set) var hostId: String?
    public private(set) var relays: [String]
    public private(set) var routes: SecureLinkRoutes
    /// `ws://` origins on Wi-Fi and Tailscale. Kept apart from the connection's plain routes: these carry no
    /// credential in the clear, so the consent that narrows those does not apply.
    public private(set) var directOrigins: [String]
    /// The computer once advertised another key. Final: only pairing again clears it.
    public private(set) var mismatched = false

    static let maxDirectOrigins = 8

    public init(_ descriptor: SecureLinkDescriptor, endpoints: [CompanionEndpoint]) {
        key = descriptor.k
        hostId = descriptor.h
        relays = descriptor.r ?? []
        routes = descriptor.routes ?? .any
        directOrigins = Self.directOrigins(endpoints)
    }

    /// Takes the routes from a network response, and never the key.
    public mutating func update(_ descriptor: SecureLinkDescriptor, endpoints: [CompanionEndpoint]) {
        guard SecureLinkCredentials.sameBytes(Data(descriptor.k.utf8), Data(key.utf8)) else {
            mismatched = true
            return
        }
        hostId = descriptor.h
        relays = descriptor.r ?? []
        routes = descriptor.routes ?? .any
        let advertised = Self.directOrigins(endpoints)
        if !advertised.isEmpty { directOrigins = advertised }
    }

    var transportKey: Data { StrictBase64URL.decode(key) ?? Data() }

    /// A name that resolves nowhere, so a request that misses the secure session fails instead of going out plain.
    var baseURL: URL? {
        let id = SecureLinkCredentials.keyId(transportKey).map { String(format: "%02x", $0) }.joined()
        return URL(string: "https://k-\(id)\(Self.hostSuffix)")
    }

    static let hostSuffix = ".e2e.invalid"

    private static func directOrigins(_ endpoints: [CompanionEndpoint]) -> [String] {
        var seen = Set<String>()
        return endpoints.compactMap { endpoint -> String? in
            guard endpoint.kind != .hosted, var parts = URLComponents(string: endpoint.url), parts.scheme == "http" else { return nil }
            parts.scheme = "ws"
            return parts.string.flatMap { seen.insert($0).inserted ? $0 : nil }
        }.prefix(maxDirectOrigins).map { $0 }
    }
}

extension Connection {
    /// Every address in the connection's own lists, before route consent filters them.
    private var advertisedEndpoints: [CompanionEndpoint] {
        if let endpoints, !endpoints.isEmpty { return endpoints }
        return ([host] + (hosts ?? [])).compactMap { CompanionEndpoint.direct(host: $0, port: port, priority: 0) }
    }

    mutating func pinSecureLink(_ descriptor: SecureLinkDescriptor) {
        secureLink = SecureLinkPin(descriptor, endpoints: advertisedEndpoints)
    }

    /// Trust on first use, for a phone paired before the encrypted connection existed: takes the key the computer
    /// advertises over the route this phone already trusts. One-way, and false when there was nothing to take. The
    /// caller saves the connection and replaces every client made from the old one, because the computer refuses
    /// this phone's token on its plain port from the first encrypted session on.
    public mutating func adoptSecureLink(from metadata: CompanionConnectionMetadata) -> Bool {
        guard secureLink == nil, !pairedWithServer, let descriptor = metadata.secureLink else { return false }
        secureLink = SecureLinkPin(descriptor, endpoints: metadata.endpoints)
        return true
    }
}

extension PairingInvite {
    /// Whether a link `parse` refused is a pairing link from a newer computer: say `SecureLinkFailure.updateApp`.
    public static func needsNewerApp(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "openmausbot", url.host?.lowercased() == "pair",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              let value = items.first(where: { $0.name == "e2e" })?.value
        else { return false }
        do {
            _ = try SecureLinkDescriptor.parse(value)
            return false
        } catch {
            return error as? SecureLinkDescriptor.Rejection == .update
        }
    }
}
