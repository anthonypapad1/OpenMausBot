// What Today shows, worked out from the two reads and the roster.
import Foundation

/// Where tapping something on Today leads.
public struct DeskDestination: Hashable, Sendable {
    public let botId: String
    /// The conversation that asked; nil opens the one the Desk is on.
    public let threadId: String?

    public init(botId: String, threadId: String? = nil) {
        self.botId = botId
        self.threadId = threadId
    }
}

public enum DeskNames {
    public static let deal = "Deal Desk"
    public static let listing = "Listing Desk"
    public static let compliance = "Compliance Desk"

    /// Whose a deadline is. A seller's deal before its contract is a listing still being prepared, which is Listing
    /// Desk's work; every other deadline is the contract's and Deal Desk's.
    public static func deadline(side: DealSide, status: DealStatus) -> String {
        side == .seller && status == .preContract ? listing : deal
    }
}

extension Array where Element == Bot {
    /// The Desk of this name, never a hidden one.
    public func desk(named name: String) -> Bot? {
        let wanted = name.trimmingCharacters(in: .whitespaces).lowercased()
        return first { $0.hidden != true && $0.name.trimmingCharacters(in: .whitespaces).lowercased() == wanted }
    }
}

/// "1847 Larkspur Ln" of "1847 Larkspur Ln, Boulder, CO 80304", and the rest of it.
public struct DealAddress: Hashable, Sendable {
    public let street: String
    public let place: String

    public init(_ address: String) {
        let parts = address.split(separator: ",", maxSplits: 1, omittingEmptySubsequences: false)
        let first = parts.first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
        street = first.isEmpty ? address : first
        place = first.isEmpty || parts.count < 2 ? "" : parts[1].trimmingCharacters(in: .whitespaces)
    }
}

/// A deadline or a signature that needs the person.
public struct DealCard: Hashable, Identifiable, Sendable {
    public enum State: Hashable, Sendable { case overdue, dueToday, signature }

    public let id: String
    public let dealId: String
    public let address: DealAddress
    public let deskName: String
    public let title: String
    public let state: State
    public let day: String?
    public let time: String?

    init(_ need: DealNeed) {
        switch need {
        case let .deadline(due):
            id = "deadline:\(due.deadline.id)"
            dealId = due.dealId
            address = DealAddress(due.address)
            deskName = DeskNames.deadline(side: due.side, status: due.dealStatus)
            title = due.deadline.label
            state = due.overdue == true ? .overdue : .dueToday
            day = due.deadline.dueDate
            time = due.deadline.dueTime
        case let .document(signature):
            id = "document:\(signature.document.id)"
            dealId = signature.dealId
            address = DealAddress(signature.address)
            deskName = DeskNames.compliance
            title = signature.document.name
            state = .signature
            day = nil
            time = nil
        }
    }

    /// Overdue first, oldest first, then today's, then documents to sign.
    fileprivate static func inOrder(_ needs: [DealNeed]) -> [DealCard] {
        needs.map(DealCard.init).enumerated().sorted { left, right in
            let (a, b) = (left.element, right.element)
            if a.rank != b.rank { return a.rank < b.rank }
            guard a.state != .signature else { return left.offset < right.offset }
            return (a.day ?? "", a.time ?? "99", left.offset) < (b.day ?? "", b.time ?? "99", right.offset)
        }.map(\.element)
    }

    private var rank: Int {
        switch state {
        case .overdue: return 0
        case .dueToday: return 1
        case .signature: return 2
        }
    }
}

public enum TodayNeed: Hashable, Identifiable, Sendable {
    case deal(DealCard)
    case desk(NeedsYouItem, name: String)

    public var id: String {
        switch self {
        case let .deal(card): return card.id
        case let .desk(item, _): return item.id
        }
    }
}

