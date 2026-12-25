import XCTest
@testable import CompanionCore

final class SecureLinkHTTPTests: XCTestCase {
    private func parts(_ response: String, method: String = "GET", split: Int) throws -> [SecureLinkHTTPParser.Part] {
        var parser = SecureLinkHTTPParser(method: method)
        var out: [SecureLinkHTTPParser.Part] = []
        var rest = Data(response.utf8)
        while !rest.isEmpty {
            out += try parser.feed(Data(rest.prefix(split)))
            rest = Data(rest.dropFirst(split))
        }
        return out + (try parser.finish())
    }

    private func body(_ parts: [SecureLinkHTTPParser.Part]) -> String {
        parts.reduce(into: "") { if case let .body(bytes) = $1 { $0 += String(decoding: bytes, as: UTF8.self) } }
    }

    func testReadsEveryFramingHoweverItIsSplit() throws {
        let responses = [
            "HTTP/1.1 200 OK\r\nContent-Length: 5\r\nX-A: 1\r\nX-A: 2\r\n\r\nhello",
            "HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n2;x=y\r\nhe\r\n3\r\nllo\r\n0\r\nT: 1\r\n\r\n",
            "HTTP/1.1 200 OK\r\n\r\nhello",
        ]
        for response in responses {
            for split in [1, 2, 3, 7, 4096] {
                let out = try parts(response, split: split)
                guard case let .head(status, headers)? = out.first else { return XCTFail("no head") }
                XCTAssertEqual(status, 200)
                if headers["content-length"] != nil { XCTAssertEqual(headers["x-a"], "1, 2") }
                XCTAssertEqual(body(out), "hello")
                XCTAssertEqual(out.last, .end)
            }
        }
        XCTAssertEqual(try parts("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\n", method: "HEAD", split: 9).last, .end)
        XCTAssertEqual(try parts("HTTP/1.1 204 No Content\r\n\r\n", split: 9).last, .end)
    }

    func testRefusesBrokenAndTruncatedResponses() {
        let broken = [
            "HTTP/2 200 OK\r\n\r\n",
            "HTTP/1.1 abc\r\n\r\n",
            "HTTP/1.1 200 OK\r\nno colon\r\n\r\n",
            "HTTP/1.1 200 OK\r\nContent-Length: 5\r\nContent-Length: 6\r\n\r\nhello",
            "HTTP/1.1 200 OK\r\nContent-Length: +5\r\n\r\nhello",
            "HTTP/1.1 200 OK\r\nContent-Length: 6\r\n\r\nhello",
            "HTTP/1.1 200 OK\r\nTransfer-Encoding: gzip\r\n\r\nhello",
            "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n-2\r\nhe\r\n",
            "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nhello\r\n",
            "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n",
            "HTTP/1.1 200 OK\r\nContent-Le",
        ]
        for response in broken { XCTAssertThrowsError(try parts(response, split: 4096), response) }
    }

    func testRequestKeepsCallerHeadersAndRefusesInjectedOnes() throws {
        let url = try XCTUnwrap(URL(string: "https://k.e2e.invalid/api/a%20b?q=1%2B1"))
        let request = try SecureLinkHTTPRequest(
            method: "POST", url: url, headers: ["Authorization": "Bearer t", "Host": "evil", "content-length": "99"], body: Data("abc".utf8)
        )
        let lines = String(decoding: request.head, as: UTF8.self).components(separatedBy: "\r\n")
        XCTAssertEqual(lines[0], "POST /api/a%20b?q=1%2B1 HTTP/1.1")
        XCTAssertTrue(lines.contains("Authorization: Bearer t"))
        XCTAssertEqual(lines.filter { $0.lowercased().hasPrefix("host:") }, ["Host: companion"])
        XCTAssertEqual(lines.filter { $0.lowercased().hasPrefix("content-length:") }, ["Content-Length: 3"])
        XCTAssertThrowsError(try SecureLinkHTTPRequest(method: "GET", url: url, headers: ["X": "a\r\nB: c"], body: nil))
        XCTAssertThrowsError(try SecureLinkHTTPRequest(method: "GET /x", url: url, headers: [:], body: nil))
    }

    func testGunzip() throws {
        // `printf 'hello hello hello' | gzip -n`
        let zipped = Data(hex: "1f8b0800000000000003cb48cdc9c957c84090008088f9e511000000")
        XCTAssertEqual(String(decoding: try SecureLinkHTTP.gunzip(zipped), as: UTF8.self), "hello hello hello")
        XCTAssertThrowsError(try SecureLinkHTTP.gunzip(zipped.dropLast(3)))
        XCTAssertThrowsError(try SecureLinkHTTP.gunzip(Data("plain text, not gzip".utf8)))
    }
}
