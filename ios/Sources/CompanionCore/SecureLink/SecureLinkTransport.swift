// The seam to the rest of the app: a URLSession whose every request travels inside a SecureLink. The client and
// both event streams already take a URLSession, so they run over either kind unchanged.
import Foundation

/// One link, and one URLSession over it, per computer and credential.
public final class SecureLinkPool: @unchecked Sendable {
    public static let shared = SecureLinkPool()

    private struct Key: Hashable {
        let credentialHash: Data
        let transportKey: String
    }

    private struct Entry {
        let id: String
        let link: SecureLink
        let session: URLSession
    }

    private let entries = Locked<[Key: Entry]>([:])
    private let makeLink: @Sendable (String, SecureLinkPin) -> SecureLink

    init(makeLink: @escaping @Sendable (String, SecureLinkPin) -> SecureLink = { SecureLink(credential: $0, pin: $1) }) {
        self.makeLink = makeLink
    }

    /// Nil when the connection holds no pinned key; then the plain session is the right one.
    func session(for connection: Connection, credential: String) -> URLSession? {
        entry(for: connection, credential: credential)?.session
    }

    public func link(for connection: Connection, credential: String) -> SecureLink? {
        entry(for: connection, credential: credential)?.link
    }

    /// The app came to the foreground, or the network path changed.
    public func networkChanged() async {
        for link in links { await link.networkChanged() }
    }

    /// The app is about to be suspended. Links dial again on their next request.
    public func disconnect() async {
        for link in links { await link.disconnect() }
    }

    /// The pairing was removed from this phone.
    public func forget(_ connection: Connection, credential: String) async {
        guard let pin = connection.secureLink else { return }
        guard let entry = entries.withLock({ $0.removeValue(forKey: Self.key(pin, credential)) }) else { return }
        SecureLinkURLProtocol.links.withLock { $0[entry.id] = nil }
        entry.session.invalidateAndCancel()
        await entry.link.disconnect()
    }

    private var links: [SecureLink] { entries.withLock { $0.values.map(\.link) } }

    private static func key(_ pin: SecureLinkPin, _ credential: String) -> Key {
        Key(credentialHash: SecureLinkCredentials.credentialHash(credential), transportKey: pin.key)
    }

    private func entry(for connection: Connection, credential: String) -> Entry? {
        guard let pin = connection.secureLink else { return nil }
        return entries.withLock { entries in
            let key = Self.key(pin, credential)
            if let known = entries[key] {
                known.link.update(pin)
                return known
            }
            let link = makeLink(credential, pin)
            let id = UUID().uuidString
            SecureLinkURLProtocol.links.withLock { $0[id] = link }
            let entry = Entry(id: id, link: link, session: SecureLinkURLProtocol.session(id))
            entries[key] = entry
            return entry
        }
    }
}

extension CompanionClient {
    /// The link finds its own way to the computer, so there are no plain routes to probe first.
    static func pairThroughSecureLink(
        connection: Connection,
        credential: String,
        deviceName: String,
        pairRequestId: String
    ) async throws -> PairingOutcome {
        let pool = SecureLinkPool.shared
        var response: PairResponse?
        var failure: Error?
        // Twice, because the computer replays this request id: a lost response does not use up the credential.
        for _ in 0..<2 where response == nil {
            do {
                response = try await pair(
                    connection: connection, credential: credential, deviceName: deviceName, pairRequestId: pairRequestId
                )
            } catch {
                failure = error
                guard case APIError.transport = error else { break }
            }
            if await pool.link(for: connection, credential: credential)?.finalFailure != nil { break }
        }
        let refused = await pool.link(for: connection, credential: credential)?.finalFailure == .removed
        await pool.forget(connection, credential: credential)
        guard let response else {
            // To a phone that is still pairing, "no such device" means the pairing window closed.
            throw refused
                ? APIError.status(code: 401, message: "This pairing code is no longer valid. Show a new one on your computer.")
                : failure ?? APIError.transport(SecureLinkFailure.interrupted.localizedDescription)
        }
        var paired = connection
        if let descriptor = response.secureLink {
            paired.secureLink?.update(descriptor, endpoints: response.endpoints ?? [])
        }
        if paired.secureLink?.mismatched == true {
            throw APIError.transport(SecureLinkFailure.unverified.localizedDescription)
        }
        return PairingOutcome(response: response, connection: paired)
    }
}

extension SecureLinkFailure {
    static let errorDomain = "SecureLinkFailure"

    private static let finals: [SecureLinkFailure] = [.unverified, .removed, .updateApp]

    /// URLSession hands errors on as NSError and drops Swift ones' descriptions, so the line travels in userInfo.
    var asNSError: NSError {
        NSError(domain: Self.errorDomain, code: Self.finals.firstIndex(of: self) ?? -1, userInfo: [
            NSLocalizedDescriptionKey: errorDescription ?? "",
        ])
    }

    /// A removed phone reads as unauthorized, so the app's "pair again" screen takes over. Anything that did not
    /// come from a secure link is nil.
    static func apiError(_ error: Error) -> APIError? {
        let error = error as NSError
        guard error.domain == errorDomain else { return nil }
        let line = error.localizedDescription
        guard finals.indices.contains(error.code) else { return .transport(line) }
        switch finals[error.code] {
        case .removed: return .status(code: 401, message: line)
        case .updateApp: return .status(code: 426, message: line)
        default: return .transport(line)
        }
    }
}

