import Foundation
import XCTest
@testable import CompanionCore

final class TodayContentTests: XCTestCase {
    private let us = Locale(identifier: "en_US")

    /// The Desks named in the fixtures, by the ids the fixtures use for them.
    private func desks(_ report: TodayReport) throws -> [Bot] {
        let inbox = try XCTUnwrap(report.needsYou.first { $0.kind == .signedOut }?.deskId)
        let marketing = try XCTUnwrap(report.needsYou.first { $0.kind == .question }?.deskId)
        return try TodayFixture.desks(["deal": "Deal Desk", "\(inbox)": "Inbox Desk", "\(marketing)": "Marketing Desk"])
    }

    private func need(_ json: String) throws -> DealNeed { try JSONDecoder().decode(DealNeed.self, from: Data(json.utf8)) }

    private func deadline(_ id: String, _ day: String, _ time: String?, overdue: Bool, side: String = "buyer", status: String = "under_contract") -> String {
        let time = time.map { "\"\($0)\"" } ?? "null"
        return #"{"type":"deadline","dealId":"d","address":"1 A St, Boulder","side":"\#(side)","dealStatus":"\#(status)","overdue":\#(overdue),"deadline":{"id":"\#(id)","label":"\#(id)","dueDate":"\#(day)","dueTime":\#(time),"status":"open","kind":"other"}}"#
    }

