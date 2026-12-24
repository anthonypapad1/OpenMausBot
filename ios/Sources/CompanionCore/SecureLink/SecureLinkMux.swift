// The yamux profile inside the records: one frame per record, streams opened only by the phone, 2 MiB windows.
// Wire spec: companion/src/e2e/README.md, sections 7 and 13. No I/O and no clocks.
import Foundation

struct YamuxFailure: Error, Equatable {
    let reason: String
    init(_ reason: String) { self.reason = reason }
}

struct YamuxFrame: Equatable, Sendable {
    enum Kind: UInt8, Sendable {
        case data, windowUpdate, ping, goAway
    }

    struct Flags: OptionSet, Sendable {
        let rawValue: UInt16
        static let syn = Flags(rawValue: 0x1)
        static let ack = Flags(rawValue: 0x2)
        static let fin = Flags(rawValue: 0x4)
        static let rst = Flags(rawValue: 0x8)
        static let known: Flags = [.syn, .ack, .fin, .rst]
    }

    enum GoAway {
        static let normal: UInt32 = 0
        static let protocolError: UInt32 = 1
        /// Only from the computer: this phone was removed. Inside the encryption, so a relay can't forge it.
        static let removed: UInt32 = 3
    }

    static let headerBytes = 12
    static let maxDataPayload = 65_507

    var kind: Kind
    var flags: Flags = []
    var streamId: UInt32 = 0
    /// Data: the payload size. WindowUpdate: the delta. Ping: the opaque value. GoAway: the code.
    var length: UInt32 = 0
    var payload = Data()

    func encoded() -> Data {
        var out = Data(capacity: Self.headerBytes + payload.count)
        out.append(0)
        out.append(kind.rawValue)
        withUnsafeBytes(of: flags.rawValue.bigEndian) { out.append(contentsOf: $0) }
        withUnsafeBytes(of: streamId.bigEndian) { out.append(contentsOf: $0) }
        withUnsafeBytes(of: length.bigEndian) { out.append(contentsOf: $0) }
        out.append(payload)
        return out
    }

    /// Everything that can be checked without knowing the streams.
    init(decoding bytes: Data) throws {
        guard bytes.count >= Self.headerBytes else { throw YamuxFailure("short_frame") }
        let header = [UInt8](bytes.prefix(Self.headerBytes))
        guard header[0] == 0 else { throw YamuxFailure("version") }
        guard let kind = Kind(rawValue: header[1]) else { throw YamuxFailure("type") }
        let flags = Flags(rawValue: UInt16(header[2]) << 8 | UInt16(header[3]))
        guard flags.isSubset(of: .known) else { throw YamuxFailure("flags") }
        let streamId = header[4..<8].reduce(UInt32(0)) { $0 << 8 | UInt32($1) }
        let length = header[8..<12].reduce(UInt32(0)) { $0 << 8 | UInt32($1) }
        let payload = Data(bytes.dropFirst(Self.headerBytes))
        if kind == .data {
            guard length <= Self.maxDataPayload else { throw YamuxFailure("data_too_large") }
            guard payload.count == length else { throw YamuxFailure("data_length") }
        } else if !payload.isEmpty {
            throw YamuxFailure("trailing_bytes")
        }
        switch kind {
        case .data, .windowUpdate:
            guard streamId != 0 else { throw YamuxFailure("stream_zero") }
        case .ping:
            guard streamId == 0 else { throw YamuxFailure("session_frame_stream") }
            guard flags == .syn || flags == .ack else { throw YamuxFailure("ping_flags") }
        case .goAway:
            guard streamId == 0 else { throw YamuxFailure("session_frame_stream") }
            guard flags.isEmpty else { throw YamuxFailure("goaway_flags") }
        }
        self.init(kind: kind, flags: flags, streamId: streamId, length: length, payload: payload)
    }

    init(kind: Kind, flags: Flags = [], streamId: UInt32 = 0, length: UInt32 = 0, payload: Data = Data()) {
        self.kind = kind
        self.flags = flags
        self.streamId = streamId
        self.length = length
        self.payload = payload
    }

    static func data(_ streamId: UInt32, _ payload: Data) -> YamuxFrame {
        YamuxFrame(kind: .data, streamId: streamId, length: UInt32(payload.count), payload: payload)
    }

