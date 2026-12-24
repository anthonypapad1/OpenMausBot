import CryptoKit
import XCTest
@testable import CompanionCore

/// The wire contract: companion/src/e2e/vectors/v1.json, the same file the computer's tests read. V8 is the relay's
/// host token, which a phone never sees.
final class SecureLinkVectorTests: XCTestCase {
    private func key(_ hex: String) throws -> P256.KeyAgreement.PrivateKey {
        try P256.KeyAgreement.PrivateKey(rawRepresentation: Data(hex: hex))
    }

    private func psk(_ name: String, _ v: JSONNode) -> Data {
        let token = ["device": "deviceToken", "pairing": "pairingToken", "other": "otherDeviceToken"][name]!
        return SecureLinkCredentials.psk(
            credentialHash: SecureLinkCredentials.credentialHash(v["inputs"][token].string), keyId: v["V1"]["keyId"].bytes
        )
    }

    private func phone(
        _ v: JSONNode, _ transport: SecureLinkTransport, _ name: String, observe: PhoneHandshake.Observer = { _, _ in }
    ) throws -> PhoneHandshake {
        try PhoneHandshake(
            remoteStatic: v["V1"]["transportPublic"].bytes,
            psk: psk(name, v),
            transport: transport,
            payload1: Data(v["inputs"]["payload1"].string.utf8),
            conn: v["inputs"]["connB64u"].string,
            ephemeral: key(v["inputs"]["phoneEphemeralPrivate"].string),
            observe: observe
        )
    }

    private func computer(
        _ v: JSONNode, _ transport: SecureLinkTransport, _ names: [String], _ message1: Data,
        observe: PhoneHandshake.Observer = { _, _ in }
    ) throws -> TestResponder.Accepted? {
        TestResponder.accept(
            message1, key: try key(v["inputs"]["transportPrivate"].string), transport: transport,
            psks: names.map { psk($0, v) }, ephemeral: try key(v["inputs"]["computerEphemeralPrivate"].string), observe: observe
        )
    }

    func testVectorsFileMatchesItsPinnedHash() throws {
        let pinned = try String(contentsOf: SecureLinkVectors.folder.appendingPathComponent("vectors/v1.sha256"), encoding: .utf8)
        let actual = Data(SHA256.hash(data: try SecureLinkVectors.file())).hex
        XCTAssertEqual(pinned.split(separator: " ").first.map(String.init), actual)
    }

    func testRelayAllowlistMatchesTheComputers() throws {
        let source = try String(contentsOf: SecureLinkVectors.folder.appendingPathComponent("descriptor.ts"), encoding: .utf8)
        XCTAssertTrue(source.contains("RELAY_HOST = /\(SecureLinkDescriptor.relayHostPattern)/;"))
        XCTAssertFalse(SecureLinkDescriptor.isRelayHost("relay1.openmausbot.com\n"))
    }

    func testV1Derivations() throws {
        let v = try SecureLinkVectors.load()
        let v1 = v["V1"]
        let transport = try key(v["inputs"]["transportPrivate"].string)
        XCTAssertEqual(transport.publicKey.x963Representation.hex, v1["transportPublic"].string)
        XCTAssertEqual(StrictBase64URL.encode(transport.publicKey.x963Representation), v1["transportPublicB64u"].string)
        XCTAssertEqual(SecureLinkCredentials.keyId(transport.publicKey.x963Representation).hex, v1["keyId"].string)
        XCTAssertEqual(v1["credentials"].list.count, 2)
        for credential in v1["credentials"].list {
            let hash = SecureLinkCredentials.credentialHash(credential["token"].string)
            XCTAssertEqual(hash.hex, credential["credHash"].string)
            XCTAssertEqual(SecureLinkCredentials.psk(credentialHash: hash, keyId: v1["keyId"].bytes).hex, credential["psk"].string)
            let admission = SecureLinkCredentials.admission(credentialHash: hash, hostId: v["inputs"]["hostId"].bytes)
            XCTAssertEqual(admission.hex, credential["adm"].string)
            XCTAssertEqual(StrictBase64URL.encode(admission), credential["admB64u"].string)
        }
        let phone = try key(v["inputs"]["phoneEphemeralPrivate"].string)
        XCTAssertEqual(try Noise.dh(phone, transport.publicKey).hex, v1["dh"]["es"].string)
        let computer = try Noise.publicKey(v1["computerEphemeralPublic"].bytes)
        XCTAssertEqual(try Noise.dh(phone, computer).hex, v1["dh"]["ee"].string)
        XCTAssertEqual(v1["points"].list.count, 7)
        for point in v1["points"].list {
            XCTAssertEqual((try? Noise.publicKey(point["hex"].bytes)) != nil, point["valid"].bool, point["name"].string)
        }
    }

