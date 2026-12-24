// One encrypted session over one WebSocket: the handshake, then records carrying yamux frames.
// Wire spec: companion/src/e2e/README.md, sections 5 to 7 and 10.
import Foundation

enum SecureLinkClose {
    static let normal = 1000
    static let goingAway = 1001
    static let abnormal = 1006
    static let protocolError = 4000
    static let rejected = 4001
    static let deadline = 4002
}

/// The session ended, or never opened, with this WebSocket close code.
struct SecureLinkClosed: Error, Equatable {
    let code: Int
    var reason = ""
}

/// One stream was reset while the session lives on.
struct SecureStreamReset: Error, Equatable {}

enum SecureLinkMessage: Equatable, Sendable {
    case binary(Data)
    case text(String)
}

/// A WebSocket as the session needs it.
protocol SecureLinkSocket: AnyObject, Sendable {
    /// Messages go out in call order. `sent` runs once the socket has taken the bytes, or failed.
    func send(_ message: SecureLinkMessage, sent: @escaping @Sendable () -> Void)
    /// Throws SecureLinkClosed once the socket is closed.
    func receive() async throws -> SecureLinkMessage
    func close(_ code: Int)
}

struct SecureLinkTimers: Sendable {
    var pingInterval: Duration = .seconds(20)
    var pingTimeout: Duration = .seconds(10)
    var handshake: Duration = .seconds(10)
    var directAttempt: Duration = .seconds(5)
    var relayAttempt: Duration = .seconds(10)
}

