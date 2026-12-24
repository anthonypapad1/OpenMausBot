import CryptoKit
import Foundation
import XCTest
@testable import CompanionCore

extension Data {
    init(hex: String) {
        let digits = Array(hex.utf8)
        self.init(stride(from: 0, to: digits.count - 1, by: 2).map {
            UInt8(String(decoding: digits[$0...($0 + 1)], as: UTF8.self), radix: 16)!
        })
    }

    var hex: String { map { String(format: "%02x", $0) }.joined() }
}

/// The repository's own vectors file, so a copy can't go stale.
enum SecureLinkVectors {
    static let folder = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("companion/src/e2e")

    static func file() throws -> Data { try Data(contentsOf: folder.appendingPathComponent("vectors/v1.json")) }

    static func load() throws -> JSONNode { JSONNode(try JSONSerialization.jsonObject(with: file())) }
}

struct JSONNode {
    let value: Any?
    init(_ value: Any?) { self.value = value }

    subscript(_ key: String) -> JSONNode { JSONNode((value as? [String: Any])?[key]) }
    var string: String { value as? String ?? "" }
    var bytes: Data { Data(hex: string) }
    var int: Int { value as? Int ?? .min }
    var bool: Bool { value as? Bool ?? false }
    var list: [JSONNode] { (value as? [Any] ?? []).map(JSONNode.init) }
    var exists: Bool { value != nil && !(value is NSNull) }
}

/// The computer's half of the handshake, which the app itself never runs.
enum TestResponder {
    struct Accepted {
        let candidate: Int
        let message2: Data
        let keys: SecureLinkKeys
    }

    private struct Payload1: Decodable {
        let v: Int
        let conn: String
        let app: String?
    }