    func testV2AndV3HandshakesMatchAtEveryStep() throws {
        let v = try SecureLinkVectors.load()
        for (name, transport) in [("V2", SecureLinkTransport.relay), ("V3", .direct)] {
            let vector = v[name]
            XCTAssertEqual(Noise.prologue(transport).hex, vector["prologue"].string)
            var phoneTrace: [[String?]] = []
            var computerTrace: [[String?]] = []
            let handshake = try phone(v, transport, vector["psk"].string) { phoneTrace.append(Self.row($0, $1)) }
            XCTAssertEqual(handshake.message1.hex, vector["message1"].string)
            let accepted = try XCTUnwrap(try computer(v, transport, ["other", vector["psk"].string], handshake.message1) {
                computerTrace.append(Self.row($0, $1))
            })
            XCTAssertEqual(accepted.candidate, 1)
            XCTAssertEqual(accepted.message2.hex, vector["message2"].string)
            let keys = try handshake.finish(accepted.message2) { phoneTrace.append(Self.row($0, $1)) }
            let expected = vector["trace"].list.map { step in
                [step["step"].string, step["h"].string, step["ck"].string, step["k"].exists ? step["k"].string : nil]
            }
            XCTAssertEqual(expected.count, 10)
            XCTAssertEqual(phoneTrace, expected)
            XCTAssertEqual(computerTrace, expected)
            XCTAssertEqual(keys.send.state.key?.hex, vector["kPc"].string)
            XCTAssertEqual(keys.receive.state.key?.hex, vector["kCp"].string)
            XCTAssertEqual(keys.handshakeHash.hex, vector["handshakeHash"].string)
        }
    }

    private static func row(_ step: String, _ state: SymmetricState) -> [String?] {
        [step, state.h.hex, state.ck.hex, state.cipher.key?.hex]
    }

    private func v2Session(_ v: JSONNode) throws -> (phone: SecureLinkKeys, computer: SecureLinkKeys) {
        let handshake = try phone(v, .relay, "device")
        let accepted = try XCTUnwrap(try computer(v, .relay, ["device"], handshake.message1))
        return (try handshake.finish(accepted.message2), accepted.keys)
    }

    func testV4Records() throws {
        let v = try SecureLinkVectors.load()
        var (phone, computer) = try v2Session(v)
        XCTAssertEqual(v["V4"]["records"].list.count, 8)
        for record in v["V4"]["records"].list {
            XCTAssertEqual(Noise.nonce(UInt64(record["n"].int)).hex, record["nonce"].string)
            if record["direction"].string == "pc" {
                XCTAssertEqual(phone.send.nonce, UInt64(record["n"].int))
                XCTAssertEqual(try phone.send.seal(record["frame"].bytes).hex, record["record"].string)
                XCTAssertEqual(try computer.receive.open(record["record"].bytes).hex, record["frame"].string)
            } else {
                XCTAssertEqual(try computer.send.seal(record["frame"].bytes).hex, record["record"].string)
                XCTAssertEqual(try phone.receive.open(record["record"].bytes).hex, record["frame"].string)
            }
        }
    }

    func testV5Frames() throws {
        let frames = try SecureLinkVectors.load()["V5"].list
        XCTAssertEqual(frames.count, 16)
        for vector in frames {
            let frame = try YamuxFrame(decoding: vector["hex"].bytes)
            XCTAssertEqual(
                [Int(frame.kind.rawValue), Int(frame.flags.rawValue), Int(frame.streamId), Int(frame.length)],
                ["type", "flags", "streamId", "length"].map { vector[$0].int },
                vector["name"].string
            )
            XCTAssertEqual(frame.encoded().hex, vector["hex"].string, vector["name"].string)
        }
    }

