import XCTest
@testable import CompanionCore

final class SecureLinkTests: XCTestCase {
    /// Hands out the next computer for each address, and records what was dialled.
    private final class Network: @unchecked Sendable {
        private struct State {
            var dialled: [String] = []
            var computers: [TestComputer] = []
        }

        private let state = Locked(State())
        private let answer: @Sendable (URL, Int) throws -> TestComputer.Behaviour

        init(_ answer: @escaping @Sendable (URL, Int) throws -> TestComputer.Behaviour) { self.answer = answer }

        var dialled: [String] { state.withLock { $0.dialled } }
        var last: TestComputer { state.withLock { $0.computers.last! } }

        func pool(_ timers: SecureLinkTimers = SecureLinkTimers()) -> SecureLinkPool {
            SecureLinkPool { credential, pin in
                SecureLink(credential: credential, pin: pin, app: "test/1", timers: timers) { url, _, _ in
                    let count = self.state.withLock { state in
                        state.dialled.append(url.absoluteString)
                        return state.dialled.count
                    }
                    let computer = TestComputer(try self.answer(url, count))
                    self.state.withLock { $0.computers.append(computer) }
                    return computer
                }
            }
        }
    }

    private static let bothRelays = ["relay1.openmausbot.com", "relay2.openmausbot.com"]

    private func connection(_ pin: SecureLinkPin) -> Connection {
        var connection = Connection(name: "Mac", host: "192.168.1.2", port: 8810)
        connection.secureLink = pin
        return connection
    }

    private func request(_ connection: Connection, _ path: String, body: Data? = nil, timeout: TimeInterval = 20) throws -> URLRequest {
        var request = URLRequest(url: try XCTUnwrap(URL(string: path, relativeTo: connection.baseURL)))
        request.httpMethod = body == nil ? "GET" : "POST"
        request.httpBody = body
        request.timeoutInterval = timeout
        request.setValue("Bearer \(TestComputer.token)", forHTTPHeaderField: "Authorization")
        return request
    }

    private func failure(_ session: URLSession, _ request: URLRequest) async -> Error? {
        do {
            _ = try await session.data(for: request)
            return nil
        } catch { return error }
    }

    private func line(_ error: Error?) -> String? { error.map { ($0 as NSError).localizedDescription } }

    private func eventually(_ check: () async -> Bool) async throws -> Bool {
        for _ in 0..<200 {
            if await check() { return true }
            try await Task.sleep(for: .milliseconds(10))
        }
        return false
    }

    // MARK: - Requests

