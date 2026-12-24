// The five reads behind Today and the deals pages. There is no write here: a paired phone is allowed none, and a deal
// changes only when a Desk changes it.
import Foundation

/// The filter `GET /api/deals` takes.
public enum DealListFilter: String, Sendable {
    case open, all, closed, cancelled
}

extension CompanionClient {
    /// What needs the person, what falls due this week and the latest work on deals, on the computer's own day.
    public func dealsToday() async throws -> DealTodayView {
        try await read("/api/deals/today")
    }

    public func deals(_ filter: DealListFilter = .open) async throws -> [DealListItem] {
        let list: DealList = try await read("/api/deals", query: [URLQueryItem(name: "status", value: filter.rawValue)])
        return list.deals
    }

    public func deal(id: String) async throws -> DealDetail {
        guard !id.isEmpty, id.utf8.allSatisfy(Self.isDealIDByte) else { throw APIError.badURL }
        return try await read("/api/deals/\(id)")
    }

    /// What every Desk finished since `since`, and what they need now.
    public func todayReport(since: Date) async throws -> TodayReport {
        let milliseconds = Int64((since.timeIntervalSince1970 * 1_000).rounded())
        return try await read("/api/today", query: [URLQueryItem(name: "since", value: String(milliseconds))])
    }

    public func needsYou() async throws -> [NeedsYouItem] {
        let answer: NeedsYouAnswer = try await read("/api/needs-you")
        return answer.items
    }

    private func read<Answer: Decodable>(_ path: String, query: [URLQueryItem] = []) async throws -> Answer {
        let (data, response) = try await perform(try makeRequest("GET", path, query: query))
        try Self.check(response, data)
        do {
            return try JSONDecoder().decode(Answer.self, from: data)
        } catch {
            throw APIError.transport("The computer sent something this app couldn't read.")
        }
    }

    private static func isDealIDByte(_ byte: UInt8) -> Bool {
        (48...57).contains(byte) || (65...90).contains(byte) || (97...122).contains(byte) || byte == 45 || byte == 95
    }
}

/// Why a read of Today or the deals did not answer, as far as the person can do something about it.
public enum TodayFailure: Hashable, Sendable {
    /// The computer did not answer, or answered with something else than what was asked.
    case unreachable
    /// It answered "no route": its Corso is from before phones could read this.
    case olderComputer
    /// It keeps deals to its team's admins.
    case withheld
    /// The deal is not in the list any more.
    case gone
}

extension APIError {
    /// The server's words for a session without the admin scope. Any other refusal still shows as a failure, so a
    /// fault never reads as a day without deals.
    public var lacksAdminScope: Bool {
        guard case let .status(code, message) = self else { return false }
        return code == 403 && message?.contains("lacks the admin scope") == true
    }

    public var todayFailure: TodayFailure {
        if lacksAdminScope { return .withheld }
        guard case let .status(code, message) = self, code == 404 else { return .unreachable }
        return message?.hasPrefix("no route") == true ? .olderComputer : .gone
    }
}
