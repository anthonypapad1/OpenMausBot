// The shared deal list as the phone reads it, read-only.
//
// A computer can be newer than this app, so a word this build does not know becomes `.unknown`, and a row it cannot
// read is left out instead of costing the whole answer. Days are the deal's own calendar days, "YYYY-MM-DD"; times are
// "HH:MM" on that day; instants are epoch milliseconds.
import Foundation

private func wireWord<Word: RawRepresentable>(_ decoder: Decoder, else fallback: Word) throws -> Word where Word.RawValue == String {
    Word(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? fallback
}

extension KeyedDecodingContainer {
    /// The rows this build can read; an absent list is an empty one.
    func rows<Row: Decodable>(_ type: Row.Type, forKey key: Key) throws -> [Row] {
        try decodeIfPresent([Lossy<Row>].self, forKey: key)?.compactMap(\.value) ?? []
    }
}

public enum DealSide: String, Decodable, Hashable, Sendable {
    case buyer, seller, both, unknown
    public init(from decoder: Decoder) throws { self = try wireWord(decoder, else: .unknown) }
}

public enum DealStatus: String, Decodable, Hashable, Sendable {
    case preContract = "pre_contract"
    case underContract = "under_contract"
    case closed, cancelled, unknown
    public init(from decoder: Decoder) throws { self = try wireWord(decoder, else: .unknown) }

    /// A status this build does not know stays among the open deals, where it is seen.
    public var isOpen: Bool { self != .closed && self != .cancelled }
}

public enum DeadlineStatus: String, Decodable, Hashable, Sendable {
    case open, done, waived, unknown
    public init(from decoder: Decoder) throws { self = try wireWord(decoder, else: .unknown) }
}

public enum DealDocumentStatus: String, Decodable, Hashable, Sendable {
    case missing, received, signed, unknown
    case needsSignature = "needs_signature"
    public init(from decoder: Decoder) throws { self = try wireWord(decoder, else: .unknown) }
}

public enum DealPartyRole: String, Decodable, Hashable, Sendable {
    case buyer, seller, lender, title, other
    case listingAgent = "listing_agent"
    case buyerAgent = "buyer_agent"
    public init(from decoder: Decoder) throws { self = try wireWord(decoder, else: .other) }
}

public struct Deal: Decodable, Hashable, Identifiable, Sendable {
    public let id: String
    public let address: String
    public let side: DealSide
    /// Whole dollars.
    public let price: Double?
    public let status: DealStatus
    public let contractDate: String?
    public let closingDate: String?
    public let transactionUrl: String?
    public let transactionId: String?
    public let updatedAt: Double?
}

public struct DealDeadline: Decodable, Hashable, Identifiable, Sendable {
    public let id: String
    public let label: String
    public let dueDate: String
    public let dueTime: String?
    public let status: DeadlineStatus
    public let kind: String?
}

public struct DealDocument: Decodable, Hashable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public let status: DealDocumentStatus
    public let required: Bool?
}

public struct DealParty: Decodable, Hashable, Identifiable, Sendable {
    public let id: String
    public let role: DealPartyRole
    public let name: String
    public let email: String?
    public let phone: String?
}

public struct DealActivity: Decodable, Hashable, Identifiable, Sendable {
    public let id: String
    public let botId: String
    public let botName: String
    public let summary: String
    public let at: Double
}

/// One row of `GET /api/deals`: the deal and its soonest open deadline.
public struct DealListItem: Decodable, Hashable, Identifiable, Sendable {
    public let deal: Deal
    public let nextDeadline: DealDeadline?
    public var id: String { deal.id }

    private enum CodingKeys: String, CodingKey { case nextDeadline }

    public init(from decoder: Decoder) throws {
        deal = try Deal(from: decoder)
        nextDeadline = try? decoder.container(keyedBy: CodingKeys.self).decodeIfPresent(DealDeadline.self, forKey: .nextDeadline)
    }
}

