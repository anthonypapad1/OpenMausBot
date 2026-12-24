import Foundation
import XCTest
@testable import CompanionCore

/// Answers reads one at a time, in the order the test chooses.
@MainActor
private final class HeldReads {
    private(set) var asked = 0
    private var waiting: [CheckedContinuation<Int, Error>] = []

    func read() async throws -> Int {
        asked += 1
        return try await withCheckedThrowingContinuation { waiting.append($0) }
    }

    func answer(_ value: Int) { waiting.removeFirst().resume(returning: value) }
    func fail(_ error: Error) { waiting.removeFirst().resume(throwing: error) }

    func until(asked count: Int) async {
        for _ in 0..<1_000 where asked < count { await Task.yield() }
        XCTAssertEqual(asked, count)
    }

    func settle() async {
        for _ in 0..<50 { await Task.yield() }
    }
}

@MainActor
final class TodayFeedTests: XCTestCase {
    private struct Offline: Error {}

    func testSharesAReadAlreadyOnItsWay() async {
        let held = HeldReads()
        let latest = LatestRead(read: held.read)
        let first = Task { await latest.refresh() }
        let second = Task { await latest.refresh() }
        await held.until(asked: 1)
        await held.settle()
        held.answer(1)
        await first.value
        await second.value
        XCTAssertEqual(held.asked, 1)
        XCTAssertEqual(latest.current.value, 1)
    }

    func testSendsOneMoreReadForEveryFreshAskTogether() async {
        let held = HeldReads()
        let latest = LatestRead(read: held.read)
        let first = Task { await latest.refresh() }
        await held.until(asked: 1)
        let fresh = [Task { await latest.refresh(fresh: true) }, Task { await latest.refresh(fresh: true) }]
        await held.settle()
        XCTAssertEqual(held.asked, 1)
        held.answer(1)
        await held.until(asked: 2)
        XCTAssertEqual(latest.current.value, 1)
        held.answer(2)
        await first.value
        for task in fresh { await task.value }
        XCTAssertEqual(held.asked, 2)
        XCTAssertEqual(latest.current.value, 2)
    }

    func testKeepsTheLastAnswerWhenAReadFailsAndSaysSo() async {
        let held = HeldReads()
        let arrived = Date(timeIntervalSince1970: 100)
        let latest = LatestRead(now: { arrived }, read: held.read)
        var changes = 0
        latest.changed = { changes += 1 }

        let first = Task { await latest.refresh() }
        await held.until(asked: 1)
        held.answer(1)
        await first.value
        let second = Task { await latest.refresh() }
        await held.until(asked: 2)
        held.fail(Offline())
        await second.value
        XCTAssertEqual(latest.current.value, 1)
        XCTAssertEqual(latest.current.failure, .unreachable)
        XCTAssertEqual(TodayPhase(latest.current), .ready(staleSince: arrived))

        let third = Task { await latest.refresh() }
        await held.until(asked: 3)
        held.answer(3)
        await third.value
        XCTAssertEqual(latest.current.value, 3)
        XCTAssertNil(latest.current.failure)
        XCTAssertEqual(TodayPhase(latest.current), .ready(staleSince: nil))
        XCTAssertEqual(changes, 3)
    }

    func testFinishesAReadWhoseAskerWasCancelled() async {
        let held = HeldReads()
        let latest = LatestRead(read: held.read)
        let pull = Task { await latest.refresh() }
        await held.until(asked: 1)
        pull.cancel()
        held.answer(5)
        await pull.value
        XCTAssertEqual(latest.current.value, 5)
        XCTAssertNil(latest.current.failure)
    }

    func testSaysAnOfflineComputerIsUnreachable() async {
        let feed = TodayFeed(client: { nil }, changed: {})
        await feed.refresh()
        XCTAssertEqual(TodayPhase(deals: feed.deals, report: feed.report), .failed(.unreachable))
    }

    func testMarksTheDayStaleWhenOnlyTheDesksReportFails() throws {
        let day = try TodayFixture.decode(DealTodayView.self, "deals-today")
        let deals = TodayRead(value: day, arrivedAt: Date(timeIntervalSince1970: 10))
        XCTAssertEqual(TodayPhase(deals: deals, report: TodayRead(failure: .unreachable)), .ready(staleSince: Date(timeIntervalSince1970: 10)))
        XCTAssertEqual(TodayPhase(deals: deals, report: TodayRead()), .ready(staleSince: nil))
        XCTAssertEqual(TodayPhase(deals: TodayRead(), report: TodayRead(failure: .unreachable)), .loading)
    }

    func testReadsBothAfterATurnAndOnlyTheReportWhenADeskStartsWaiting() async throws {
        var asked = 0
        let feed = TodayFeed(client: { asked += 1; return nil }, changed: {})
        func become(_ activity: String) async throws -> Int {
            asked = 0
            var bot = try XCTUnwrap(try TodayFixture.desks(["b": "Deal Desk"]).first)
            bot.activity = activity
            await feed.desksChanged(to: DeskStates([bot]))
            return asked
        }
        let first = try await become("working"), same = try await become("working")
        let finished = try await become("idle"), waiting = try await become("waiting-on-you"), started = try await become("working")
        XCTAssertEqual([first, same, finished, waiting, started], [0, 0, 2, 1, 1])
    }

    func testReadsAgainWhenADeskStopsWorkingOrStartsWaiting() throws {
        func desks(_ activity: String, busy: Bool = false) throws -> DeskStates {
            var bot = try XCTUnwrap(try TodayFixture.desks(["b": "Deal Desk"]).first)
            bot.activity = activity
            bot.busy = busy
            return DeskStates([bot])
        }
        let working = try desks("working"), idle = try desks("idle"), waiting = try desks("waiting-on-you")
        XCTAssertTrue(idle.finishedWork(since: working))
        XCTAssertTrue(waiting.finishedWork(since: working))
        XCTAssertFalse(working.finishedWork(since: idle))
        XCTAssertFalse(idle.finishedWork(since: waiting))
        XCTAssertNotEqual(waiting.waiting, idle.waiting)
        XCTAssertEqual(try desks("no-signal", busy: true).working, ["b"])
    }
}

extension TodayFixture {
    static func desks(_ names: KeyValuePairs<String, String>) throws -> [Bot] {
        try names.map { id, name in
            try JSONDecoder().decode(Bot.self, from: Data(#"""
            {"id":"\#(id)","threadId":"t-\#(id)","name":"\#(name)","title":"","description":"","notifications":true,"color":"blue",
             "unread":false,"modelSelection":{"instanceId":"claude","model":"m"},"createdAt":1}
            """#.utf8))
        }
    }
}