    private func content(_ needs: [String]) throws -> TodayContent {
        let day = try JSONDecoder().decode(DealTodayView.self, from: Data(#"{"today":"2026-11-20","needsYou":[\#(needs.joined(separator: ","))]}"#.utf8))
        return TodayContent(deals: day, report: nil, desks: [])
    }

    // MARK: - Needs you

    func testPutsDueDealsThenDesksThenSignatures() throws {
        let report = try TodayFixture.decode(TodayReport.self, "today-report")
        let content = TodayContent(deals: try TodayFixture.decode(DealTodayView.self, "deals-today"), report: report, desks: try desks(report))
        let words: [String] = content.needs.map {
            switch $0 {
            case let .deal(card): return card.title
            case let .desk(item, name): return "\(name) \(item.kind.rawValue)"
            }
        }
        XCTAssertEqual(words, ["Inspection objection", "Title objection", "Inbox Desk signed-out", "Marketing Desk question", "Lead-based paint disclosure"])
        XCTAssertEqual(Set(content.needs.map(\.id)).count, 5)
        XCTAssertTrue(content.complete)
    }

    func testOrdersDeadlinesWhateverOrderTheyArriveIn() throws {
        let document = #"{"type":"document","dealId":"d","address":"1 A St","document":{"id":"doc","name":"Disclosure","status":"needs_signature","required":true}}"#
        let content = try content([
            document,
            deadline("late", "2026-11-20", "17:00", overdue: false),
            deadline("old", "2026-11-17", nil, overdue: true),
            deadline("early", "2026-11-20", "09:00", overdue: false),
            deadline("yesterday", "2026-11-19", nil, overdue: true),
        ])
        XCTAssertEqual(content.needs.map(\.id), ["deadline:old", "deadline:yesterday", "deadline:early", "deadline:late", "document:doc"])
        XCTAssertFalse(content.complete)
    }

    func testGivesAListingBeforeItsContractToListingDesk() throws {
        XCTAssertEqual(DeskNames.deadline(side: .seller, status: .preContract), "Listing Desk")
        XCTAssertEqual(DeskNames.deadline(side: .seller, status: .underContract), "Deal Desk")
        XCTAssertEqual(DeskNames.deadline(side: .buyer, status: .preContract), "Deal Desk")
        XCTAssertEqual(DeskNames.deadline(side: .both, status: .preContract), "Deal Desk")
    }

    func testFindsADeskByNameButNeverAHiddenOne() throws {
        var desks = try TodayFixture.desks(["old": "Deal Desk", "new": " deal desk "])
        desks[0].hidden = true
        XCTAssertEqual(desks.desk(named: "Deal Desk")?.id, "new")
        XCTAssertNil(desks.desk(named: "Compliance Desk"))
    }

    func testLeavesOutTeammatesMessagesAndDesksThisPhoneCannotSee() throws {
        let report = try JSONDecoder().decode(TodayReport.self, from: Data(#"""
        {"needsYou":[
          {"kind":"message","id":"m","at":1,"botId":"a","threadId":"t","from":"Ada","text":"hi"},
          {"kind":"question","id":"q","at":1,"botId":"elsewhere","threadId":"t","text":"?"},
          {"kind":"question","id":"q","at":1,"botId":"a","threadId":"t","text":"Send it?","approval":true},
          {"kind":"something-new","id":"n","at":1,"botIds":["a"]}
        ]}
        """#.utf8))
        let content = TodayContent(deals: nil, report: report, desks: try TodayFixture.desks(["a": "Deal Desk"]))
        XCTAssertEqual(content.needs.map(\.id), ["question:q", "unknown:n"])
    }

    // MARK: - Done for you

    func testMergesDealNotesWithOtherWorkNewestFirst() throws {
        let report = try TodayFixture.decode(TodayReport.self, "today-report")
        let content = TodayContent(deals: try TodayFixture.decode(DealTodayView.self, "deals-today"), report: report, desks: try desks(report))
        XCTAssertEqual(content.done.map(\.text), [
            "Morning inbox sweep", "Asked the title company for the updated commitment.", "Sent the earnest money receipt to Front Range Lending.",
        ])
        XCTAssertEqual(content.done.map(\.place), ["", "622 W Pine St", "1847 Larkspur Ln"])
        XCTAssertEqual(content.done.map { $0.dealId == nil }, [true, false, false])
    }

    func testSaysTheSameWorkOnce() throws {
        let day = try JSONDecoder().decode(DealTodayView.self, from: Data(#"""
        {"today":"2026-11-20","needsYou":[],"recentActivity":[{"dealId":"d","address":"1 A St","activity":{"id":"act","botId":"a","botName":"Deal Desk","summary":"Noted","at":1000000}}]}
        """#.utf8))
        let report = try JSONDecoder().decode(TodayReport.self, from: Data(#"""
        {"needsYou":[],"lines":[
          {"id":"same","at":1200000,"botId":"a","title":"Same turn","ok":true,"startedBy":"schedule","outcomes":{}},
          {"id":"later","at":1300001,"botId":"a","title":"Later","ok":true,"startedBy":"schedule","outcomes":{}},
          {"id":"chat","at":1400000,"botId":"a","title":"A reply","ok":true,"startedBy":"person","outcomes":{}},
          {"id":"made","at":1500000,"botId":"a","title":"Made it","ok":true,"startedBy":"person","outcomes":{"email":1}},
          {"id":"failed","at":1600000,"botId":"a","title":"Broke","ok":false,"startedBy":"schedule","outcomes":{}}
        ]}
        """#.utf8))
        let content = TodayContent(deals: day, report: report, desks: try TodayFixture.desks(["a": "Deal Desk"]))
        XCTAssertEqual(content.done.map(\.id), ["made", "later", "act"])
    }

    func testShowsAMembersDayWithoutCallingItEmpty() {
        let day = DealTodayView.withheld(now: TodayFixture.now, timeZone: TodayFixture.denver)
        XCTAssertEqual(day.today, "2026-11-20")
        XCTAssertTrue(TodayContent(deals: day, report: nil, desks: []).dealsWithheld)
    }

    // MARK: - Dates

    func testSaysADealsDayAsThatDay() {
        XCTAssertEqual(DealDates.long("2026-11-20", locale: us), "Friday, November 20")
        XCTAssertEqual(DealDates.short("2026-11-19", locale: us), "Thu, Nov 19")
        XCTAssertEqual(DealDates.withYear("2026-12-11", locale: us), "Dec 11, 2026")
        XCTAssertEqual(DealDates.weekday("2026-11-23", locale: us), "Mon")
        XCTAssertEqual(DealDates.number("2026-11-03", locale: us), "3")
        for day in ["soon", "2026-02-30", "", "2026-11"] { XCTAssertEqual(DealDates.long(day, locale: us), day) }
    }

    func testSaysATimeInThePersonsLocale() {
        let spaced = { (text: String) in text.replacingOccurrences(of: "\u{202F}", with: " ") }
        XCTAssertEqual(spaced(DealDates.time("17:00", locale: us)), "5:00 PM")
        XCTAssertEqual(DealDates.time("17:00", locale: Locale(identifier: "en_GB")), "17:00")
        XCTAssertEqual(DealDates.time("noon", locale: us), "noon")
        XCTAssertEqual(spaced(DealDates.shortWithTime("2026-11-19", "17:00", locale: us)), "Thu, Nov 19, 5:00 PM")
        XCTAssertEqual(DealDates.shortWithTime("2026-11-19", nil, locale: us), "Thu, Nov 19")
    }

    func testSaysHowFarAwayADayIs() {
        XCTAssertEqual(DealDates.away(days: 1, locale: us), "tomorrow")
        XCTAssertEqual(DealDates.away(days: 4, locale: us), "in 4 days")
    }

    func testSaysHowLongAgoWorkWasDone() {
        func ago(_ seconds: Double) -> String {
            DealDates.ago((TodayFixture.now.timeIntervalSince1970 - seconds) * 1_000, now: TodayFixture.now, locale: us, timeZone: TodayFixture.denver)
        }
        XCTAssertEqual(ago(-30), "now")
        XCTAssertEqual(ago(10), "now")
        XCTAssertEqual(ago(50), "1 minute ago")
        XCTAssertEqual(ago(2 * 3_600), "2 hours ago")
        XCTAssertEqual(ago(26 * 3_600), "yesterday")
        XCTAssertEqual(ago(10 * 86_400), "Nov 10")
    }

    func testGreetsByTheHourWhereTheDealsAre() {
        XCTAssertEqual([4, 5, 11, 12, 16, 17, 23, 0].map(DayPart.init(hour:)), [.evening, .morning, .morning, .afternoon, .afternoon, .evening, .evening, .evening])
        XCTAssertEqual(DealDates.hour(of: TodayFixture.now, in: "America/Denver"), 8)
        XCTAssertEqual(DealDates.hour(of: TodayFixture.now, in: "Mars/Olympus"), Calendar.current.component(.hour, from: TodayFixture.now))
    }

    func testReadsTheReportFromTheStartOfYesterday() {
        let start = DealDates.startOfYesterday(TodayFixture.now, in: TodayFixture.denver)
        XCTAssertEqual(DealDates.day(of: start, in: TodayFixture.denver), "2026-11-19")
        XCTAssertEqual(DealDates.clock(of: start, in: TodayFixture.denver), "00:00")
    }

    func testSplitsAnAddress() {
        XCTAssertEqual(DealAddress("1847 Larkspur Ln, Boulder, CO 80304").street, "1847 Larkspur Ln")
        XCTAssertEqual(DealAddress("1847 Larkspur Ln, Boulder, CO 80304").place, "Boulder, CO 80304")
        XCTAssertEqual(DealAddress("Lot 4").street, "Lot 4")
        XCTAssertEqual(DealAddress("Lot 4").place, "")
    }
}