public struct DealList: Decodable, Hashable, Sendable {
    public let deals: [DealListItem]

    private enum CodingKeys: String, CodingKey { case deals }

    public init(from decoder: Decoder) throws {
        deals = try decoder.container(keyedBy: CodingKeys.self).decode([Lossy<DealListItem>].self, forKey: .deals).compactMap(\.value)
    }
}

/// `GET /api/deals/:id`. Deadlines soonest first; activity newest first.
public struct DealDetail: Decodable, Hashable, Sendable {
    public let deal: Deal
    public let parties: [DealParty]
    public let deadlines: [DealDeadline]
    public let documents: [DealDocument]
    public let recentActivity: [DealActivity]

    private enum CodingKeys: String, CodingKey { case deal, parties, deadlines, documents, recentActivity }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        deal = try container.decode(Deal.self, forKey: .deal)
        parties = try container.rows(DealParty.self, forKey: .parties)
        deadlines = try container.rows(DealDeadline.self, forKey: .deadlines)
        documents = try container.rows(DealDocument.self, forKey: .documents)
        recentActivity = try container.rows(DealActivity.self, forKey: .recentActivity)
    }
}

/// A deadline on Today, with as much of its deal as says which Desk looks after it.
public struct DealDue: Decodable, Hashable, Sendable {
    public let dealId: String
    public let address: String
    public let side: DealSide
    public let dealStatus: DealStatus
    public let deadline: DealDeadline
    public let overdue: Bool?
    /// Calendar days from today, on a Coming up row.
    public let daysAway: Int?
}

public struct DealSignature: Decodable, Hashable, Sendable {
    public let dealId: String
    public let address: String
    public let document: DealDocument
}

public enum DealNeed: Decodable, Hashable, Sendable {
    case deadline(DealDue)
    case document(DealSignature)

    private enum CodingKeys: String, CodingKey { case type }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        switch try container.decode(String.self, forKey: .type) {
        case "deadline": self = .deadline(try DealDue(from: decoder))
        case "document": self = .document(try DealSignature(from: decoder))
        case let type:
            throw DecodingError.dataCorruptedError(forKey: .type, in: container, debugDescription: "unknown need \(type)")
        }
    }
}

public struct DealActivityItem: Decodable, Hashable, Sendable {
    public let dealId: String
    public let address: String
    public let activity: DealActivity
}

/// `GET /api/deals/today`. An answer without `needsYou` is not a day and does not decode.
public struct DealTodayView: Decodable, Hashable, Sendable {
    /// The day this was worked out for, in `timeZone`.
    public let today: String
    public let timeZone: String
    public let needsYou: [DealNeed]
    public let comingUp: [DealDue]
    public let recentActivity: [DealActivityItem]
    /// The computer keeps deals to its team's admins, so this is a day without them, not a day with nothing due.
    public let dealsWithheld: Bool

    private enum CodingKeys: String, CodingKey { case today, timeZone, needsYou, comingUp, recentActivity }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        today = try container.decode(String.self, forKey: .today)
        timeZone = try container.decodeIfPresent(String.self, forKey: .timeZone) ?? TimeZone.current.identifier
        needsYou = try container.decode([Lossy<DealNeed>].self, forKey: .needsYou).compactMap(\.value)
        comingUp = try container.rows(DealDue.self, forKey: .comingUp)
        recentActivity = try container.rows(DealActivityItem.self, forKey: .recentActivity)
        dealsWithheld = false
    }

    private init(withheldOn today: String, timeZone: String) {
        self.today = today
        self.timeZone = timeZone
        needsYou = []
        comingUp = []
        recentActivity = []
        dealsWithheld = true
    }

    /// The day a team's Member sees: their Desks' work, on this phone's own calendar.
    public static func withheld(now: Date = Date(), timeZone: TimeZone = .current) -> DealTodayView {
        DealTodayView(withheldOn: DealDates.day(of: now, in: timeZone), timeZone: timeZone.identifier)
    }
}