/// A finished piece of work: a note on a deal, or another line of the report.
public struct DoneItem: Hashable, Identifiable, Sendable {
    public let id: String
    public let at: Double
    public let botId: String
    public let deskName: String
    public let text: String
    /// The street of the deal it was about; empty for other work.
    public let place: String
    public let dealId: String?
    public let threadId: String?
}

public struct TodayContent: Hashable, Sendable {
    public let needs: [TodayNeed]
    public let comingUp: [DealDue]
    public let done: [DoneItem]
    /// The computer keeps deals to its team's admins.
    public let dealsWithheld: Bool
    /// Both reads have answered at least once, so an empty `needs` means nothing needs the person.
    public let complete: Bool

    static let doneShown = 8
    /// A deal note is written during the turn that did the work, so that turn's own line says the same thing.
    private static let sameWorkMilliseconds: Double = 5 * 60_000

    public init(deals: DealTodayView?, report: TodayReport?, desks: [Bot]) {
        let cards = DealCard.inOrder(deals?.needsYou ?? [])
        let due = cards.filter { $0.state != .signature }.map(TodayNeed.deal)
        let unsigned = cards.filter { $0.state == .signature }.map(TodayNeed.deal)
        needs = due + Self.deskNeeds(report, desks) + unsigned
        comingUp = deals?.comingUp ?? []
        done = Self.done(deals?.recentActivity ?? [], report, desks)
        dealsWithheld = deals?.dealsWithheld == true
        complete = deals != nil && report != nil
    }

    /// A teammate's message is the Inbox's to show, and a Desk this phone cannot see has no conversation to open.
    private static func deskNeeds(_ report: TodayReport?, _ desks: [Bot]) -> [TodayNeed] {
        (report?.needsYou ?? []).compactMap { item in
            guard item.kind != .message, let desk = desks.first(where: { $0.id == item.deskId }) else { return nil }
            return .desk(item, name: desk.name)
        }
    }

    private static func done(_ activity: [DealActivityItem], _ report: TodayReport?, _ desks: [Bot]) -> [DoneItem] {
        let notes = activity.map { item in
            DoneItem(
                id: item.activity.id, at: item.activity.at, botId: item.activity.botId,
                deskName: item.activity.botName.isEmpty ? item.activity.botId : item.activity.botName,
                text: item.activity.summary, place: DealAddress(item.address).street, dealId: item.dealId, threadId: nil
            )
        }
        let work = (report?.lines ?? []).compactMap { line -> DoneItem? in
            guard line.isWork, let desk = desks.first(where: { $0.id == line.botId }) else { return nil }
            let noted = notes.contains { $0.botId == line.botId && $0.at <= line.at && line.at - $0.at <= sameWorkMilliseconds }
            guard !noted else { return nil }
            return DoneItem(id: line.id, at: line.at, botId: line.botId, deskName: desk.name, text: line.title, place: "", dealId: nil, threadId: line.threadId)
        }
        return Array((notes + work).sorted { $0.at > $1.at }.prefix(doneShown))
    }
}

/// What a page over a read shows: nothing yet, nothing at all, or the last answer with a word on how old it is.
public enum TodayPhase: Hashable, Sendable {
    case loading
    case failed(TodayFailure)
    /// `staleSince` is when what is shown arrived, once a later read has failed.
    case ready(staleSince: Date?)

    public init<Value>(_ read: TodayRead<Value>) {
        if read.value != nil {
            self = .ready(staleSince: read.failure == nil ? nil : read.arrivedAt)
        } else if let failure = read.failure {
            self = .failed(failure)
        } else {
            self = .loading
        }
    }

    /// Today is its deals first; the Desks' report failing leaves the page up and marked stale.
    public init(deals: TodayRead<DealTodayView>, report: TodayRead<TodayReport>) {
        self.init(deals)
        guard case .ready(nil) = self, report.failure != nil else { return }
        self = .ready(staleSince: report.arrivedAt ?? deals.arrivedAt)
    }
}
