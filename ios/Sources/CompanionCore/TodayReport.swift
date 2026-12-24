// What a person's Desks finished and what they need: the parts of the report a phone shows.
import Foundation

public struct TodayLine: Decodable, Hashable, Identifiable, Sendable {
    public let id: String
    public let at: Double
    public let botId: String
    public let threadId: String?
    public let routineId: String?
    /// A routine's name, or the first sentence of the Desk's last reply.
    public let title: String
    public let ok: Bool
    public let startedBy: String?
    public let outcomes: [String: Double]?

    /// A finished piece of work rather than a reply in a chat: a routine, work nobody typed for, or work that left
    /// something made.
    public var isWork: Bool {
        guard ok, !title.isEmpty else { return false }
        return routineId?.isEmpty == false || outcomes?.isEmpty == false || (startedBy != nil && startedBy != "person")
    }
}

/// One thing only the person can fix. A flat reading of the wire's union: each kind fills the fields it has.
public struct NeedsYouItem: Decodable, Hashable, Identifiable, Sendable {
    public enum Kind: String, Decodable, Hashable, Sendable {
        case signedOut = "signed-out"
        case usageLimit = "usage-limit"
        case outOfCredit = "out-of-credit"
        case connection, place, question, message, unknown

        public init(from decoder: Decoder) throws {
            self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
        }
    }

    public let kind: Kind
    public let itemId: String
    public let at: Double
    /// The Desk to open.
    public let deskId: String
    public let threadId: String?
    public let text: String?
    /// The connected app that needs signing in to again.
    public let app: String?
    /// A question that is a send or a change waiting on the person's OK.
    public let approval: Bool

    public var id: String { "\(kind.rawValue):\(itemId)" }

    private enum CodingKeys: String, CodingKey { case kind, id, at, botId, botIds, threadId, text, app, approval }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        kind = try container.decode(Kind.self, forKey: .kind)
        itemId = try container.decode(String.self, forKey: .id)
        at = try container.decodeIfPresent(Double.self, forKey: .at) ?? 0
        let bots = try container.decodeIfPresent([String].self, forKey: .botIds)
        deskId = try container.decodeIfPresent(String.self, forKey: .botId) ?? bots?.first ?? ""
        threadId = try container.decodeIfPresent(String.self, forKey: .threadId)
        text = try? container.decodeIfPresent(String.self, forKey: .text)
        app = try? container.decodeIfPresent(String.self, forKey: .app)
        approval = (try? container.decodeIfPresent(Bool.self, forKey: .approval)) == true
    }
}

/// `GET /api/today`. An answer without `needsYou` is not a report and does not decode.
public struct TodayReport: Decodable, Hashable, Sendable {
    public let needsYou: [NeedsYouItem]
    /// Newest first.
    public let lines: [TodayLine]

    private enum CodingKeys: String, CodingKey { case needsYou, lines }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        needsYou = try container.decode([Lossy<NeedsYouItem>].self, forKey: .needsYou).compactMap(\.value)
        lines = try container.rows(TodayLine.self, forKey: .lines)
    }
}

/// `GET /api/needs-you`: the report's `needsYou` alone.
struct NeedsYouAnswer: Decodable {
    let items: [NeedsYouItem]

    private enum CodingKeys: String, CodingKey { case items }

    init(from decoder: Decoder) throws {
        items = try decoder.container(keyedBy: CodingKeys.self).decode([Lossy<NeedsYouItem>].self, forKey: .items).compactMap(\.value)
    }
}
