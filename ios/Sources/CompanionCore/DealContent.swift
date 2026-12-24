// What the deals list and one deal's page show, worked out from the wire rows.
import Foundation

public struct DealListContent: Hashable, Sendable {
    public struct Group: Hashable, Identifiable, Sendable {
        public let status: DealStatus
        public let deals: [DealListItem]
        public var id: DealStatus { status }
    }

    public let groups: [Group]

    /// `open` picks the open deals or the finished ones; `query` keeps deals whose address or transaction id holds
    /// every word of it. Open deals keep the computer's order, soonest closing first; finished ones run latest first.
    public init(_ deals: [DealListItem], open: Bool, query: String = "") {
        let words = query.split(whereSeparator: \.isWhitespace).map(String.init)
        let matching = deals.filter { item in
            guard item.deal.status.isOpen == open else { return false }
            let text = [item.deal.address, item.deal.transactionId ?? ""].joined(separator: " ")
            return words.allSatisfy(text.localizedStandardContains)
        }
        let order: [DealStatus] = open ? [.underContract, .preContract, .unknown] : [.closed, .cancelled]
        groups = order.compactMap { status in
            var rows = matching.filter { $0.deal.status == status }
            if !open {
                rows = rows.enumerated().sorted {
                    ($0.element.deal.closingDate ?? "", -$0.offset) > ($1.element.deal.closingDate ?? "", -$1.offset)
                }.map(\.element)
            }
            return rows.isEmpty ? nil : Group(status: status, deals: rows)
        }
    }
}

/// One date on a deal's page.
public struct DealDateRow: Hashable, Identifiable, Sendable {
    public enum Name: Hashable, Sendable { case contract, closing, deadline(String) }
    /// `passed` is an open date gone by on a deal that has closed or been cancelled: nobody is late for it.
    public enum State: Hashable, Sendable { case overdue, today, ahead, passed, done, waived }

    public let id: String
    public let name: Name
    public let day: String
    public let time: String?
    public let state: State
}

/// Now, on the calendar and clock a deal's days are counted by.
private struct DealMoment {
    let today: String
    let clock: String
    let dealIsOpen: Bool

    init(now: Date, timeZone: TimeZone, dealIsOpen: Bool) {
        today = DealDates.day(of: now, in: timeZone)
        clock = DealDates.clock(of: now, in: timeZone)
        self.dealIsOpen = dealIsOpen
    }

    /// Past due is an earlier day, or today once its time, when it has one, has gone by.
    func state(_ day: String, _ time: String?, _ status: DeadlineStatus) -> DealDateRow.State {
        if status == .done { return .done }
        if status == .waived { return .waived }
        let gone = day < today || (day == today && time.map { $0 <= clock } == true)
        if gone { return dealIsOpen ? .overdue : .passed }
        return day == today ? .today : .ahead
    }
}

extension DealDeadline {
    public func state(now: Date, timeZone: TimeZone, dealIsOpen: Bool) -> DealDateRow.State {
        DealMoment(now: now, timeZone: timeZone, dealIsOpen: dealIsOpen).state(dueDate, dueTime, status)
    }
}

extension DealDetail {
    /// The deal's dates soonest first, its contract and closing among them, as they stand at `now` in `timeZone`.
    /// A closing kept as a deadline stands in for the deal's own closing date.
    public func dates(now: Date, timeZone: TimeZone) -> [DealDateRow] {
        let moment = DealMoment(now: now, timeZone: timeZone, dealIsOpen: deal.status.isOpen)
        var rows = deadlines.map { deadline in
            DealDateRow(
                id: deadline.id, name: .deadline(deadline.label), day: deadline.dueDate, time: deadline.dueTime,
                state: moment.state(deadline.dueDate, deadline.dueTime, deadline.status)
            )
        }
        if let contract = deal.contractDate {
            rows.append(DealDateRow(id: "contract", name: .contract, day: contract, time: nil, state: contract <= moment.today ? .done : .ahead))
        }
        let keepsClosing = deadlines.contains { $0.kind == "closing" && $0.status != .waived }
        if let closing = deal.closingDate, !keepsClosing {
            rows.append(DealDateRow(id: "closing", name: .closing, day: closing, time: nil, state: moment.state(closing, nil, deal.status == .closed ? .done : .open)))
        }
        func place(_ row: DealDateRow) -> Int { row.name == .contract ? 0 : row.name == .closing ? 2 : 1 }
        return rows.enumerated().sorted {
            ($0.element.day, place($0.element), $0.element.time ?? "24:00", $0.offset)
                < ($1.element.day, place($1.element), $1.element.time ?? "24:00", $1.offset)
        }.map(\.element)
    }

    /// The Desk to ask about this deal.
    public var deskName: String { DeskNames.deadline(side: deal.side, status: deal.status) }
}

extension Deal {
    /// Where the deal lives in the agent's transaction system. Only a web address opens: the text came from a Desk.
    public var transactionLink: URL? {
        guard let text = transactionUrl, let url = URL(string: text), url.host?.isEmpty == false else { return nil }
        return ["https", "http"].contains(url.scheme?.lowercased() ?? "") ? url : nil
    }
}

extension DealParty {
    /// The number to dial, and its extension after a pause. Nil for a number too short to be one.
    public var callURL: URL? {
        guard let phone else { return nil }
        let lowered = phone.lowercased()
        let cut = lowered.firstIndex { $0.isLetter || $0 == "#" } ?? lowered.endIndex
        let digits = lowered[..<cut].filter { $0.isASCII && $0.isNumber }
        guard digits.count >= 7 else { return nil }
        let plus = lowered.trimmingCharacters(in: .whitespaces).hasPrefix("+") ? "+" : ""
        let ext = lowered[cut...].filter { $0.isASCII && $0.isNumber }
        return URL(string: "tel:\(plus)\(digits)" + (ext.isEmpty ? "" : ",\(ext)"))
    }

    public var mailURL: URL? {
        guard let email = email?.trimmingCharacters(in: .whitespaces), email.contains("@"),
              !email.contains(where: { $0.isWhitespace || $0 == "," }) else { return nil }
        var components = URLComponents()
        components.scheme = "mailto"
        components.path = email
        return components.url
    }
}