actor SecureLinkSession {
    /// A sender stops writing records while the socket holds more than this, and resumes at a quarter of it.
    static let sendBufferHigh = 1024 * 1024
    /// Closes this far short of the nonce limit, so frames already queued still fit.
    private static let nonceMargin: UInt64 = 1024

    private struct Stream {
        var inbound = Data()
        var ended = false
        var reset = false
        var waiters: [CheckedContinuation<Void, Never>] = []
    }

    private let socket: SecureLinkSocket
    private let timers: SecureLinkTimers
    private var keys: SecureLinkKeys?
    private var mux = SecureLinkMux()
    private var streams: [UInt32: Stream] = [:]
    private var slotWaiters: [CheckedContinuation<Void, Never>] = []
    private var buffered = 0
    private var congested = false
    private var closed: SecureLinkClosed?
    private var closeWaiters: [CheckedContinuation<SecureLinkClosed, Never>] = []
    private var pingCounter: UInt32 = 0
    private var awaitingPong: UInt32?
    private var pingTask: Task<Void, Never>?
    private var pongDeadline: Task<Void, Never>?
    /// The computer said, inside the encryption, that this phone was removed.
    private(set) var removed = false

    private init(socket: SecureLinkSocket, timers: SecureLinkTimers) {
        self.socket = socket
        self.timers = timers
    }

    /// Runs the handshake on an open socket. Throws NoiseFailure when the computer can't be verified (a hard stop)
    /// and SecureLinkClosed for everything else.
    static func open(
        socket: SecureLinkSocket,
        transport: SecureLinkTransport,
        remoteStatic: Data,
        psk: Data,
        app: String,
        timers: SecureLinkTimers = SecureLinkTimers()
    ) async throws -> SecureLinkSession {
        let conn = PhoneHandshake.newConn()
        let handshake = try PhoneHandshake(
            remoteStatic: remoteStatic,
            psk: psk,
            transport: transport,
            payload1: PhoneHandshake.payload1(conn: conn, app: app),
            conn: conn
        )
        socket.send(.binary(handshake.message1)) {}
        let answer = try await withDeadline(timers.handshake, socket: socket) { try await socket.receive() }
        guard case let .binary(message2) = answer else {
            socket.close(SecureLinkClose.protocolError)
            throw SecureLinkClosed(code: SecureLinkClose.protocolError)
        }
        do {
            let keys = try handshake.finish(message2)
            let session = SecureLinkSession(socket: socket, timers: timers)
            await session.start(keys)
            return session
        } catch {
            socket.close(SecureLinkClose.protocolError)
            throw error
        }
    }

    /// Closing the socket is what ends `work`, for the deadline and for cancellation alike.
    static func withDeadline<T: Sendable>(
        _ limit: Duration,
        socket: SecureLinkSocket,
        _ work: @Sendable () async throws -> T
    ) async throws -> T {
        let expired = Locked(false)
        let timer = Task {
            try await Task.sleep(for: limit)
            expired.withLock { $0 = true }
            socket.close(SecureLinkClose.deadline)
        }
        defer { timer.cancel() }
        do {
            return try await withTaskCancellationHandler(operation: work) { socket.close(SecureLinkClose.normal) }
        } catch {
            throw expired.withLock { $0 } ? SecureLinkClosed(code: SecureLinkClose.deadline) : error
        }
    }

    // MARK: - Streams

    var isUsable: Bool { closed == nil && mux.canOpen }

    /// Waits for a free slot when 64 streams are open.
    func openStream() async throws -> UInt32 {
        while true {
            try Task.checkCancellation()
            if let closed { throw closed }
            guard mux.canOpen else { throw SecureLinkClosed(code: SecureLinkClose.goingAway) }
            if mux.hasFreeSlot { break }
            await withCheckedContinuation { slotWaiters.append($0) }
        }
        let id = try mux.open()
        streams[id] = Stream()
        flush()
        return id
    }

    func write(_ bytes: Data, to id: UInt32) async throws {
        var rest = bytes
        while !rest.isEmpty {
            try Task.checkCancellation()
            try requireLive(id)
            let taken = congested ? 0 : mux.write(id, rest)
            if taken == 0 {
                await suspend(on: id)
            } else {
                rest = rest.dropFirst(taken)
                flush()
            }
        }
    }

    /// Everything received so far, or nil at the end. Taking it is what grants the computer more window.
    func read(from id: UInt32) async throws -> Data? {
        while true {
            try Task.checkCancellation()
            guard let stream = streams[id] else { throw SecureStreamReset() }
            if !stream.inbound.isEmpty {
                streams[id]?.inbound = Data()
                mux.consumed(id, stream.inbound.count)
                flush()
                return stream.inbound
            }
            if stream.ended { return nil }
            try requireLive(id)
            await suspend(on: id)
        }
    }

    /// The caller is done. A stream the computer has not ended yet is reset.
    func release(_ id: UInt32) {
        guard let stream = streams.removeValue(forKey: id) else { return }
        if stream.ended { mux.finish(id) } else { mux.reset(id) }
        flush()
        stream.waiters.forEach { $0.resume() }
    }

    private func requireLive(_ id: UInt32) throws {
        if let closed { throw closed }
        if streams[id]?.reset != false { throw SecureStreamReset() }
    }

    /// Returns on any change to the stream or the session; callers check again.
    private func suspend(on id: UInt32) async {
        await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                if Task.isCancelled || closed != nil || streams[id] == nil {
                    continuation.resume()
                } else {
                    streams[id]?.waiters.append(continuation)
                }
            }
        } onCancel: {
            Task { await self.wake(id) }
        }
    }

    private func wake(_ id: UInt32) {
        let waiters = streams[id]?.waiters ?? []
        streams[id]?.waiters = []
        waiters.forEach { $0.resume() }
    }

    private func wakeSlots() {
        let waiters = slotWaiters
        slotWaiters = []
        waiters.forEach { $0.resume() }
    }

    // MARK: - Lifetime

    /// GoAway first, so the computer knows this is planned.
    func shutdown() {
        guard closed == nil else { return }
        mux.goAway(YamuxFrame.GoAway.normal)
        flush()
        close(SecureLinkClose.normal)
    }

    /// Finds out now, rather than at the next ping, whether the computer still answers.
    func probe() {
        guard closed == nil, awaitingPong == nil else { return }
        pingCounter &+= 1
        let value = pingCounter
        awaitingPong = value
        mux.ping(value)
        flush()
        pongDeadline = Task { [weak self, timers] in
            try? await Task.sleep(for: timers.pingTimeout)
            if !Task.isCancelled { await self?.missedPong(value) }
        }
    }

    func waitUntilClosed() async -> SecureLinkClosed {
        if let closed { return closed }
        return await withCheckedContinuation { closeWaiters.append($0) }
    }

    private func start(_ keys: SecureLinkKeys) {
        self.keys = keys
        pingTask = Task { [weak self, timers] in
            while !Task.isCancelled {
                try? await Task.sleep(for: timers.pingInterval)
                if Task.isCancelled { return }
                await self?.probe()
            }
        }
        Task { [socket] in
            do {
                while true { self.receive(try await socket.receive()) }
            } catch {
                self.end(error as? SecureLinkClosed ?? SecureLinkClosed(code: SecureLinkClose.abnormal))
            }
        }
    }

    private func missedPong(_ value: UInt32) {
        if awaitingPong == value { close(SecureLinkClose.goingAway) }
    }

    private func receive(_ message: SecureLinkMessage) {
        guard closed == nil else { return }
        guard case let .binary(record) = message, let plaintext = try? keys?.receive.open(record) else {
            return close(SecureLinkClose.protocolError)
        }
        do {
            try mux.receive(YamuxFrame(decoding: plaintext))
            flush()
        } catch {
            mux.protocolError()
            flush()
            close(SecureLinkClose.protocolError)
        }
    }

    private func flush() {
        for frame in mux.takeFrames() {
            guard closed == nil else { break }
            guard let record = try? keys?.send.seal(frame.encoded()) else { return close(SecureLinkClose.normal) }
            buffered += record.count
            if buffered > Self.sendBufferHigh { congested = true }
            socket.send(.binary(record)) { [weak self] in
                Task { await self?.drained(record.count) }
            }
        }
        for event in mux.takeEvents() { handle(event) }
        if mux.hasFreeSlot, !slotWaiters.isEmpty { wakeSlots() }
        if closed == nil, let keys, max(keys.send.nonce, keys.receive.nonce) >= Noise.nonceLimit - Self.nonceMargin {
            close(SecureLinkClose.normal)
        }
    }

    private func drained(_ bytes: Int) {
        buffered -= bytes
        guard congested, buffered <= Self.sendBufferHigh / 4 else { return }
        congested = false
        for id in streams.keys { wake(id) }
    }

    private func handle(_ event: SecureLinkMux.Event) {
        switch event {
        case .opened:
            break
        case let .data(id, bytes):
            streams[id]?.inbound.append(bytes)
            wake(id)
        case let .ended(id):
            streams[id]?.ended = true
            wake(id)
        case let .reset(id):
            streams[id]?.reset = true
            wake(id)
        case let .writable(id):
            wake(id)
        case let .goAway(code):
            if code == YamuxFrame.GoAway.removed {
                removed = true
            } else if code != YamuxFrame.GoAway.normal {
                close(SecureLinkClose.protocolError)
            }
        case let .pong(value):
            guard value == awaitingPong else { return }
            awaitingPong = nil
            pongDeadline?.cancel()
        }
    }

    private func close(_ code: Int) {
        guard closed == nil else { return }
        socket.close(code)
        end(SecureLinkClosed(code: code))
    }

    private func end(_ reason: SecureLinkClosed) {
        guard closed == nil else { return }
        closed = reason
        pingTask?.cancel()
        pongDeadline?.cancel()
        for id in streams.keys { wake(id) }
        wakeSlots()
        let waiters = closeWaiters
        closeWaiters = []
        waiters.forEach { $0.resume(returning: reason) }
    }
}

final class Locked<Value>: @unchecked Sendable {
    private var value: Value
    private let lock = NSLock()

    init(_ value: Value) { self.value = value }

    func withLock<T>(_ body: (inout Value) throws -> T) rethrows -> T {
        lock.lock()
        defer { lock.unlock() }
        return try body(&value)
    }
}
