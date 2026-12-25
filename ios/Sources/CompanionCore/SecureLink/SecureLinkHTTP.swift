// HTTP/1.1 over one stream: one request, one response, then the stream is released.
import Foundation

struct SecureLinkHTTPFailure: Error, Equatable {
    let reason: String
    init(_ reason: String) { self.reason = reason }
}

struct SecureLinkHTTPRequest: Sendable {
    /// Set here for every request, whatever the caller asked for.
    private static let managed: Set<String> = [
        "host", "connection", "content-length", "transfer-encoding", "accept-encoding", "keep-alive", "upgrade", "te",
    ]
    private static let token = CharacterSet(charactersIn: "!#$%&'*+-.^_`|~0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ")

    let method: String
    let head: Data
    let body: Data

    init(method: String, url: URL, headers: [String: String], body: Data?) throws {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: true), Self.isToken(method) else {
            throw SecureLinkHTTPFailure("request")
        }
        let path = parts.percentEncodedPath.isEmpty ? "/" : parts.percentEncodedPath
        let target = parts.percentEncodedQuery.map { "\(path)?\($0)" } ?? path
        var lines = ["\(method) \(target) HTTP/1.1", "Host: companion", "Connection: close"]
        for (name, value) in headers.sorted(by: { $0.key < $1.key }) where !Self.managed.contains(name.lowercased()) {
            guard Self.isToken(name), !value.unicodeScalars.contains(where: { $0.value < 32 && $0 != "\t" || $0.value == 127 }) else {
                throw SecureLinkHTTPFailure("header")
            }
            lines.append("\(name): \(value)")
        }
        let streams = headers.contains { $0.key.lowercased() == "accept" && $0.value.contains("text/event-stream") }
        lines.append("Accept-Encoding: \(streams ? "identity" : "gzip")")
        if body != nil || ["POST", "PUT", "PATCH"].contains(method) { lines.append("Content-Length: \(body?.count ?? 0)") }
        self.method = method
        self.body = body ?? Data()
        head = Data((lines.joined(separator: "\r\n") + "\r\n\r\n").utf8)
    }

    private static func isToken(_ text: String) -> Bool {
        !text.isEmpty && text.unicodeScalars.allSatisfy(token.contains)
    }
}

/// Turns a response's bytes into its parts, however they were split on the way.
struct SecureLinkHTTPParser: Sendable {
    enum Part: Equatable, Sendable {
        case head(status: Int, headers: [String: String])
        case body(Data)
        case end
    }

    private enum State: Equatable {
        case head, sized(Int), untilClose, chunkSize, chunk(Int), chunkEnd, trailers, done
    }

    private static let maxHeadBytes = 64 * 1024
    private static let maxLineBytes = 8 * 1024
    private static let blankLine = Data("\r\n\r\n".utf8)
    private static let lineEnd = Data("\r\n".utf8)

    private let isHead: Bool
    private var state = State.head
    private var buffer = Data()

    init(method: String) { isHead = method == "HEAD" }

    var isDone: Bool { state == .done }

    mutating func feed(_ bytes: Data) throws -> [Part] {
        buffer.append(bytes)
        var parts: [Part] = []
        while try step(&parts) {}
        buffer = Data(buffer)
        return parts
    }

    /// The computer ended the stream. Throws when the response was cut short.
    mutating func finish() throws -> [Part] {
        if state == .done { return [] }
        guard state == .untilClose else { throw SecureLinkHTTPFailure("truncated") }
        state = .done
        return [.end]
    }

    /// False when more bytes are needed.
    private mutating func step(_ parts: inout [Part]) throws -> Bool {
        switch state {
        case .head:
            guard let end = buffer.range(of: Self.blankLine) else {
                guard buffer.count <= Self.maxHeadBytes else { throw SecureLinkHTTPFailure("head_too_large") }
                return false
            }
            let head = buffer[buffer.startIndex..<end.lowerBound]
            buffer = buffer[end.upperBound...]
            guard head.count <= Self.maxHeadBytes else { throw SecureLinkHTTPFailure("head_too_large") }
            try readHead(String(decoding: head, as: UTF8.self), &parts)
        case let .sized(left):
            guard let body = take(upTo: left) else { return false }
            parts.append(.body(body))
            advance(to: body.count == left ? .done : .sized(left - body.count), &parts)
        case .untilClose:
            guard let body = take(upTo: .max) else { return false }
            parts.append(.body(body))
        case .chunkSize:
            guard let line = try takeLine() else { return false }
            let digits = line.prefix { $0 != ";" }.trimmingCharacters(in: .whitespaces)
            guard (1...8).contains(digits.count), digits.allSatisfy(\.isHexDigit), let size = Int(digits, radix: 16) else {
                throw SecureLinkHTTPFailure("chunk_size")
            }
            state = size == 0 ? .trailers : .chunk(size)
        case let .chunk(left):
            guard let body = take(upTo: left) else { return false }
            parts.append(.body(body))
            state = body.count == left ? .chunkEnd : .chunk(left - body.count)
        case .chunkEnd:
            guard let line = try takeLine() else { return false }
            guard line.isEmpty else { throw SecureLinkHTTPFailure("chunk_end") }
            state = .chunkSize
        case .trailers:
            guard let line = try takeLine() else { return false }
            if line.isEmpty { advance(to: .done, &parts) }
        case .done:
            return false
        }
        return true
    }

    private mutating func advance(to next: State, _ parts: inout [Part]) {
        state = next
        if next == .done { parts.append(.end) }
    }

    private mutating func take(upTo limit: Int) -> Data? {
        guard !buffer.isEmpty else { return nil }
        let bytes = Data(buffer.prefix(limit))
        buffer = buffer.dropFirst(bytes.count)
        return bytes
    }

