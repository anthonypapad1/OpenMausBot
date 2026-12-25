#if DEBUG
import Foundation

/// Answers Today's reads from TodayPreview.json, so the screen can be looked
/// at with no computer. The sample day moves to the day it is shown on.
final class TodayPreviewProtocol: URLProtocol {
    private static let sampleDay = "2026-11-20"

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        guard request.httpMethod == "GET", let url = request.url, let body = Self.answers[url.path],
              let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])
        else {
            client?.urlProtocol(self, didFailWithError: URLError(.resourceUnavailable))
            return
        }
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: body)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}

    private static let answers: [String: Data] = {
        let days = DateFormatter()
        days.locale = Locale(identifier: "en_US_POSIX")
        days.dateFormat = "yyyy-MM-dd"
        guard let url = Bundle.main.url(forResource: "TodayPreview", withExtension: "json"),
              var text = try? String(contentsOf: url, encoding: .utf8),
              let sample = days.date(from: sampleDay),
              let found = try? NSRegularExpression(pattern: #"\b2026-\d\d-\d\d\b"#)
        else { return [:] }
        let calendar = Calendar.current
        let shift = calendar.dateComponents([.day], from: sample, to: calendar.startOfDay(for: Date())).day ?? 0
        for match in found.matches(in: text, range: NSRange(text.startIndex..., in: text)).reversed() {
            guard let range = Range(match.range, in: text), let day = days.date(from: String(text[range])),
                  let moved = calendar.date(byAdding: .day, value: shift, to: day)
            else { continue }
            text.replaceSubrange(range, with: days.string(from: moved))
        }
        guard let all = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return [:] }
        return all.compactMapValues { try? JSONSerialization.data(withJSONObject: $0) }
    }()
}
#endif
