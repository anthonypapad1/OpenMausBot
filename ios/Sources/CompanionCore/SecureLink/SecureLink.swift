// The encrypted connection to one computer: which route to dial, when to dial again, and when to stop for good.
// Wire spec: companion/src/e2e/README.md, sections 4 and 9 to 12.
import Foundation

/// Why the encrypted connection is down, each with the one line to show.
public enum SecureLinkFailure: Error, Equatable, Sendable, LocalizedError {
    /// The computer did not prove it holds the pinned key. Final.
    case unverified
    /// The computer removed this phone. Final.
    case removed
    /// The computer speaks a newer version. Final.
    case updateApp
    case asleep
    case offline
    case relayUnreachable
    case relayBusy
    case localOnly
    /// No direct route answered, and this computer has no relay.
    case unreachable
    /// The connection dropped with a request in flight.
    case interrupted

    /// Nothing is dialled again until the phone is paired again.
    public var isFinal: Bool { self == .unverified || self == .removed || self == .updateApp }

    public var errorDescription: String? {
        switch self {
        case .unverified: return "Couldn't verify your computer. Pair again from your computer's Settings."
        case .removed: return "This phone was removed from your computer. Pair again."
        case .updateApp: return "Update the Corso app to connect to this computer."
        case .asleep: return "Your computer is asleep or offline."
        case .offline: return "You're offline."
        case .relayUnreachable: return "Can't reach the relay right now. Trying again…"
        case .relayBusy: return "The relay is busy. Trying again…"
        case .localOnly: return "This phone is set to Wi-Fi and Tailscale only."
        case .unreachable: return "Can't reach your computer. Check that it's awake and on the same Wi-Fi as this phone."
        case .interrupted: return "Lost the connection."
        }
    }
}

