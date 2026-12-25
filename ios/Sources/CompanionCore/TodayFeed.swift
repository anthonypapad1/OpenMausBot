// When Today reads, and which answer it shows.
import Foundation

public struct TodayRead<Value> {
    public var value: Value?
    /// Why the last read failed; `value` is still the last one that arrived.
    public var failure: TodayFailure?
    /// When `value` arrived.
    public var arrivedAt: Date?

    public init(value: Value? = nil, failure: TodayFailure? = nil, arrivedAt: Date? = nil) {
        self.value = value
        self.failure = failure
        self.arrivedAt = arrivedAt
    }
}

/// One thing read again and again, showing only its newest answer.
@MainActor
public final class LatestRead<Value: Sendable> {
    public private(set) var current = TodayRead<Value>()
    public var changed: () -> Void = {}

    private let read: @MainActor () async throws -> Value
    private let now: () -> Date
    private var sent = 0
    private var shown = 0
    private var reading: Task<Void, Never>?
    private var queued: Task<Void, Never>?

    public init(now: @escaping () -> Date = Date.init, read: @escaping @MainActor () async throws -> Value) {
        self.now = now
        self.read = read
    }

    /// Reads now; a read already on its way is shared rather than sent twice. `fresh` is for a moment something may
    /// just have changed: a read sent before it can't show the change, so one more goes out after it, shared by every
    /// fresh ask. The read outlives a caller that is cancelled, such as a pull-to-refresh let go early.
    public func refresh(fresh: Bool = false) async {
        await task(fresh: fresh).value
    }

    private func task(fresh: Bool) -> Task<Void, Never> {
        guard let reading else { return send() }
        guard fresh else { return reading }
        if let queued { return queued }
        let next = Task {
            await reading.value
            queued = nil
            await task(fresh: false).value
        }
        queued = next
        return next
    }

    private func send() -> Task<Void, Never> {
        sent += 1
        let number = sent
        let task = Task {
            let answer: Result<Value, Error>
            do { answer = .success(try await read()) } catch { answer = .failure(error) }
            reading = nil
            land(answer, number: number)
        }
        reading = task
        return task
    }

    private func land(_ answer: Result<Value, Error>, number: Int) {
        guard number >= shown else { return }
        switch answer {
        case let .success(value):
            shown = number
            current = TodayRead(value: value, failure: nil, arrivedAt: now())
        case let .failure(error):
            current.failure = (error as? APIError)?.todayFailure ?? .unreachable
        }
        changed()
    }
}

/// Which Desks are waiting on the person and which are working, so a change of either can be told from the roster.
public struct DeskStates: Hashable, Sendable {
    public let waiting: [String]
    public let working: Set<String>

    public init(_ bots: [Bot]) {
        var waiting: [String] = []
        var working: Set<String> = []
        for bot in bots {
            Self.add(bot.id, activity: bot.activity, busy: bot.busy, to: &waiting, &working)
            for task in bot.tasks ?? [] {
                Self.add(task.threadId, activity: task.activity, busy: task.busy, to: &waiting, &working)
            }
        }
        self.waiting = waiting
        self.working = working
    }

    private static func add(_ id: String, activity: String?, busy: Bool?, to waiting: inout [String], _ working: inout Set<String>) {
        if activity == "waiting-on-you" {
            waiting.append(id)
        } else if activity == "working" || busy == true {
            working.insert(id)
        }
    }

    /// Something that was working no longer is. A turn is how deals and work change, so the day is read again.
    public func finishedWork(since earlier: DeskStates) -> Bool {
        !earlier.working.isSubset(of: working)
    }
}

/// The two reads behind Today, kept current together.
@MainActor
public final class TodayFeed {
    public static let pollSeconds: UInt64 = 60

    public var deals: TodayRead<DealTodayView> { dealsRead.current }
    public var report: TodayRead<TodayReport> { reportRead.current }

    private let dealsRead: LatestRead<DealTodayView>
    private let reportRead: LatestRead<TodayReport>
    private var desks: DeskStates?

    /// `client` is asked before each read, so a read goes to whichever address the app is using by then.
    public init(client: @escaping @MainActor () -> CompanionClient?, now: @escaping () -> Date = Date.init, changed: @escaping () -> Void) {
        dealsRead = LatestRead(now: now) {
            guard let client = client() else { throw APIError.transport("This computer is offline.") }
            do {
                return try await client.dealsToday()
            } catch let error as APIError where error.lacksAdminScope {
                return .withheld(now: now())
            }
        }
        reportRead = LatestRead(now: now) {
            guard let client = client() else { throw APIError.transport("This computer is offline.") }
            return try await client.todayReport(since: DealDates.startOfYesterday(now()))
        }
        dealsRead.changed = changed
        reportRead.changed = changed
    }

    public func refresh(fresh: Bool = false) async {
        async let deals: Void = dealsRead.refresh(fresh: fresh)
        async let report: Void = reportRead.refresh(fresh: fresh)
        _ = await (deals, report)
    }

    /// The roster changed: a finished turn reads both again, and a Desk that starts or stops waiting on the person
    /// changes only what the Desks need.
    public func desksChanged(to next: DeskStates) async {
        let previous = desks
        desks = next
        guard let last = previous, last != next else { return }
        if next.finishedWork(since: last) {
            await refresh(fresh: true)
        } else if next.waiting != last.waiting {
            await reportRead.refresh(fresh: true)
        }
    }
}
