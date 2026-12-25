import Foundation
import XCTest
@testable import CompanionCore

private final class TodayRequestStub: URLProtocol {
    static var responseBody = Data()
    static var statusCode = 200
    static var capturedRequest: URLRequest?

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        Self.capturedRequest = request
        let response = HTTPURLResponse(
            url: request.url!, statusCode: Self.statusCode, httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": "application/json"]
        )!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Self.responseBody)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

/// The fixtures are answers of the real deal store and today route on Friday, November 20, 2026, 8:30 in Denver.
enum TodayFixture {
    static let now = Date(timeIntervalSince1970: 1_795_188_600)
    static let denver = TimeZone(identifier: "America/Denver")!

    static func data(_ name: String) throws -> Data {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "Fixtures/\(name)", withExtension: "json"))
        return try Data(contentsOf: url)
    }

    static func decode<Value: Decodable>(_ type: Value.Type, _ name: String) throws -> Value {
        try JSONDecoder().decode(type, from: data(name))
    }
}

final class TodayClientTests: XCTestCase {
    private var session: URLSession!
    private var client: CompanionClient!

    override func setUp() {
        super.setUp()
        TodayRequestStub.responseBody = Data()
        TodayRequestStub.statusCode = 200
        TodayRequestStub.capturedRequest = nil
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [TodayRequestStub.self]
        session = URLSession(configuration: configuration)
        client = CompanionClient(
            connection: Connection(name: "Test", host: "127.0.0.1", port: 8810), token: "paired-token", session: session
        )
    }

    override func tearDown() {
        session?.invalidateAndCancel()
        session = nil
        client = nil
        super.tearDown()
    }

    private func sent(_ path: String, query: String? = nil) throws {
        let request = try XCTUnwrap(TodayRequestStub.capturedRequest)
        XCTAssertEqual(request.httpMethod, "GET")
        XCTAssertEqual(request.url?.path, path)
        XCTAssertEqual(request.url?.query, query)
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer paired-token")
    }

    func testReadsTheDayOfDeals() async throws {
        TodayRequestStub.responseBody = try TodayFixture.data("deals-today")
        let day = try await client.dealsToday()
        try sent("/api/deals/today")
        XCTAssertEqual(day.today, "2026-11-20")
        XCTAssertEqual(day.timeZone, "America/Denver")
        XCTAssertEqual(day.needsYou.count, 3)
        XCTAssertEqual(day.comingUp.map(\.daysAway), [1, 4, 5])
        XCTAssertEqual(day.recentActivity.first?.activity.botName, "Deal Desk")
        XCTAssertFalse(day.dealsWithheld)
    }

    func testReadsTheDealListByFilter() async throws {
        TodayRequestStub.responseBody = try TodayFixture.data("deals-list")
        let deals = try await client.deals(.all)
        try sent("/api/deals", query: "status=all")
        XCTAssertEqual(deals.count, 5)
        XCTAssertEqual(deals.first { $0.deal.address.hasPrefix("1847") }?.nextDeadline?.label, "Inspection objection")
        XCTAssertEqual(deals.first { $0.deal.address.hasPrefix("3300") }?.deal.status, .cancelled)
    }

    func testReadsOneDeal() async throws {
        TodayRequestStub.responseBody = try TodayFixture.data("deal-detail")
        let detail = try await client.deal(id: "deal-0a1b2c3d4e5f")
        try sent("/api/deals/deal-0a1b2c3d4e5f")
        XCTAssertEqual(detail.deal.price, 875_000)
        XCTAssertEqual(detail.parties.map(\.role), [.buyer, .lender, .title, .listingAgent])
        XCTAssertEqual(detail.documents.map(\.status), [.signed, .needsSignature, .missing, .received])
        XCTAssertEqual(detail.deadlines.count, 5)
        XCTAssertEqual(detail.recentActivity.count, 1)
    }

    func testNeverSendsADealIdThatIsAPath() async {
        for id in ["", "../config", "today/x", "deal 1"] {
            do {
                _ = try await client.deal(id: id)
                XCTFail("expected badURL for \(id)")
            } catch APIError.badURL {
            } catch {
                XCTFail("unexpected error: \(error)")
            }
        }
        XCTAssertNil(TodayRequestStub.capturedRequest)
    }