public actor SecureLink {
    typealias Dialer = @Sendable (_ url: URL, _ subprotocol: String, _ limit: Duration) async throws -> SecureLinkSocket

    private enum RouteFailure: Error {
        case final(SecureLinkFailure)
        case relay(SecureLinkFailure, wait: Duration?)
        case direct(offline: Bool)
    }

    private enum Route: Sendable { case direct, relay }
    private typealias Opened = (session: SecureLinkSession, route: Route)

    /// How long the direct routes get before the relay is tried beside them.
    private static let relayHeadStart: Duration = .seconds(1)
    /// A session that lived this long clears the backoff.
    private static let settledAfter: Duration = .seconds(30)
    private static let longestBackoff = 60.0
    /// A request waits out a backoff this short; a longer one fails at once with the last reason.
    private static let shortWait: Duration = .seconds(3)
    private static let rateLimitWait: Duration = .seconds(30)
    private static let busyShownAfter: Duration = .seconds(30)
    private static let longestNodeWait: Duration = .seconds(15)
    private static let firstRelayProbe: Duration = .seconds(60)
    private static let longestRelayProbe: Duration = .seconds(900)

    private let credentialHash: Data
    private let app: String
    private let timers: SecureLinkTimers
    private let dialer: Dialer
    private nonisolated let pin: Locked<SecureLinkPin>

    private var final: SecureLinkFailure?
    private var current: SecureLinkSession?
    private var dialing: Task<SecureLinkSession, Error>?
    private var lastFailure = SecureLinkFailure.unreachable
    private var failures = 0
    private var notBefore = ContinuousClock.now
    /// The relay asked for this wait, so a network change does not cut it short.
    private var relayAsked = false
    private var busySince: ContinuousClock.Instant?
    private var nextRelayProbe = ContinuousClock.now
    private var relayProbeGap = SecureLink.firstRelayProbe

    init(
        credential: String,
        pin: SecureLinkPin,
        app: String = SecureLink.appName,
        timers: SecureLinkTimers = SecureLinkTimers(),
        dialer: @escaping Dialer = { try await SecureLinkWebSocket.dial($0, subprotocol: $1, within: $2) }
    ) {
        credentialHash = SecureLinkCredentials.credentialHash(credential)
        self.pin = Locked(pin)
        self.app = app
        self.timers = timers
        self.dialer = dialer
    }

    static var appName: String {
        "ios/\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0")"
    }

    // MARK: - For the app

    /// Set once the connection has stopped for good.
    public var finalFailure: SecureLinkFailure? { final }

    /// The phone moved to another network, or came back to the foreground: check the session, and dial now rather
    /// than when the backoff ends.
    public func networkChanged() async {
        if !relayAsked {
            failures = 0
            notBefore = .now
        }
        await current?.probe()
    }

    /// A planned close. The next request dials again.
    public func disconnect() async {
        dialing?.cancel()
        let session = current
        current = nil
        await session?.shutdown()
    }

    // MARK: - For the transport

    nonisolated func update(_ latest: SecureLinkPin) {
        pin.withLock { $0 = latest }
    }

    func session() async throws -> SecureLinkSession {
        if pin.withLock({ $0.mismatched }), final == nil {
            final = .unverified
            await disconnect()
        }
        if let final { throw final }
        if let current, await current.isUsable { return current }
        if let dialing { return try await dialing.value }
        let wait = ContinuousClock.now.duration(to: notBefore)
        if wait > Self.shortWait { throw lastFailure }
        let task = Task { () throws -> SecureLinkSession in
            defer { dialing = nil }
            if wait > .zero { try await Task.sleep(for: wait) }
            return try await connect()
        }
        dialing = task
        return try await task.value
    }

    /// The reason to show for a request that failed on `session`.
    func failure(for error: Error, on session: SecureLinkSession?) async -> Error {
        if let final { return final }
        guard let session else { return error }
        if await session.removed { return SecureLinkFailure.removed }
        return error is SecureLinkClosed ? SecureLinkFailure.interrupted : error
    }

    // MARK: - Dialling

    private func connect() async throws -> SecureLinkSession {
        do {
            let opened = try await race()
            guard !Task.isCancelled else {
                await opened.session.shutdown()
                throw CancellationError()
            }
            current = opened.session
            busySince = nil
            relayAsked = false
            relayProbeGap = Self.firstRelayProbe
            nextRelayProbe = .now
            let started = ContinuousClock.now
            Task { await self.watch(opened, since: started) }
            return opened.session
        } catch let failure as SecureLinkFailure {
            if failure.isFinal { final = failure }
            lastFailure = failure
            throw failure
        }
    }

    private func watch(_ opened: Opened, since started: ContinuousClock.Instant) async {
        let closed = await opened.session.waitUntilClosed()
        let removed = await opened.session.removed
        if current === opened.session { current = nil }
        if removed || (closed.code == SecureLinkClose.rejected && opened.route == .direct) {
            final = .removed
        } else if closed.code != SecureLinkClose.protocolError, started.duration(to: .now) >= Self.settledAfter {
            failures = 0
            notBefore = .now
        } else if closed.code != SecureLinkClose.normal {
            lastFailure = .interrupted
            backOff(atLeast: nil)
        }
    }

    private func backOff(atLeast floor: Duration?) {
        failures += 1
        let seconds = min(pow(2, Double(min(failures, 10) - 1)), Self.longestBackoff) * Double.random(in: 0.8...1.2)
        relayAsked = floor != nil
        notBefore = .now + max(.seconds(seconds), floor ?? .zero)
    }

    /// The direct routes together, and the relay beside them after a head start. The first session wins; a final
    /// failure on any route ends the attempt.
    private func race() async throws -> Opened {
        let pin = self.pin.withLock { $0 }
        let directs = pin.directOrigins.compactMap { URL(string: $0 + "/v1/e2e") }
        let hasRelay = pin.hostId != nil && !pin.relays.isEmpty
        let restricted = pin.routes == .local

        var outcome = await attempt(pin, directs: directs, relay: hasRelay && !restricted)
        if outcome.opened == nil, outcome.final == nil, hasRelay, restricted, nextRelayProbe <= .now {
            nextRelayProbe = .now + relayProbeGap
            relayProbeGap = min(relayProbeGap * 2, Self.longestRelayProbe)
            let probe = await attempt(pin, directs: [], relay: true)
            outcome.opened = probe.opened
            outcome.final = probe.final
        }
        if let opened = outcome.opened { return opened }
        try Task.checkCancellation()
        if let final = outcome.final { throw final }

        backOff(atLeast: outcome.wait)
        if outcome.offline { throw SecureLinkFailure.offline }
        if restricted { throw SecureLinkFailure.localOnly }
        guard let relay = outcome.relay else { throw SecureLinkFailure.unreachable }
        guard relay == .relayBusy else {
            busySince = nil
            throw relay
        }
        let since = busySince ?? .now
        busySince = since
        throw since.duration(to: .now) > Self.busyShownAfter ? relay : SecureLinkFailure.relayUnreachable
    }

    private struct Outcome {
        var opened: Opened?
        var final: SecureLinkFailure?
        var relay: SecureLinkFailure?
        var wait: Duration?
        var offline = true
    }

    private func attempt(_ pin: SecureLinkPin, directs: [URL], relay: Bool) async -> Outcome {
        await withTaskGroup(of: Result<Opened, Error>.self) { group in
            for url in directs {
                group.addTask { await Self.result { (try await self.dialDirect(url, pin), .direct) } }
            }
            if relay {
                group.addTask {
                    await Self.result {
                        if !directs.isEmpty { try await Task.sleep(for: Self.relayHeadStart) }
                        return (try await self.dialRelays(pin), .relay)
                    }
                }
            }
            var outcome = Outcome()
            if directs.isEmpty, !relay { outcome.offline = false }
            for await result in group {
                switch result {
                case let .success(opened):
                    if outcome.opened == nil, outcome.final == nil {
                        outcome.opened = opened
                    } else {
                        await opened.session.shutdown()
                    }
                    group.cancelAll()
                case let .failure(RouteFailure.final(failure)):
                    if outcome.opened == nil { outcome.final = outcome.final ?? failure }
                    group.cancelAll()
                case let .failure(RouteFailure.relay(failure, wait)):
                    if failure != .offline { outcome.offline = false }
                    outcome.relay = failure
                    outcome.wait = wait
                case let .failure(RouteFailure.direct(offline)):
                    if !offline { outcome.offline = false }
                case .failure:
                    outcome.offline = false
                }
            }
            return outcome
        }
    }

    private static func result(_ work: () async throws -> Opened) async -> Result<Opened, Error> {
        do { return .success(try await work()) } catch { return .failure(error) }
    }

    private func dialDirect(_ url: URL, _ pin: SecureLinkPin) async throws -> SecureLinkSession {
        do {
            let socket = try await dialer(url, SecureLinkWebSocket.directProtocol, timers.directAttempt)
            return try await handshake(socket, .direct, pin)
        } catch is NoiseFailure {
            throw RouteFailure.final(.unverified)
        } catch let closed as SecureLinkClosed where closed.code == SecureLinkClose.rejected {
            throw RouteFailure.final(.removed)
        } catch {
            throw RouteFailure.direct(offline: Self.isOffline(error))
        }
    }

    private func dialRelays(_ pin: SecureLinkPin) async throws -> SecureLinkSession {
        var allAbsent = true
        var allOffline = true
        for node in pin.relays {
            var retried = false
            while true {
                try Task.checkCancellation()
                do {
                    return try await dialRelay(node, pin)
                } catch is NoiseFailure {
                    throw RouteFailure.final(.unverified)
                } catch let closed as SecureLinkClosed {
                    allOffline = false
                    switch closed.code {
                    case RelayClose.absent:
                        break
                    case RelayClose.noDataSocket where !retried:
                        retried = true
                        continue
                    case RelayClose.limited:
                        throw RouteFailure.relay(.relayBusy, wait: Self.rateLimitWait)
                    case RelayClose.restarting:
                        allAbsent = false
                        let wait = Self.retryDelay(closed.reason)
                        guard node != pin.relays.last else { throw RouteFailure.relay(.relayBusy, wait: wait) }
                        try await Task.sleep(for: min(wait, Self.longestNodeWait))
                    case RelayClose.malformed, RelayClose.noDataSocket, SecureLinkClose.rejected:
                        // Without GoAway(3) the relay may have written the 4001 itself.
                        throw RouteFailure.relay(.relayUnreachable, wait: nil)
                    default:
                        allAbsent = false
                    }
                } catch {
                    allAbsent = false
                    if !Self.isOffline(error) { allOffline = false }
                }
                break
            }
        }
        throw RouteFailure.relay(allOffline ? .offline : allAbsent ? .asleep : .relayUnreachable, wait: nil)
    }

    private enum RelayClose {
        static let malformed = 4400
        static let absent = 4404
        static let noDataSocket = 4408
        static let limited = 4429
        static let restarting = 4503
    }

    private struct PhoneHello: Encodable {
        var t = "phone"
        var v = 1
        let hid: String
        let adm: String
    }

    private struct RelayMessage: Decodable { let t: String }
    private struct RelayWait: Decodable { let retryInMs: Int }

    private func dialRelay(_ node: String, _ pin: SecureLinkPin) async throws -> SecureLinkSession {
        guard SecureLinkDescriptor.isRelayHost(node), let url = URL(string: "wss://\(node)/v1/phone"),
              let hid = pin.hostId, let hostId = StrictBase64URL.decode(hid)
        else { throw URLError(.badURL) }
        let admission = SecureLinkCredentials.admission(credentialHash: credentialHash, hostId: hostId)
        let hello = try JSONEncoder().encode(PhoneHello(hid: hid, adm: StrictBase64URL.encode(admission)))
        let started = ContinuousClock.now
        let socket = try await dialer(url, SecureLinkWebSocket.relayProtocol, timers.relayAttempt)
        socket.send(.text(String(decoding: hello, as: UTF8.self))) {}
        let left = timers.relayAttempt - started.duration(to: .now)
        let answer = try await SecureLinkSession.withDeadline(left, socket: socket) { try await socket.receive() }
        guard case let .text(text) = answer,
              (try? JSONDecoder().decode(RelayMessage.self, from: Data(text.utf8)))?.t == "ready"
        else {
            socket.close(SecureLinkClose.normal)
            throw SecureLinkClosed(code: RelayClose.malformed)
        }
        return try await handshake(socket, .relay, pin)
    }

    private func handshake(_ socket: SecureLinkSocket, _ transport: SecureLinkTransport, _ pin: SecureLinkPin) async throws -> SecureLinkSession {
        let key = pin.transportKey
        return try await SecureLinkSession.open(
            socket: socket,
            transport: transport,
            remoteStatic: key,
            psk: SecureLinkCredentials.psk(credentialHash: credentialHash, keyId: SecureLinkCredentials.keyId(key)),
            app: app,
            timers: timers
        )
    }

    private static func retryDelay(_ reason: String) -> Duration {
        let asked = (try? JSONDecoder().decode(RelayWait.self, from: Data(reason.utf8)))?.retryInMs ?? 1_000
        let bounded = min(max(asked, 0), 60_000)
        return .milliseconds(bounded) + .milliseconds(Int.random(in: 0...1_000))
    }

    private static func isOffline(_ error: Error) -> Bool {
        let code = (error as? URLError)?.code
        return code == .notConnectedToInternet || code == .dataNotAllowed || code == .internationalRoamingOff
    }
}
