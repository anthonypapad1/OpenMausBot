// Noise_NKpsk0_P256_AESGCM_SHA256, the phone's side, and the records that follow it.
// Wire spec: companion/src/e2e/README.md, sections 5, 6 and 13.
import CryptoKit
import Foundation

/// The prologue byte that binds a handshake to the kind of route it ran over.
enum SecureLinkTransport: UInt8, Sendable {
    case relay = 0x01
    case direct = 0x02
}

/// Every handshake or record failure. The reason is for tests and local logs and never goes on the wire.
struct NoiseFailure: Error, Equatable {
    let reason: String
    init(_ reason: String) { self.reason = reason }
}

enum Noise {
    static let protocolName = "Noise_NKpsk0_P256_AESGCM_SHA256"
    static let publicKeyBytes = 65
    static let tagBytes = 16
    static let maxRecordBytes = 65_535
    static let maxRecordPlaintext = maxRecordBytes - tagBytes
    static let maxHandshakePayload = 512
    static let handshakeMessageSizes = (publicKeyBytes + tagBytes)...(publicKeyBytes + maxHandshakePayload + tagBytes)
    static let connBytes = 16
    static let maxAppCharacters = 40
    static let nonceLimit: UInt64 = 1 << 32

    static func prologue(_ transport: SecureLinkTransport) -> Data {
        Data("omb-e2e/1".utf8) + Data([0x00, transport.rawValue])
    }

    /// CryptoKit rejects off-curve and out-of-range coordinates; the wire also forbids every encoding but this one.
    static func publicKey(_ bytes: Data) throws -> P256.KeyAgreement.PublicKey {
        guard bytes.count == publicKeyBytes, bytes.first == 0x04,
              let key = try? P256.KeyAgreement.PublicKey(x963Representation: bytes)
        else { throw NoiseFailure("bad_point") }
        return key
    }

    static func dh(_ privateKey: P256.KeyAgreement.PrivateKey, _ publicKey: P256.KeyAgreement.PublicKey) throws -> Data {
        guard let secret = try? privateKey.sharedSecretFromKeyAgreement(with: publicKey) else {
            throw NoiseFailure("bad_point")
        }
        return secret.withUnsafeBytes { Data($0) }
    }

    static func hkdf(_ chainingKey: Data, _ input: Data, outputs: Int) -> [Data] {
        let temporary = SecureLinkCredentials.hmac(key: chainingKey, input)
        var out: [Data] = []
        for index in 1...outputs {
            out.append(SecureLinkCredentials.hmac(key: temporary, (out.last ?? Data()) + Data([UInt8(index)])))
        }
        return out
    }

    static func nonce(_ n: UInt64) -> Data {
        Data(count: 4) + withUnsafeBytes(of: n.bigEndian) { Data($0) }
    }
}

struct CipherState: Sendable {
    let key: Data?
    private(set) var n: UInt64

    init(key: Data? = nil, n: UInt64 = 0) {
        self.key = key
        self.n = n
    }

    mutating func encrypt(ad: Data, _ plaintext: Data) throws -> Data {
        guard let key else { return plaintext }
        guard n < Noise.nonceLimit else { throw NoiseFailure("nonce_exhausted") }
        let box = try AES.GCM.seal(
            plaintext,
            using: SymmetricKey(data: key),
            nonce: AES.GCM.Nonce(data: Noise.nonce(n)),
            authenticating: ad
        )
        n += 1
        return box.ciphertext + box.tag
    }

    mutating func decrypt(ad: Data, _ ciphertext: Data) throws -> Data {
        guard let key else { return ciphertext }
        guard n < Noise.nonceLimit else { throw NoiseFailure("nonce_exhausted") }
        guard ciphertext.count >= Noise.tagBytes else { throw NoiseFailure("short_ciphertext") }
        do {
            let box = try AES.GCM.SealedBox(
                nonce: AES.GCM.Nonce(data: Noise.nonce(n)),
                ciphertext: ciphertext.dropLast(Noise.tagBytes),
                tag: ciphertext.suffix(Noise.tagBytes)
            )
            let plaintext = try AES.GCM.open(box, using: SymmetricKey(data: key), authenticating: ad)
            n += 1
            return plaintext
        } catch {
            throw NoiseFailure("aead")
        }
    }
}

struct SymmetricState: Sendable {
    private(set) var ck: Data
    private(set) var h: Data
    private(set) var cipher = CipherState()

    /// Both sides before message 1: the protocol name, the prologue, then the computer's static key.
    init(transport: SecureLinkTransport, responderStatic: Data, observe: (String, SymmetricState) -> Void = { _, _ in }) {
        let name = Data(Noise.protocolName.utf8)
        h = name + Data(count: 32 - name.count)
        ck = h
        observe("init", self)
        mixHash(Noise.prologue(transport))
        observe("prologue", self)
        mixHash(responderStatic)
        observe("s", self)
    }

    mutating func mixHash(_ data: Data) {
        h = Data(SHA256.hash(data: h + data))
    }