    static func window(_ streamId: UInt32, _ delta: UInt32, _ flags: Flags = []) -> YamuxFrame {
        YamuxFrame(kind: .windowUpdate, flags: flags, streamId: streamId, length: delta)
    }

    static func ping(_ value: UInt32, _ flags: Flags = .syn) -> YamuxFrame {
        YamuxFrame(kind: .ping, flags: flags, length: value)
    }

    static func goAway(_ code: UInt32) -> YamuxFrame {
        YamuxFrame(kind: .goAway, length: code)
    }
}

/// Call a method, then send every frame of `takeFrames()` in order and act on `takeEvents()`. After a thrown
/// YamuxFailure, call `protocolError()`, send what it queued, and close the WebSocket with 4000.
struct SecureLinkMux: Sendable {
    /// The app is always `.phone`; the shared vectors also script the computer's half of the same rules.
    enum Role: String, Sendable { case phone, computer }

    enum Event: Equatable, Sendable {
        case opened(UInt32)
        case data(UInt32, Data)
        case ended(UInt32)
        case reset(UInt32)
        case writable(UInt32)
        case goAway(UInt32)
        case pong(UInt32)
    }

    static let initialWindow = 256 * 1024
    static let streamWindow = 2 * 1024 * 1024
    static let openDelta = streamWindow - initialWindow
    static let grantAfter = 1024 * 1024
    static let maxStreams = 64
    static let maxStreamId = UInt32(Int32.max)

    private struct Stream {
        var established = false
        var receiveWindow: Int
        var sendWindow: Int
        var ungranted = 0
        var localFin = false
        var remoteFin = false
    }

    let role: Role
    private var streams: [UInt32: Stream] = [:]
    private var highestId: UInt32 = 0
    private(set) var goingAway = false
    private var localGoneAway = false
    private var frames: [YamuxFrame] = []
    private var events: [Event] = []

    init(role: Role = .phone) { self.role = role }

    var activeStreams: Int { streams.count }
    var canOpen: Bool { !goingAway && !localGoneAway && highestId < Self.maxStreamId }
    var hasFreeSlot: Bool { streams.count < Self.maxStreams }

    func isActive(_ id: UInt32) -> Bool { streams[id] != nil }

    mutating func takeFrames() -> [YamuxFrame] {
        defer { frames.removeAll() }
        return frames
    }

    mutating func takeEvents() -> [Event] {
        defer { events.removeAll() }
        return events
    }

    /// Data may follow at once, within the first 256 KiB.
    mutating func open() throws -> UInt32 {
        guard role == .phone else { throw YamuxFailure("computer_open") }
        guard !goingAway, !localGoneAway else { throw YamuxFailure("gone_away") }
        guard hasFreeSlot else { throw YamuxFailure("too_many_streams") }
        guard highestId < Self.maxStreamId else { throw YamuxFailure("ids_exhausted") }
        let id = highestId == 0 ? 1 : highestId + 2
        highestId = id
        streams[id] = Stream(receiveWindow: Self.streamWindow, sendWindow: Self.initialWindow)
        frames.append(.window(id, UInt32(Self.openDelta), .syn))
        return id
    }

    mutating func accept(_ id: UInt32) {
        guard role == .computer, streams[id]?.established == false else { return }
        streams[id]?.established = true
        streams[id]?.receiveWindow += Self.openDelta
        frames.append(.window(id, UInt32(Self.openDelta), .ack))
    }

    /// Queues up to the window and the frame cap; returns the bytes taken.
    mutating func write(_ id: UInt32, _ bytes: Data) -> Int {
        guard let stream = streams[id], !stream.localFin, role == .phone || stream.established else { return 0 }
        let size = min(bytes.count, stream.sendWindow, YamuxFrame.maxDataPayload)
        guard size > 0 else { return 0 }
        streams[id]?.sendWindow -= size
        frames.append(.data(id, Data(bytes.prefix(size))))
        return size
    }

    mutating func finish(_ id: UInt32) {
        guard let stream = streams[id], !stream.localFin else { return }
        streams[id]?.localFin = true
        frames.append(.window(id, 0, .fin))
        removeIfDone(id)
    }

    mutating func reset(_ id: UInt32) {
        guard streams.removeValue(forKey: id) != nil else { return }
        frames.append(.window(id, 0, .rst))
        events.append(.reset(id))
    }