    func testV6HandshakesThatMustFail() throws {
        let v = try SecureLinkVectors.load()
        let cases = v["V6"]["handshake"].list
        XCTAssertEqual(cases.count, 16)
        for item in cases {
            let name = item["name"].string
            if item["side"].string == "computer" {
                let transport = try XCTUnwrap(SecureLinkTransport(rawValue: UInt8(item["transport"].int)))
                let names = item["candidates"].list.map(\.string)
                XCTAssertNil(try computer(v, transport, names, item["message1"].bytes), name)
            } else {
                let handshake = try phone(v, .relay, "device")
                XCTAssertThrowsError(try handshake.finish(item["message2"].bytes), name) { XCTAssertTrue($0 is NoiseFailure, name) }
            }
        }
    }

    func testV6RecordsThatMustFail() throws {
        let v = try SecureLinkVectors.load()
        let cases = v["V6"]["records"].list
        XCTAssertEqual(cases.count, 9)
        for item in cases {
            let keys = try v2Session(v)
            var receiver = item["receiver"].string == "computer" ? keys.computer.receive : keys.phone.receive
            let failedAt = item["records"].list.firstIndex { (try? receiver.open($0.bytes)) == nil }
            XCTAssertEqual(failedAt, item["failsAt"].int, item["name"].string)
        }
    }

    func testV6FramesThatMustFail() throws {
        let cases = try SecureLinkVectors.load()["V6"]["frames"].list
        XCTAssertEqual(cases.count, 14)
        for item in cases {
            XCTAssertThrowsError(try YamuxFrame(decoding: item["hex"].bytes), item["name"].string) {
                XCTAssertTrue($0 is YamuxFailure, item["name"].string)
            }
        }
    }

    func testV6SessionScripts() throws {
        let cases = try SecureLinkVectors.load()["V6"]["sessions"].list
        XCTAssertEqual(cases.count, 19)
        for item in cases {
            let name = item["name"].string
            var mux = SecureLinkMux(role: try XCTUnwrap(SecureLinkMux.Role(rawValue: item["role"].string)))
            var sent: [String] = []
            var errorAt: Int?
            for (index, step) in item["steps"].list.enumerated() where errorAt == nil {
                do {
                    try run(step, on: &mux, accepts: item["accept"].string != "never")
                } catch {
                    XCTAssertTrue(error is YamuxFailure, name)
                    errorAt = index
                }
                sent += mux.takeFrames().map { $0.encoded().hex }
            }
            if item["expect"]["errorAt"].exists {
                XCTAssertEqual(errorAt, item["expect"]["errorAt"].int, name)
            } else {
                XCTAssertNil(errorAt, name)
                XCTAssertEqual(sent, item["expect"]["sent"].list.map(\.string), name)
            }
        }
    }

    private func run(_ step: JSONNode, on mux: inout SecureLinkMux, accepts: Bool) throws {
        if step["open"].bool {
            _ = try mux.open()
        } else if step["consume"].exists {
            mux.consumed(UInt32(step["consume"]["stream"].int), step["consume"]["bytes"].int)
        } else {
            let header = step["in"]["header"].bytes
            let length = header.suffix(4).reduce(0) { $0 << 8 | Int($1) }
            let payload = step["in"]["fill"].exists
                ? Data(repeating: UInt8(step["in"]["fill"].int), count: length) : step["in"]["payload"].bytes
            try mux.receive(YamuxFrame(decoding: header + payload))
        }
        for case let .opened(id) in mux.takeEvents() where accepts { mux.accept(id) }
    }

    func testV7Descriptors() throws {
        let v7 = try SecureLinkVectors.load()["V7"]
        XCTAssertEqual(v7["valid"].list.count, 9)
        XCTAssertEqual(v7["invalid"].list.count, 26)
        for item in v7["valid"].list {
            let parsed = try SecureLinkDescriptor.parse(item["value"].string)
            let again = try JSONSerialization.jsonObject(with: JSONEncoder().encode(parsed)) as? NSDictionary
            XCTAssertEqual(again, item["parsed"].value as? NSDictionary, item["name"].string)
        }
        for item in v7["invalid"].list {
            XCTAssertThrowsError(try SecureLinkDescriptor.parse(item["value"].string), item["name"].string) { error in
                let update = error as? SecureLinkDescriptor.Rejection == .update
                XCTAssertEqual(update ? "update" : "reject", item["outcome"].string, item["name"].string)
            }
        }
    }
}