    private mutating func takeLine() throws -> String? {
        guard let end = buffer.range(of: Self.lineEnd) else {
            guard buffer.count <= Self.maxLineBytes else { throw SecureLinkHTTPFailure("line_too_long") }
            return nil
        }
        let line = String(decoding: buffer[buffer.startIndex..<end.lowerBound], as: UTF8.self)
        buffer = buffer[end.upperBound...]
        return line
    }

    private mutating func readHead(_ text: String, _ parts: inout [Part]) throws {
        let lines = text.components(separatedBy: "\r\n")
        let status = lines[0].split(separator: " ", maxSplits: 2, omittingEmptySubsequences: false)
        guard status.count >= 2, status[0] == "HTTP/1.1" || status[0] == "HTTP/1.0",
              status[1].count == 3, let code = Int(status[1]), (100...599).contains(code)
        else { throw SecureLinkHTTPFailure("status_line") }

        var headers: [String: String] = [:]
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":"), colon != line.startIndex,
                  !line[..<colon].contains(where: \.isWhitespace)
            else { throw SecureLinkHTTPFailure("header") }
            let name = line[..<colon].lowercased()
            let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
            if name == "content-length", let earlier = headers[name], earlier != value {
                throw SecureLinkHTTPFailure("content_length")
            }
            headers[name] = headers[name].map { name == "content-length" ? $0 : "\($0), \(value)" } ?? value
        }
        guard code != 101 else { throw SecureLinkHTTPFailure("upgrade") }
        guard code >= 200 else { return }

        parts.append(.head(status: code, headers: headers))
        if isHead || code == 204 || code == 304 {
            advance(to: .done, &parts)
        } else if let coding = headers["transfer-encoding"] {
            guard coding.lowercased() == "chunked" else { throw SecureLinkHTTPFailure("transfer_encoding") }
            state = .chunkSize
        } else if let length = headers["content-length"] {
            guard !length.isEmpty, length.utf8.allSatisfy({ (48...57).contains($0) }), let size = Int(length) else {
                throw SecureLinkHTTPFailure("content_length")
            }
            advance(to: size == 0 ? .done : .sized(size), &parts)
        } else {
            state = .untilClose
        }
    }
}

enum SecureLinkHTTP {
    /// The body goes up in pieces, so a slow upload still shows progress to the idle timeout.
    private static let uploadPiece = 256 * 1024

    /// `progress` runs whenever bytes move either way.
    static func exchange(
        _ request: SecureLinkHTTPRequest,
        on session: SecureLinkSession,
        progress: @escaping @Sendable () -> Void,
        deliver: (SecureLinkHTTPParser.Part) async throws -> Void
    ) async throws {
        let stream = try await session.openStream()
        // Its own task: the computer may answer, or refuse, before it has taken the whole body.
        let upload = Task {
            try await session.write(request.head, to: stream)
            var rest = request.body
            while !rest.isEmpty {
                try await session.write(Data(rest.prefix(uploadPiece)), to: stream)
                rest = rest.dropFirst(uploadPiece)
                progress()
            }
        }
        do {
            try await receive(request, from: stream, on: session, progress: progress, deliver: deliver)
            upload.cancel()
            await session.release(stream)
        } catch {
            upload.cancel()
            await session.release(stream)
            throw error
        }
    }

    private static func receive(
        _ request: SecureLinkHTTPRequest,
        from stream: UInt32,
        on session: SecureLinkSession,
        progress: @Sendable () -> Void,
        deliver: (SecureLinkHTTPParser.Part) async throws -> Void
    ) async throws {
        var parser = SecureLinkHTTPParser(method: request.method)
        var zipped: Data?
        while !parser.isDone {
            let bytes = try await session.read(from: stream)
            progress()
            for part in try bytes.map({ try parser.feed($0) }) ?? parser.finish() {
                switch part {
                case .head(let status, var headers) where headers["content-encoding"]?.lowercased() == "gzip":
                    zipped = Data()
                    headers["content-encoding"] = nil
                    headers["content-length"] = nil
                    try await deliver(.head(status: status, headers: headers))
                case let .body(piece) where zipped != nil:
                    zipped?.append(piece)
                case .end:
                    if let zipped, !zipped.isEmpty { try await deliver(.body(gunzip(zipped))) }
                    try await deliver(.end)
                default:
                    try await deliver(part)
                }
            }
        }
    }

    /// Foundation inflates raw DEFLATE only, so the RFC 1952 wrapper is taken off here.
    static func gunzip(_ data: Data) throws -> Data {
        let bytes = [UInt8](data)
        let failure = SecureLinkHTTPFailure("gzip")
        guard bytes.count >= 18, bytes[0] == 0x1f, bytes[1] == 0x8b, bytes[2] == 8 else { throw failure }
        let flags = bytes[3]
        var start = 10
        if flags & 0x04 != 0 {
            guard start + 2 <= bytes.count else { throw failure }
            start += 2 + Int(bytes[start]) + Int(bytes[start + 1]) << 8
        }
        for flag in [UInt8(0x08), 0x10] where flags & flag != 0 {
            while start < bytes.count, bytes[start] != 0 { start += 1 }
            start += 1
        }
        if flags & 0x02 != 0 { start += 2 }
        guard start < bytes.count - 8 else { throw failure }
        let size = bytes.suffix(4).reversed().reduce(UInt32(0)) { $0 << 8 | UInt32($1) }
        let deflated = Data(bytes[start..<(bytes.count - 8)]) as NSData
        guard let out = try? deflated.decompressed(using: .zlib) as Data, UInt32(truncatingIfNeeded: out.count) == size else {
            throw failure
        }
        return out
    }
}
