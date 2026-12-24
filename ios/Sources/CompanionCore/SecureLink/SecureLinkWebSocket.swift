import Foundation

/// URLSessionWebSocketTask as a record transport.
final class SecureLinkWebSocket: NSObject, SecureLinkSocket, URLSessionWebSocketDelegate, @unchecked Sendable {
    static let directProtocol = "omb-e2e.v1"
    static let relayProtocol = "omb-relay.v1"
    /// The relay's own cap (README section 9), above the largest record.
    private static let maximumMessageBytes = 70_000
    private static let closeGrace: Duration = .milliseconds(300)

    private struct State {
        var opened: Result<Void, Error>?
        var waiter: CheckedContinuation<Void, Error>?
        var closed: SecureLinkClosed?
    }

    private let state = Locked(State())
    private let subprotocol: String
    private var session: URLSession!
    private var task: URLSessionWebSocketTask!

    private init(url: URL, subprotocol: String) {
        self.subprotocol = subprotocol
        super.init()
        let configuration = URLSessionConfiguration.ephemeral
        configuration.waitsForConnectivity = false
        session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
        task = session.webSocketTask(with: url, protocols: [subprotocol])
        task.maximumMessageSize = Self.maximumMessageBytes
    }

    /// Throws the URLError when the address could not be reached.
    static func dial(_ url: URL, subprotocol: String, within limit: Duration) async throws -> SecureLinkWebSocket {
        let socket = SecureLinkWebSocket(url: url, subprotocol: subprotocol)
        try await SecureLinkSession.withDeadline(limit, socket: socket) {
            try await withCheckedThrowingContinuation { continuation in
                socket.state.withLock { $0.waiter = continuation }
                socket.task.resume()
            }
        }
        return socket
    }

    func send(_ message: SecureLinkMessage, sent: @escaping @Sendable () -> Void) {
        switch message {
        case let .binary(bytes): task.send(.data(bytes)) { _ in sent() }
        case let .text(text): task.send(.string(text)) { _ in sent() }
        }
    }

    func receive() async throws -> SecureLinkMessage {
        do {
            switch try await task.receive() {
            case let .data(bytes): return .binary(bytes)
            case let .string(text): return .text(text)
            @unknown default: throw SecureLinkClosed(code: SecureLinkClose.protocolError)
            }
        } catch {
            throw await closeReason()
        }
    }

    func close(_ code: Int) {
        task.cancel(with: URLSessionWebSocketTask.CloseCode(rawValue: code) ?? .normalClosure, reason: nil)
        session.finishTasksAndInvalidate()
    }

    /// `receive` can fail a moment before the close frame reaches the delegate.
    private func closeReason() async -> SecureLinkClosed {
        let deadline = ContinuousClock.now + Self.closeGrace
        while ContinuousClock.now < deadline {
            if let closed = state.withLock({ $0.closed }) { return closed }
            try? await Task.sleep(for: .milliseconds(10))
        }
        session.finishTasksAndInvalidate()
        return SecureLinkClosed(code: SecureLinkClose.abnormal)
    }

    private func settle(_ result: Result<Void, Error>) {
        let waiter = state.withLock { state -> CheckedContinuation<Void, Error>? in
            guard state.opened == nil else { return nil }
            state.opened = result
            defer { state.waiter = nil }
            return state.waiter
        }
        waiter?.resume(with: result)
    }

    func urlSession(_: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol chosen: String?) {
        guard chosen == subprotocol else {
            settle(.failure(URLError(.badServerResponse)))
            return close(SecureLinkClose.normal)
        }
        settle(.success(()))
    }

    func urlSession(
        _: URLSession,
        webSocketTask: URLSessionWebSocketTask,
        didCloseWith code: URLSessionWebSocketTask.CloseCode,
        reason: Data?
    ) {
        let closed = SecureLinkClosed(code: code.rawValue, reason: String(decoding: reason ?? Data(), as: UTF8.self))
        state.withLock { $0.closed = $0.closed ?? closed }
        session.finishTasksAndInvalidate()
    }

    func urlSession(_: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        settle(.failure(error ?? URLError(.networkConnectionLost)))
        state.withLock { $0.closed = $0.closed ?? SecureLinkClosed(code: SecureLinkClose.abnormal) }
        session.finishTasksAndInvalidate()
    }
}
