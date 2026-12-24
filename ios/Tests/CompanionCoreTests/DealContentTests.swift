import Foundation
import XCTest
@testable import CompanionCore

final class DealContentTests: XCTestCase {
    private func streets(_ content: DealListContent) -> [[String]] {
        content.groups.map { $0.deals.map { DealAddress($0.deal.address).street } }
    }

    private func party(_ phone: String?, _ email: String? = nil) throws -> DealParty {
        let object: [String: Any] = ["id": "p", "role": "title", "name": "Flatirons", "phone": phone ?? NSNull(), "email": email ?? NSNull()]
        return try JSONDecoder().decode(DealParty.self, from: JSONSerialization.data(withJSONObject: object))
    }

    private func detail(_ status: String, _ deadlines: String = "", closing: String? = nil) throws -> DealDetail {
        let closing = closing.map { "\"\($0)\"" } ?? "null"
        return try JSONDecoder().decode(DealDetail.self, from: Data(#"""
        {"deal":{"id":"d","address":"1 A St","side":"buyer","status":"\#(status)","closingDate":\#(closing),"contractDate":null},"deadlines":[\#(deadlines)]}
        """#.utf8))
    }

    // MARK: - The list

    func testGroupsOpenDealsAndFinishedOnesApart() throws {
        let deals = try TodayFixture.decode(DealList.self, "deals-list").deals
        let open = DealListContent(deals, open: true), finished = DealListContent(deals, open: false)
        XCTAssertEqual(open.groups.map(\.status), [.underContract, .preContract])
        XCTAssertEqual(streets(open), [["1847 Larkspur Ln", "622 W Pine St"], ["1248 Magnolia Blvd"]])
        XCTAssertEqual(finished.groups.map(\.status), [.closed, .cancelled])
        XCTAssertEqual(streets(finished), [["90 Alder Ct"], ["3300 Osage St Unit 4"]])
    }

    func testFindsADealByEveryWordInAnyOrder() throws {
        let deals = try TodayFixture.decode(DealList.self, "deals-list").deals
        XCTAssertEqual(streets(DealListContent(deals, open: true, query: " boulder larkspur ")), [["1847 Larkspur Ln"]])
        XCTAssertEqual(streets(DealListContent(deals, open: true, query: "88213")), [["1847 Larkspur Ln"]])
        XCTAssertEqual(DealListContent(deals, open: true, query: "alder").groups, [])
    }

    func testShowsADealWhoseStatusItDoesNotKnow() throws {
        let list = try JSONDecoder().decode(DealList.self, from: Data(#"{"deals":[{"id":"d","address":"1 A St","side":"buyer","status":"paused"}]}"#.utf8))
        XCTAssertEqual(streets(DealListContent(list.deals, open: true)), [["1 A St"]])
        XCTAssertEqual(DealListContent(list.deals, open: false).groups, [])
    }

    // MARK: - One deal

    func testLaysOutADealsDates() throws {
        let rows = try TodayFixture.decode(DealDetail.self, "deal-detail").dates(now: TodayFixture.now, timeZone: TodayFixture.denver)
        XCTAssertEqual(rows.map(\.name), [
            .contract, .deadline("Earnest money"), .deadline("HOA documents review"), .deadline("Inspection objection"),
            .deadline("Appraisal"), .deadline("Loan objection"), .closing,
        ])
        XCTAssertEqual(rows.map(\.state), [.done, .done, .waived, .overdue, .ahead, .ahead, .ahead])
    }

    func testTurnsADeadlineOverdueAtItsTimeWhereTheDealIs() throws {
        let deadline = #"{"id":"x","label":"Title","dueDate":"2026-11-20","dueTime":"08:30","status":"open","kind":"title"}"#
        let detail = try detail("under_contract", deadline)
        XCTAssertEqual(detail.dates(now: TodayFixture.now, timeZone: TodayFixture.denver).map(\.state), [.overdue])
        XCTAssertEqual(detail.dates(now: TodayFixture.now.addingTimeInterval(-60), timeZone: TodayFixture.denver).map(\.state), [.today])
    }

    func testCallsNobodyLateOnADealThatIsOver() throws {
        let deadline = #"{"id":"x","label":"Title","dueDate":"2026-11-01","dueTime":null,"status":"open","kind":"title"}"#
        let closed = try detail("closed", deadline, closing: "2026-11-10").dates(now: TodayFixture.now, timeZone: TodayFixture.denver)
        XCTAssertEqual(closed.map(\.state), [.passed, .done])
    }

    func testShowsAClosingOnceWhenItIsAlsoADeadline() throws {
        let kept = #"{"id":"c","label":"Closing","dueDate":"2026-12-11","dueTime":"10:00","status":"open","kind":"closing"}"#
        XCTAssertEqual(try detail("under_contract", kept, closing: "2026-12-11").dates(now: TodayFixture.now, timeZone: TodayFixture.denver).map(\.id), ["c"])
        let waived = kept.replacingOccurrences(of: "open", with: "waived")
        XCTAssertEqual(try detail("under_contract", waived, closing: "2026-12-11").dates(now: TodayFixture.now, timeZone: TodayFixture.denver).map(\.id), ["c", "closing"])
    }

    // MARK: - People

    func testDialsTheNumberAsWritten() throws {
        XCTAssertEqual(try party("(303) 555-0110").callURL?.absoluteString, "tel:3035550110")
        XCTAssertEqual(try party("+1 303.555.0142").callURL?.absoluteString, "tel:+13035550142")
        XCTAssertEqual(try party("303-555-0142 x12").callURL?.absoluteString, "tel:3035550142,12")
        for phone in ["ask Sam", "", "555", nil] { XCTAssertNil(try party(phone).callURL) }
    }

    func testWritesToAnAddressAndNothingElse() throws {
        XCTAssertEqual(try party(nil, "closings+boulder@example.com").mailURL?.absoluteString, "mailto:closings+boulder@example.com")
        XCTAssertEqual(try party(nil, "a?bcc=x@example.com").mailURL?.query, nil)
        for email in ["not an address", "a@example.com, b@example.com", nil] { XCTAssertNil(try party(nil, email).mailURL) }
    }

    func testOpensOnlyAWebLinkToTheTransaction() throws {
        func link(_ text: String) throws -> URL? {
            try JSONDecoder().decode(Deal.self, from: JSONSerialization.data(withJSONObject: ["id": "d", "address": "1", "side": "buyer", "status": "closed", "transactionUrl": text])).transactionLink
        }
        XCTAssertEqual(try link("https://ctm.example/deals/88213")?.host, "ctm.example")
        for text in ["javascript:alert(1)", "tel:911", "file:///etc/passwd", "88213", ""] { XCTAssertNil(try link(text), text) }
    }
}