    /// Nil means close with 4001.
    static func accept(
        _ message1: Data,
        key: P256.KeyAgreement.PrivateKey,
        transport: SecureLinkTransport,
        psks: [Data],
        ephemeral: P256.KeyAgreement.PrivateKey = .init(),
        payload2: Data? = nil,
        observe: PhoneHandshake.Observer = { _, _ in }
    ) -> Accepted? {
        guard Noise.handshakeMessageSizes.contains(message1.count),
              let re = try? Noise.publicKey(Data(message1.prefix(65))), let es = try? Noise.dh(key, re)
        else { return nil }
        for (index, psk) in psks.enumerated() {
            var steps: [(String, SymmetricState)] = []
            var state = SymmetricState(transport: transport, responderStatic: key.publicKey.x963Representation) { steps.append(($0, $1)) }
            state.mixKeyAndHash(psk)
            steps.append(("msg1.psk", state))
            state.mixHash(re.x963Representation)
            state.mixKey(re.x963Representation)
            steps.append(("msg1.e", state))
            state.mixKey(es)
            steps.append(("msg1.es", state))
            guard let opened = try? state.decryptAndHash(Data(message1.dropFirst(65))) else { continue }
            steps.append(("msg1.payload", state))
            guard let payload = try? JSONDecoder().decode(Payload1.self, from: opened), payload.v == 1,
                  StrictBase64URL.decode(payload.conn)?.count == 16, (payload.app ?? "").utf16.count <= 40
            else { return nil }
            let e = ephemeral.publicKey.x963Representation
            state.mixHash(e)
            state.mixKey(e)
            steps.append(("msg2.e", state))
            state.mixKey(try! Noise.dh(ephemeral, re))
            steps.append(("msg2.ee", state))
            let sealed = try! state.encryptAndHash(payload2 ?? Data(#"{"v":1,"conn":"\#(payload.conn)"}"#.utf8))
            steps.append(("msg2.payload", state))
            steps.forEach(observe)
            let split = state.split()
            return Accepted(candidate: index, message2: e + sealed, keys: SecureLinkKeys(
                send: RecordCipher(split.computerToPhone), receive: RecordCipher(split.phoneToComputer), handshakeHash: state.h
            ))
        }
        return nil
    }
}

/// A computer at the other end of an in-memory socket. It answers each request on a stream with `respond`.
final class TestComputer: SecureLinkSocket, @unchecked Sendable {
    static let key = P256.KeyAgreement.PrivateKey()
    static let token = "omb_test"
    static let hostId = Data(repeating: 7, count: 16)

    enum Reply {
        case bytes(Data)
        /// Sent, and the stream left open.
        case open(Data)
        case none
    }

    struct Behaviour: Sendable {
        var transport = SecureLinkTransport.direct
        var key = TestComputer.key
        var tokens = [TestComputer.token]
        /// Plays the relay: what follows the phone's hello.
        var relayAnswer: RelayAnswer?
        var tamperRecord: Int?
        var answersPings = true
        var respond: @Sendable (String) -> Reply = { _ in .bytes(TestComputer.ok) }
    }

    enum RelayAnswer: Sendable {
        case ready
        case close(Int, String)
    }

    static let ok = Data("HTTP/1.1 200 OK\r\nContent-Length: 11\r\n\r\n{\"ok\":true}".utf8)

    private struct State {
        var keys: SecureLinkKeys?
        var mux = SecureLinkMux(role: .computer)
        var requests: [UInt32: Data] = [:]
        var pending: [UInt32: Data] = [:]
        var recordsSent = 0
        var texts: [String] = []
        var closedBy: Int?
        var ended: SecureLinkClosed?
    }

    private let behaviour: Behaviour
    private let state = Locked(State())
    private let inbox: AsyncStream<SecureLinkMessage>
    private let toPhone: AsyncStream<SecureLinkMessage>.Continuation
    private let messages: Locked<AsyncStream<SecureLinkMessage>.Iterator>

    init(_ behaviour: Behaviour = Behaviour()) {
        self.behaviour = behaviour
        (inbox, toPhone) = AsyncStream.makeStream()
        messages = Locked(inbox.makeAsyncIterator())
    }

    var phoneClosedWith: Int? { state.withLock { $0.closedBy } }
    var hello: String? { state.withLock { $0.texts.first } }

    static func pin(relays: [String]? = nil, routes: String? = nil, direct: [String] = ["http://192.168.1.2:8810"]) throws -> SecureLinkPin {
        var fields: [String: Any] = ["v": 1, "k": StrictBase64URL.encode(key.publicKey.x963Representation)]
        if let relays {
            fields["h"] = StrictBase64URL.encode(hostId)
            fields["r"] = relays
        }
        if let routes { fields["routes"] = routes }
        let descriptor = try JSONDecoder().decode(SecureLinkDescriptor.self, from: JSONSerialization.data(withJSONObject: fields))
        return SecureLinkPin(descriptor, endpoints: direct.compactMap { CompanionEndpoint(url: $0, kind: .lan, priority: 0) })
    }

    // MARK: - SecureLinkSocket

    func send(_ message: SecureLinkMessage, sent: @escaping @Sendable () -> Void) {
        state.withLock { handle(message, &$0) }
        sent()
    }

    func receive() async throws -> SecureLinkMessage {
        var iterator = messages.withLock { $0 }
        if let message = await iterator.next() { return message }
        throw state.withLock { $0.ended ?? SecureLinkClosed(code: $0.closedBy ?? 1006) }
    }

    func close(_ code: Int) {
        state.withLock { $0.closedBy = $0.closedBy ?? code }
        toPhone.finish()
    }

    // MARK: - The computer's side

    func hangUp(_ code: Int, reason: String = "") {
        state.withLock { end(code, reason, &$0) }
    }

    func remove() {
        state.withLock {
            $0.mux.goAway(YamuxFrame.GoAway.removed)
            flush(&$0)
            end(SecureLinkClose.rejected, "", &$0)
        }
    }

    func openStreams() -> Int { state.withLock { $0.mux.activeStreams } }

    private func end(_ code: Int, _ reason: String, _ state: inout State) {
        state.ended = state.ended ?? SecureLinkClosed(code: code, reason: reason)
        toPhone.finish()
    }

    private func handle(_ message: SecureLinkMessage, _ state: inout State) {
        guard case let .binary(bytes) = message else {
            if case let .text(text) = message { state.texts.append(text) }
            switch behaviour.relayAnswer {
            case .ready?: toPhone.yield(.text(#"{"t":"ready"}"#))
            case let .close(code, reason)?: end(code, reason, &state)
            case nil: end(4400, "", &state)
            }
            return
        }
        guard state.keys != nil else {
            let public_ = behaviour.key.publicKey.x963Representation
            let psks = behaviour.tokens.map {
                SecureLinkCredentials.psk(credentialHash: SecureLinkCredentials.credentialHash($0), keyId: SecureLinkCredentials.keyId(public_))
            }
            guard let accepted = TestResponder.accept(bytes, key: behaviour.key, transport: behaviour.transport, psks: psks) else {
                return end(SecureLinkClose.rejected, "", &state)
            }
            state.keys = accepted.keys
            toPhone.yield(.binary(accepted.message2))
            return
        }
        do {
            let frame = try YamuxFrame(decoding: state.keys!.receive.open(bytes))
            if frame.kind == .ping, !behaviour.answersPings { return }
            try state.mux.receive(frame)
        } catch {
            return end(SecureLinkClose.protocolError, "", &state)
        }
        for event in state.mux.takeEvents() {
            switch event {
            case let .opened(id):
                state.mux.accept(id)
            case let .data(id, data):
                state.requests[id, default: Data()].append(data)
                state.mux.consumed(id, data.count)
                answer(id, &state)
            case let .writable(id):
                push(id, &state)
            case let .reset(id):
                state.pending[id] = nil
            default:
                break
            }
        }
        flush(&state)
    }

    /// Runs once the whole request is here, going by its Content-Length.
    private func answer(_ id: UInt32, _ state: inout State) {
        guard let request = state.requests[id], let end = request.range(of: Data("\r\n\r\n".utf8)) else { return }
        let head = String(decoding: request[..<end.lowerBound], as: UTF8.self)
        let length = head.components(separatedBy: "\r\n").first { $0.hasPrefix("Content-Length: ") }.flatMap { Int($0.dropFirst(16)) } ?? 0
        guard request.count - end.upperBound >= length else { return }
        state.requests[id] = nil
        switch behaviour.respond(head) {
        case let .bytes(data):
            state.pending[id] = data
            push(id, &state)
        case let .open(data):
            _ = state.mux.write(id, data)
        case .none:
            break
        }
    }

    private func push(_ id: UInt32, _ state: inout State) {
        guard var rest = state.pending[id] else { return }
        while !rest.isEmpty {
            let taken = state.mux.write(id, rest)
            if taken == 0 { break }
            rest = Data(rest.dropFirst(taken))
        }
        state.pending[id] = rest.isEmpty ? nil : rest
        if rest.isEmpty { state.mux.finish(id) }
    }

    private func flush(_ state: inout State) {
        for frame in state.mux.takeFrames() {
            var record = try! state.keys!.send.seal(frame.encoded())
            if state.recordsSent == behaviour.tamperRecord { record[record.startIndex] ^= 1 }
            state.recordsSent += 1
            toPhone.yield(.binary(record))
        }
    }
}