    mutating func mixKey(_ input: Data) {
        let out = Noise.hkdf(ck, input, outputs: 2)
        ck = out[0]
        cipher = CipherState(key: out[1])
    }

    mutating func mixKeyAndHash(_ input: Data) {
        let out = Noise.hkdf(ck, input, outputs: 3)
        ck = out[0]
        mixHash(out[1])
        cipher = CipherState(key: out[2])
    }

    mutating func encryptAndHash(_ plaintext: Data) throws -> Data {
        let out = try cipher.encrypt(ad: h, plaintext)
        mixHash(out)
        return out
    }

    mutating func decryptAndHash(_ ciphertext: Data) throws -> Data {
        let out = try cipher.decrypt(ad: h, ciphertext)
        mixHash(ciphertext)
        return out
    }

    func split() -> (phoneToComputer: CipherState, computerToPhone: CipherState) {
        let out = Noise.hkdf(ck, Data(), outputs: 2)
        return (CipherState(key: out[0]), CipherState(key: out[1]))
    }
}

/// One direction's records. Each binary WebSocket message after the handshake is exactly one.
struct RecordCipher: Sendable {
    private(set) var state: CipherState

    init(_ state: CipherState) { self.state = state }

    var nonce: UInt64 { state.n }

    mutating func seal(_ plaintext: Data) throws -> Data {
        guard plaintext.count <= Noise.maxRecordPlaintext else { throw NoiseFailure("record_too_large") }
        return try state.encrypt(ad: Data(), plaintext)
    }

    mutating func open(_ record: Data) throws -> Data {
        guard record.count <= Noise.maxRecordBytes else { throw NoiseFailure("record_too_large") }
        return try state.decrypt(ad: Data(), record)
    }
}

struct SecureLinkKeys: Sendable {
    var send: RecordCipher
    var receive: RecordCipher
    let handshakeHash: Data
}

/// The initiator. Any error from `finish` means the computer could not be verified: a hard stop.
struct PhoneHandshake: Sendable {
    typealias Observer = (String, SymmetricState) -> Void

    let message1: Data
    private var state: SymmetricState
    private let ephemeral: P256.KeyAgreement.PrivateKey
    private let conn: String

    init(
        remoteStatic: Data,
        psk: Data,
        transport: SecureLinkTransport,
        payload1: Data,
        conn: String,
        ephemeral: P256.KeyAgreement.PrivateKey = P256.KeyAgreement.PrivateKey(),
        observe: Observer = { _, _ in }
    ) throws {
        let computerKey = try Noise.publicKey(remoteStatic)
        guard psk.count == 32 else { throw NoiseFailure("bad_psk") }
        guard payload1.count <= Noise.maxHandshakePayload else { throw NoiseFailure("payload_too_large") }
        var state = SymmetricState(transport: transport, responderStatic: remoteStatic, observe: observe)
        state.mixKeyAndHash(psk)
        observe("msg1.psk", state)
        let e = ephemeral.publicKey.x963Representation
        state.mixHash(e)
        state.mixKey(e)
        observe("msg1.e", state)
        state.mixKey(try Noise.dh(ephemeral, computerKey))
        observe("msg1.es", state)
        message1 = e + (try state.encryptAndHash(payload1))
        observe("msg1.payload", state)
        self.state = state
        self.ephemeral = ephemeral
        self.conn = conn
    }

    func finish(_ message2: Data, observe: Observer = { _, _ in }) throws -> SecureLinkKeys {
        guard Noise.handshakeMessageSizes.contains(message2.count) else { throw NoiseFailure("message2_size") }
        var state = state
        let re = Data(message2.prefix(Noise.publicKeyBytes))
        let shared = try Noise.dh(ephemeral, Noise.publicKey(re))
        state.mixHash(re)
        state.mixKey(re)
        observe("msg2.e", state)
        state.mixKey(shared)
        observe("msg2.ee", state)
        let payload2 = try state.decryptAndHash(Data(message2.dropFirst(Noise.publicKeyBytes)))
        observe("msg2.payload", state)
        guard let answer = try? JSONDecoder().decode(Payload2.self, from: payload2), answer.v == 1 else {
            throw NoiseFailure("payload2_version")
        }
        guard answer.conn == conn else { throw NoiseFailure("payload2_conn") }
        let keys = state.split()
        return SecureLinkKeys(
            send: RecordCipher(keys.phoneToComputer),
            receive: RecordCipher(keys.computerToPhone),
            handshakeHash: state.h
        )
    }

    static func payload1(conn: String, app: String) throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .withoutEscapingSlashes
        let name = String(app.filter(\.isASCII).prefix(Noise.maxAppCharacters))
        return try encoder.encode(Payload1(v: 1, conn: conn, app: name))
    }

    static func newConn() -> String {
        StrictBase64URL.encode(SymmetricKey(size: .init(bitCount: Noise.connBytes * 8)).withUnsafeBytes { Data($0) })
    }

    private struct Payload1: Encodable {
        let v: Int
        let conn: String
        let app: String
    }

    private struct Payload2: Decodable {
        let v: Int
        let conn: String?
    }
}