    func testARequestTravelsInsideTheSessionWithItsToken() async throws {
        let heads = Locked<[String]>([])
        let network = Network { _, _ in
            TestComputer.Behaviour(respond: { head in
                heads.withLock { $0.append(head) }
                return .bytes(TestComputer.ok)
            })
        }
        let connection = connection(try TestComputer.pin())
        let session = try XCTUnwrap(network.pool().session(for: connection, credential: TestComputer.token))
        for _ in 0..<2 {
            let (data, response) = try await session.data(for: request(connection, "/api/health?x=1"))
            XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
            XCTAssertEqual(String(decoding: data, as: UTF8.self), #"{"ok":true}"#)
        }
        XCTAssertEqual(network.dialled, ["ws://192.168.1.2:8810/v1/e2e"])
        let head = try XCTUnwrap(heads.withLock { $0.first })
        XCTAssertTrue(head.hasPrefix("GET /api/health?x=1 HTTP/1.1\r\n"))
        XCTAssertTrue(head.contains("Authorization: Bearer omb_test"))
        XCTAssertFalse(head.contains("X-Secure-Link-Id"))
    }

    func testBodiesLargerThanEveryWindowGoBothWays() async throws {
        let big = Data((0..<(5 * 1024 * 1024)).map { UInt8(truncatingIfNeeded: $0 % 251) })
        let network = Network { _, _ in
            TestComputer.Behaviour(respond: { _ in
                .bytes(Data("HTTP/1.1 200 OK\r\nContent-Length: \(big.count)\r\n\r\n".utf8) + big)
            })
        }
        let connection = connection(try TestComputer.pin())
        let session = try XCTUnwrap(network.pool().session(for: connection, credential: TestComputer.token))
        let (data, _) = try await session.data(for: request(connection, "/x", body: big))
        XCTAssertTrue(data == big)
    }

    func testAnEventStreamDeliversAsItGoesAndCancellingResetsIt() async throws {
        let network = Network { _, _ in
            TestComputer.Behaviour(respond: { _ in
                .open(Data("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\ndata: {\"kind\":\"hello\",\"cursor\":\"a:1\"}\n\n".utf8))
            })
        }
        let connection = connection(try TestComputer.pin())
        let session = try XCTUnwrap(network.pool().session(for: connection, credential: TestComputer.token))
        for try await frame in eventStream(request: try request(connection, "/api/events"), session: session) {
            guard case let .hello(cursor, _) = frame.frame else { return XCTFail("not a hello") }
            XCTAssertEqual(cursor, "a:1")
            break
        }
        let released = try await eventually { network.last.openStreams() == 0 }
        XCTAssertTrue(released)
    }

    func testMoreRequestsThanStreamSlotsAllFinish() async throws {
        let network = Network { _, _ in TestComputer.Behaviour() }
        let connection = connection(try TestComputer.pin())
        let session = try XCTUnwrap(network.pool().session(for: connection, credential: TestComputer.token))
        let url = try request(connection, "/x")
        let finished = try await withThrowingTaskGroup(of: Int.self) { group in
            for _ in 0..<150 { group.addTask { try await session.data(for: url).0.count } }
            return try await group.reduce(0) { $0 + ($1 == 11 ? 1 : 0) }
        }
        XCTAssertEqual(finished, 150)
        XCTAssertEqual(network.dialled.count, 1)
    }

    func testASilentComputerTimesOut() async throws {
        let network = Network { _, _ in TestComputer.Behaviour(respond: { _ in .none }) }
        let connection = connection(try TestComputer.pin())
        let session = try XCTUnwrap(network.pool().session(for: connection, credential: TestComputer.token))
        let error = await failure(session, try request(connection, "/x", timeout: 0.4))
        XCTAssertEqual((error as? URLError)?.code, .timedOut)
    }

    // MARK: - Never in the clear

    func testAPinnedConnectionHasNoPlainWayOut() async throws {
        let connection = connection(try TestComputer.pin())
        XCTAssertEqual(connection.baseURL?.scheme, "https")
        XCTAssertTrue(connection.baseURL?.host?.hasSuffix(".e2e.invalid") == true)
        XCTAssertEqual(connection.dialing("192.168.1.9").baseURL, connection.baseURL)

        let client = CompanionClient(connection: connection, token: "omb_plain_check")
        XCTAssertFalse(client.session === URLSession.shared)
        XCTAssertTrue(client.liveSession === client.session)
        let error = await failure(client.session, URLRequest(url: try XCTUnwrap(URL(string: "http://127.0.0.1:1/"))))
        XCTAssertEqual((error as? URLError)?.code, .unsupportedURL)
        await SecureLinkPool.shared.forget(connection, credential: "omb_plain_check")
    }

    func testThePinOutlivesEveryNetworkResponse() throws {
        var connection = connection(try TestComputer.pin(relays: Self.bothRelays))
        func metadata(_ e2e: String) throws -> CompanionConnectionMetadata {
            try JSONDecoder().decode(CompanionConnectionMetadata.self, from: Data(
                #"{"serverName":"Mac","endpoints":[{"url":"http://10.0.0.9:8810","kind":"lan","priority":0}]\#(e2e)}"#.utf8
            ))
        }
        let key = try XCTUnwrap(connection.secureLink?.key)
        connection.reconcile(try metadata(""))
        XCTAssertEqual(connection.secureLink?.key, key)
        connection.reconcile(try metadata(#","e2e":{"v":2}"#))
        XCTAssertEqual(connection.secureLink?.key, key)
        connection.reconcile(try metadata(#","e2e":{"v":1,"k":"\#(key)","routes":"local"}"#))
        XCTAssertEqual(connection.secureLink?.routes, .local)
        XCTAssertEqual(connection.secureLink?.directOrigins, ["ws://10.0.0.9:8810"])
        XCTAssertEqual(connection.secureLink?.mismatched, false)

        let other = try SecureLinkVectors.load()["V1"]["transportPublicB64u"].string
        connection.reconcile(try metadata(#","e2e":{"v":1,"k":"\#(other)"}"#))
        XCTAssertEqual(connection.secureLink?.key, key)
        XCTAssertEqual(connection.secureLink?.mismatched, true)
        let saved = try JSONDecoder().decode(Connection.self, from: JSONEncoder().encode(connection))
        XCTAssertEqual(saved.secureLink, connection.secureLink)

        var older = Connection(name: "Mac", host: "10.0.0.9", port: 8810)
        older.reconcile(try metadata(#","e2e":{"v":1,"k":"\#(other)"}"#))
        XCTAssertNil(older.secureLink)
        XCTAssertTrue(older.adoptSecureLink(from: try metadata(#","e2e":{"v":1,"k":"\#(other)"}"#)))
        XCTAssertFalse(older.adoptSecureLink(from: try metadata(#","e2e":{"v":1,"k":"\#(key)"}"#)))
        XCTAssertEqual(older.secureLink?.key, other)
    }

    func testAMismatchedPinIsNotDialled() async throws {
        let network = Network { _, _ in TestComputer.Behaviour() }
        var pin = try TestComputer.pin()
        let other = try SecureLinkVectors.load()["V1"]["transportPublicB64u"].string
        pin.update(try JSONDecoder().decode(SecureLinkDescriptor.self, from: Data(#"{"v":1,"k":"\#(other)"}"#.utf8)), endpoints: [])
        let connection = connection(pin)
        let session = try XCTUnwrap(network.pool().session(for: connection, credential: TestComputer.token))
        let error = await failure(session, try request(connection, "/x"))
        XCTAssertEqual(line(error), SecureLinkFailure.unverified.errorDescription)
        XCTAssertEqual(network.dialled, [])
    }

    func testInvites() throws {
        let v7 = try SecureLinkVectors.load()["V7"]
        let token = "token=omb_pair_" + String(repeating: "a", count: 43)
        func link(_ e2e: String, _ credential: String) throws -> URL {
            try XCTUnwrap(URL(string: "openmausbot://pair?address=192.168.1.2:8810&\(credential)&e2e=\(e2e)"))
        }
        let good = v7["valid"].list[0]["value"].string
        let invite = try XCTUnwrap(PairingInvite.parse(try link(good, token)))
        XCTAssertEqual(invite.connection.secureLink?.relays, Self.bothRelays)
        XCTAssertEqual(invite.connection.secureLink?.directOrigins, ["ws://192.168.1.2:8810"])
        XCTAssertNil(PairingInvite.parse(try link(good, "code=123456")))
        for item in v7["invalid"].list {
            let value = try XCTUnwrap(item["value"].string.addingPercentEncoding(withAllowedCharacters: .alphanumerics))
            let url = try link(value, token)
            XCTAssertNil(PairingInvite.parse(url), item["name"].string)
            XCTAssertEqual(PairingInvite.needsNewerApp(url), item["outcome"].string == "update", item["name"].string)
        }
    }

    // MARK: - Stopping, and trying again

    func testAComputerWithAnotherKeyIsAHardStop() async throws {
        let connection = connection(try TestComputer.pin())
        // Knows the pinned public key, as a relay does, but not its private half.
        let impostor = SecureLinkPool { credential, pin in
            SecureLink(credential: credential, pin: pin) { _, _, _ in Impostor() }
        }
        let session = try XCTUnwrap(impostor.session(for: connection, credential: TestComputer.token))
        for _ in 0..<2 {
            let error = await failure(session, try request(connection, "/x"))
            XCTAssertEqual(line(error), SecureLinkFailure.unverified.errorDescription)
        }
        let link = try XCTUnwrap(impostor.link(for: connection, credential: TestComputer.token))
        let final = await link.finalFailure
        XCTAssertEqual(final, .unverified)
        XCTAssertEqual(Impostor.count.withLock { $0 }, 1)
    }

    private final class Impostor: SecureLinkSocket, @unchecked Sendable {
        static let count = Locked(0)
        init() { Self.count.withLock { $0 += 1 } }
        func send(_: SecureLinkMessage, sent: @escaping @Sendable () -> Void) { sent() }
        func receive() async throws -> SecureLinkMessage {
            .binary(TestComputer.key.publicKey.x963Representation + Data(repeating: 9, count: 54))
        }
        func close(_: Int) {}
    }

    func testRejectedOnADirectRouteMeansRemovedAndIsFinal() async throws {
        let network = Network { _, _ in TestComputer.Behaviour(tokens: ["omb_someone_else"]) }
        let connection = connection(try TestComputer.pin())
        let session = try XCTUnwrap(network.pool().session(for: connection, credential: TestComputer.token))
        for _ in 0..<2 {
            let error = await failure(session, try request(connection, "/x"))
            XCTAssertEqual(error.flatMap(SecureLinkFailure.apiError)?.isUnauthorized, true)
        }
        XCTAssertEqual(network.dialled.count, 1)
    }

    func testRejectedThroughTheRelayIsNotTakenAsRemoved() async throws {
        let network = Network { _, _ in TestComputer.Behaviour(transport: .relay, tokens: ["omb_someone_else"], relayAnswer: .ready) }
        let pool = network.pool()
        let connection = connection(try TestComputer.pin(relays: Self.bothRelays, direct: []))
        let session = try XCTUnwrap(pool.session(for: connection, credential: TestComputer.token))
        let error = await failure(session, try request(connection, "/x"))
        XCTAssertEqual(line(error), SecureLinkFailure.relayUnreachable.errorDescription)
        let final = await pool.link(for: connection, credential: TestComputer.token)?.finalFailure
        XCTAssertNil(final)
    }

    func testRemovalInsideTheSessionIsFinal() async throws {
        let network = Network { _, _ in TestComputer.Behaviour(transport: .relay, relayAnswer: .ready, respond: { _ in .none }) }
        let connection = connection(try TestComputer.pin(relays: Self.bothRelays, direct: []))
        let session = try XCTUnwrap(network.pool().session(for: connection, credential: TestComputer.token))
        let url = try request(connection, "/x")
        async let pending = failure(session, url)
        let waiting = try await eventually { !network.dialled.isEmpty && network.last.openStreams() == 1 }
        XCTAssertTrue(waiting)
        network.last.remove()
        let error = await pending
        XCTAssertEqual(line(error), SecureLinkFailure.removed.errorDescription)
        let again = await failure(session, url)
        XCTAssertEqual(line(again), SecureLinkFailure.removed.errorDescription)
        XCTAssertEqual(network.dialled.count, 1)
    }

    func testATamperedRecordEndsTheSessionAndTheNextRequestDialsAgain() async throws {
        let network = Network { _, count in TestComputer.Behaviour(tamperRecord: count == 1 ? 1 : nil) }
        let connection = connection(try TestComputer.pin())
        let session = try XCTUnwrap(network.pool().session(for: connection, credential: TestComputer.token))
        let error = await failure(session, try request(connection, "/x"))
        XCTAssertEqual(line(error), SecureLinkFailure.interrupted.errorDescription)
        XCTAssertEqual(network.last.phoneClosedWith, SecureLinkClose.protocolError)
        let (data, _) = try await session.data(for: request(connection, "/x"))
        XCTAssertEqual(data.count, 11)
        XCTAssertEqual(network.dialled.count, 2)
    }

    func testAnUnansweredPingClosesTheSession() async throws {
        let network = Network { _, _ in TestComputer.Behaviour(answersPings: false, respond: { _ in .none }) }
        let timers = SecureLinkTimers(pingInterval: .milliseconds(50), pingTimeout: .milliseconds(50))
        let connection = connection(try TestComputer.pin())
        let session = try XCTUnwrap(network.pool(timers).session(for: connection, credential: TestComputer.token))
        let error = await failure(session, try request(connection, "/x"))
        XCTAssertEqual(line(error), SecureLinkFailure.interrupted.errorDescription)
        XCTAssertEqual(network.last.phoneClosedWith, SecureLinkClose.goingAway)
    }

    // MARK: - Relay

    private func relayOutcome(_ answers: [TestComputer.RelayAnswer]) async throws -> (dialled: [String], line: String?, hello: String?) {
        let network = Network { _, count in
            TestComputer.Behaviour(transport: .relay, relayAnswer: answers[min(count, answers.count) - 1])
        }
        let connection = connection(try TestComputer.pin(relays: Self.bothRelays, direct: []))
        let session = try XCTUnwrap(network.pool().session(for: connection, credential: TestComputer.token))
        let error = await failure(session, try request(connection, "/x"))
        return (network.dialled.map { String($0.dropFirst(6).prefix(6)) }, line(error), network.last.hello)
    }

    func testRelayCloseCodes() async throws {
        let asleep = try await relayOutcome([.close(4404, "")])
        XCTAssertEqual(asleep.dialled, ["relay1", "relay2"])
        XCTAssertEqual(asleep.line, SecureLinkFailure.asleep.errorDescription)

        let second = try await relayOutcome([.close(4404, ""), .ready])
        XCTAssertEqual(second.dialled, ["relay1", "relay2"])
        XCTAssertNil(second.line)

        let slow = try await relayOutcome([.close(4408, "")])
        XCTAssertEqual(slow.dialled, ["relay1", "relay1"])

        let limited = try await relayOutcome([.close(4429, "")])
        XCTAssertEqual(limited.dialled, ["relay1"])

        let restarting = try await relayOutcome([.close(4503, #"{"retryInMs":1}"#), .ready])
        XCTAssertEqual(restarting.dialled, ["relay1", "relay2"])
        XCTAssertNil(restarting.line)
    }

    func testTheRelayHelloCarriesTheHostIdAndAdmission() async throws {
        let outcome = try await relayOutcome([.ready])
        XCTAssertNil(outcome.line)
        let hello = try JSONSerialization.jsonObject(with: Data(try XCTUnwrap(outcome.hello).utf8)) as? NSDictionary
        let admission = SecureLinkCredentials.admission(
            credentialHash: SecureLinkCredentials.credentialHash(TestComputer.token), hostId: TestComputer.hostId
        )
        XCTAssertEqual(hello, [
            "t": "phone", "v": 1, "hid": StrictBase64URL.encode(TestComputer.hostId), "adm": StrictBase64URL.encode(admission),
        ])
    }

    func testARateLimitIsWaitedOutEvenAfterANetworkChange() async throws {
        let network = Network { _, _ in TestComputer.Behaviour(transport: .relay, relayAnswer: .close(4429, "")) }
        let pool = network.pool()
        let connection = connection(try TestComputer.pin(relays: Self.bothRelays, direct: []))
        let session = try XCTUnwrap(pool.session(for: connection, credential: TestComputer.token))
        _ = await failure(session, try request(connection, "/x"))
        await pool.networkChanged()
        _ = await failure(session, try request(connection, "/x"))
        XCTAssertEqual(network.dialled.count, 1)
    }

    func testARestrictedPhoneProbesTheRelayOnceAndSaysWhy() async throws {
        let network = Network { url, _ in
            if url.scheme == "ws" { throw URLError(.cannotConnectToHost) }
            return TestComputer.Behaviour(transport: .relay, relayAnswer: .close(4404, ""))
        }
        let connection = connection(try TestComputer.pin(relays: ["relay1.openmausbot.com"], routes: "local"))
        let session = try XCTUnwrap(network.pool().session(for: connection, credential: TestComputer.token))
        for _ in 0..<2 {
            let error = await failure(session, try request(connection, "/x"))
            XCTAssertEqual(line(error), SecureLinkFailure.localOnly.errorDescription)
        }
        XCTAssertEqual(network.dialled.filter { $0.hasPrefix("wss") }.count, 1)
        XCTAssertEqual(network.dialled.filter { $0.hasPrefix("ws:") }.count, 2)
    }
}