    func testReadsTheReportSinceATime() async throws {
        TodayRequestStub.responseBody = try TodayFixture.data("today-report")
        let report = try await client.todayReport(since: Date(timeIntervalSince1970: 1_795_102_200.25))
        try sent("/api/today", query: "since=1795102200250")
        XCTAssertEqual(report.needsYou.map(\.kind), [.signedOut, .question])
        XCTAssertEqual(report.lines.filter(\.isWork).map(\.title), ["Morning inbox sweep"])
    }

    func testReadsWhatNeedsThePersonAlone() async throws {
        TodayRequestStub.responseBody = try TodayFixture.data("needs-you")
        let items = try await client.needsYou()
        try sent("/api/needs-you")
        XCTAssertEqual(items.map(\.kind), [.signedOut, .question])
        XCTAssertFalse(items.contains { $0.deskId.isEmpty })
        XCTAssertEqual(items.last?.text, "Use the twilight photo for the Magnolia listing?")
    }

    @MainActor
    func testShowsADayWithoutDealsToATeamMember() async throws {
        TodayRequestStub.statusCode = 403
        TodayRequestStub.responseBody = Data(#"{"error":"forbidden: this session lacks the admin scope"}"#.utf8)
        let feed = TodayFeed(client: { [client] in client }, now: { TodayFixture.now }, changed: {})
        await feed.refresh()
        XCTAssertEqual(feed.deals.value?.dealsWithheld, true)
        XCTAssertNil(feed.deals.failure)
        XCTAssertNil(feed.report.value)
    }

    func testTellsWhyAReadDidNotAnswer() async {
        let cases: [(Int, String, TodayFailure)] = [
            (403, "forbidden: this session lacks the admin scope", .withheld),
            (403, "forbidden: invalid companion request", .unreachable),
            (404, "no route: GET /api/deals/today", .olderComputer),
            (404, "deal not found", .gone),
            (502, "upstream", .unreachable),
        ]
        for (status, message, expected) in cases {
            TodayRequestStub.statusCode = status
            TodayRequestStub.responseBody = Data(#"{"error":"\#(message)"}"#.utf8)
            do {
                _ = try await client.dealsToday()
                XCTFail("expected a refusal")
            } catch {
                XCTAssertEqual((error as? APIError)?.todayFailure, expected, message)
            }
        }
    }

    // MARK: - A computer newer or older than this app

    func testKeepsTheRowsItCanRead() throws {
        let day = try JSONDecoder().decode(DealTodayView.self, from: Data(#"""
        {"today":"2026-11-20","needsYou":[
          {"type":"inspection","dealId":"d"},
          {"type":"deadline","dealId":"d","address":"1 A St","side":"landlord","dealStatus":"paused","overdue":true,
           "deadline":{"id":"x","label":"Radon","dueDate":"2026-11-19","dueTime":null,"status":"snoozed","kind":"radon"}},
          7
        ]}
        """#.utf8))
        XCTAssertEqual(day.needsYou.count, 1)
        guard case let .deadline(due)? = day.needsYou.first else { return XCTFail("expected the deadline") }
        XCTAssertEqual(due.side, .unknown)
        XCTAssertEqual(due.dealStatus, .unknown)
        XCTAssertTrue(due.dealStatus.isOpen)
        XCTAssertEqual(due.deadline.status, .unknown)
        XCTAssertEqual(day.comingUp, [])
    }

    func testRefusesAnAnswerThatIsNotADay() {
        XCTAssertThrowsError(try JSONDecoder().decode(DealTodayView.self, from: Data(#"{"error":"nope"}"#.utf8)))
        XCTAssertThrowsError(try JSONDecoder().decode(TodayReport.self, from: Data(#"{"lines":[]}"#.utf8)))
        XCTAssertThrowsError(try JSONDecoder().decode(DealList.self, from: Data("{}".utf8)))
    }
}