final class SecureLinkURLProtocol: URLProtocol, @unchecked Sendable {
    static let links = Locked<[String: SecureLink]>([:])
    private static let linkHeader = "X-Secure-Link-Id"

    private var work: Task<Void, Never>?
    private var clientThread: Thread?
    private let stopped = Locked(false)
    private let lastProgress = Locked(ContinuousClock.now)

    static func session(_ id: String) -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [SecureLinkURLProtocol.self]
        configuration.httpAdditionalHeaders = [linkHeader: id]
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        return URLSession(configuration: configuration)
    }

    /// Everything: a request this session can't carry fails here instead of reaching the network.
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        clientThread = Thread.current
        let request = self.request
        work = Task {
            let exchange = Task { try await self.run(request) }
            let watchdog = Task { try await self.expire(exchange, after: request.timeoutInterval) }
            defer { watchdog.cancel() }
            do {
                try await withTaskCancellationHandler { try await exchange.value } onCancel: { exchange.cancel() }
            } catch {
                self.fail(error)
            }
        }
    }

    override func stopLoading() {
        stopped.withLock { $0 = true }
        work?.cancel()
    }

    private func run(_ request: URLRequest) async throws {
        guard let id = request.value(forHTTPHeaderField: Self.linkHeader),
              let link = Self.links.withLock({ $0[id] }),
              let url = request.url, url.host?.hasSuffix(SecureLinkPin.hostSuffix) == true
        else { throw URLError(.unsupportedURL) }
        var headers = request.allHTTPHeaderFields ?? [:]
        headers[Self.linkHeader] = nil
        let outgoing = try SecureLinkHTTPRequest(
            method: request.httpMethod ?? "GET", url: url, headers: headers, body: Self.body(of: request)
        )
        var session: SecureLinkSession?
        do {
            let opened = try await link.session()
            session = opened
            try await SecureLinkHTTP.exchange(outgoing, on: opened, progress: { self.progress() }) { try self.deliver($0, url) }
        } catch {
            throw await link.failure(for: error, on: session)
        }
    }

    private func deliver(_ part: SecureLinkHTTPParser.Part, _ url: URL) throws {
        switch part {
        case let .head(status, headers):
            guard let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else {
                throw URLError(.badServerResponse)
            }
            tell { $0.urlProtocol($1, didReceive: response, cacheStoragePolicy: .notAllowed) }
        case let .body(bytes):
            tell { $0.urlProtocol($1, didLoad: bytes) }
        case .end:
            tell { $0.urlProtocolDidFinishLoading($1) }
        }
    }

    private func fail(_ error: Error) {
        let reported: Error
        switch error {
        case let failure as SecureLinkFailure: reported = failure.asNSError
        case is URLError: reported = error
        case is CancellationError: reported = URLError(.cancelled)
        default: reported = URLError(.networkConnectionLost)
        }
        tell { [stopped] in
            stopped.withLock { $0 = true }
            $0.urlProtocol($1, didFailWithError: reported)
        }
    }

    // MARK: - Idle timeout

    private func progress() { lastProgress.withLock { $0 = .now } }

    private func isIdle(_ limit: TimeInterval) -> Bool {
        lastProgress.withLock { $0 }.duration(to: .now) >= .seconds(limit)
    }

    /// `timeoutInterval` as URLSession means it: the longest gap without a byte, connecting included.
    private func expire(_ exchange: Task<Void, Error>, after limit: TimeInterval) async throws {
        while !isIdle(limit) {
            let left = Duration.seconds(limit) - lastProgress.withLock { $0 }.duration(to: .now)
            try await Task.sleep(for: max(left, .milliseconds(10)))
        }
        fail(URLError(.timedOut))
        exchange.cancel()
    }

    // MARK: - Client calls

    private final class Call: NSObject {
        let run: () -> Void
        init(_ run: @escaping () -> Void) { self.run = run }
    }

    /// URLProtocol requires client calls on the thread that called startLoading, and none after stopLoading.
    private func tell(_ call: @escaping (URLProtocolClient, URLProtocol) -> Void) {
        guard let clientThread else { return }
        let work = Call { [self] in
            if !stopped.withLock({ $0 }), let client { call(client, self) }
        }
        perform(#selector(onClientThread), on: clientThread, with: work, waitUntilDone: false, modes: [RunLoop.Mode.default.rawValue])
    }

    @objc private func onClientThread(_ call: Any) { (call as? Call)?.run() }

    /// URLSession turns `httpBody` into a stream before a protocol sees it.
    private static func body(of request: URLRequest) throws -> Data? {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return nil }
        stream.open()
        defer { stream.close() }
        var body = Data()
        var piece = [UInt8](repeating: 0, count: 64 * 1024)
        while true {
            let count = stream.read(&piece, maxLength: piece.count)
            if count < 0 { throw stream.streamError ?? URLError(.requestBodyStreamExhausted) }
            if count == 0 { return body }
            body.append(contentsOf: piece[..<count])
        }
    }
}