    /// The reader took `bytes`; they are granted back in steps of at least 1 MiB.
    mutating func consumed(_ id: UInt32, _ bytes: Int) {
        guard var stream = streams[id], !stream.remoteFin else { return }
        stream.ungranted += bytes
        if stream.ungranted >= Self.grantAfter {
            frames.append(.window(id, UInt32(stream.ungranted)))
            stream.receiveWindow += stream.ungranted
            stream.ungranted = 0
        }
        streams[id] = stream
    }

    mutating func ping(_ value: UInt32) {
        frames.append(.ping(value))
    }

    mutating func goAway(_ code: UInt32) {
        localGoneAway = true
        frames.append(.goAway(code))
    }

    mutating func protocolError() {
        goAway(YamuxFrame.GoAway.protocolError)
        for id in streams.keys.sorted() { events.append(.reset(id)) }
        streams.removeAll()
    }

    mutating func receive(_ frame: YamuxFrame) throws {
        switch frame.kind {
        case .ping:
            if frame.flags == .syn {
                frames.append(.ping(frame.length, .ack))
            } else {
                events.append(.pong(frame.length))
            }
        case .goAway:
            goingAway = true
            events.append(.goAway(frame.length))
        case .data, .windowUpdate:
            if frame.flags.contains(.syn) {
                try receiveOpen(frame)
            } else if frame.flags.contains(.ack) {
                try receiveAck(frame)
            } else if try isKnown(frame.streamId) {
                try receiveOnStream(frame)
            }
        }
    }

    /// False for a stream that already ended: an RST and the peer's last frames cross.
    private func isKnown(_ id: UInt32) throws -> Bool {
        guard id % 2 == 1, id <= highestId else { throw YamuxFailure("unknown_stream") }
        return streams[id] != nil
    }

    private mutating func receiveOpen(_ frame: YamuxFrame) throws {
        guard role == .computer else { throw YamuxFailure("computer_opened_stream") }
        guard frame.kind == .windowUpdate, frame.flags == .syn else { throw YamuxFailure("open_flags") }
        guard frame.streamId % 2 == 1 else { throw YamuxFailure("even_stream") }
        guard frame.streamId > highestId else { throw YamuxFailure("stream_reused") }
        highestId = frame.streamId
        guard !localGoneAway, hasFreeSlot else {
            frames.append(.window(frame.streamId, 0, .rst))
            return
        }
        streams[frame.streamId] = Stream(
            receiveWindow: Self.initialWindow,
            sendWindow: Self.initialWindow + Int(frame.length)
        )
        events.append(.opened(frame.streamId))
    }

    private mutating func receiveAck(_ frame: YamuxFrame) throws {
        guard role == .phone else { throw YamuxFailure("phone_ack") }
        guard frame.kind == .windowUpdate else { throw YamuxFailure("ack_flags") }
        guard try isKnown(frame.streamId) else { return }
        guard streams[frame.streamId]?.established == false else { throw YamuxFailure("duplicate_ack") }
        streams[frame.streamId]?.established = true
        var rest = frame
        rest.flags.remove(.ack)
        try receiveOnStream(rest)
    }

    private mutating func receiveOnStream(_ frame: YamuxFrame) throws {
        let id = frame.streamId
        guard var stream = streams[id] else { return }
        if frame.flags.contains(.rst) {
            streams.removeValue(forKey: id)
            events.append(.reset(id))
            return
        }
        let fin = frame.flags.contains(.fin)
        if stream.remoteFin, fin || (frame.kind == .data && frame.length > 0) { throw YamuxFailure("data_after_fin") }
        if frame.kind == .data {
            guard Int(frame.length) <= stream.receiveWindow else { throw YamuxFailure("window_exceeded") }
            stream.receiveWindow -= Int(frame.length)
            if frame.length > 0 { events.append(.data(id, frame.payload)) }
        } else if frame.length > 0 {
            stream.sendWindow += Int(frame.length)
            events.append(.writable(id))
        }
        if fin {
            stream.remoteFin = true
            events.append(.ended(id))
        }
        streams[id] = stream
        removeIfDone(id)
    }

    private mutating func removeIfDone(_ id: UInt32) {
        if let stream = streams[id], stream.localFin, stream.remoteFin { streams.removeValue(forKey: id) }
    }
}
