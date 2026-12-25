import CompanionCore
import SwiftUI

/// The words Today and the deals pages say, the same as on the Mac where it says them too.
enum TodayWords {
    static func greeting(_ part: DayPart) -> String {
        switch part {
        case .morning: return String(localized: "Good morning.")
        case .afternoon: return String(localized: "Good afternoon.")
        case .evening: return String(localized: "Good evening.")
        }
    }

    static func headline(_ count: Int) -> String {
        switch count {
        case 0: return String(localized: "You're all caught up.")
        case 1: return String(localized: "1 thing needs you today.")
        default: return String(localized: "\(count) things need you today.")
        }
    }

    static func tag(_ card: DealCard, locale: Locale) -> String {
        switch card.state {
        case .overdue:
            return String(localized: "Overdue · \(DealDates.shortWithTime(card.day ?? "", card.time, locale: locale))")
        case .dueToday:
            guard let time = card.time else { return String(localized: "Due today") }
            return String(localized: "Due today · \(DealDates.time(time, locale: locale))")
        case .signature:
            return String(localized: "Needs a signature")
        }
    }

    static func tag(_ item: NeedsYouItem, desk: String) -> String {
        guard item.kind == .question else { return String(localized: "\(desk) can't continue") }
        return item.approval ? String(localized: "\(desk) needs your OK") : String(localized: "\(desk) has a question")
    }

    static func title(_ item: NeedsYouItem) -> String {
        switch item.kind {
        case .question where item.text?.isEmpty == false: return item.text ?? ""
        case .signedOut: return String(localized: "Sign in to its AI again")
        case .outOfCredit: return String(localized: "Your AI credit has run out")
        case .usageLimit: return String(localized: "Its AI plan has reached its limit")
        case .connection:
            guard let app = item.app else { return String(localized: "An app needs to be connected again") }
            return String(localized: "\(app) needs to be connected again")
        case .place: return String(localized: "Something it needs is turned off")
        case .question, .message, .unknown: return String(localized: "Open the conversation to see why")
        }
    }

    static func action(_ item: NeedsYouItem) -> String {
        guard item.kind == .question else { return String(localized: "Take a look") }
        return item.approval ? String(localized: "Review") : String(localized: "Answer")
    }

    static func ask(_ desk: String) -> String { String(localized: "Ask \(desk)") }

    static func side(_ side: DealSide) -> String? {
        switch side {
        case .buyer: return String(localized: "Buyer's side")
        case .seller: return String(localized: "Seller's side")
        case .both: return String(localized: "Both sides")
        case .unknown: return nil
        }
    }

    static func status(_ status: DealStatus) -> String {
        switch status {
        case .preContract: return String(localized: "Before contract")
        case .underContract: return String(localized: "Under contract")
        case .closed: return String(localized: "Closed")
        case .cancelled: return String(localized: "Cancelled")
        case .unknown: return String(localized: "Other deals")
        }
    }

    static func price(_ price: Double?, locale: Locale) -> String? {
        price?.formatted(.currency(code: "USD").precision(.fractionLength(0)).locale(locale))
    }

    /// "Buyer's side · $875,000"
    static func facts(_ deal: Deal, locale: Locale) -> String {
        [side(deal.side), price(deal.price, locale: locale)].compactMap { $0 }.joined(separator: " · ")
    }

    static func document(_ status: DealDocumentStatus) -> String {
        switch status {
        case .missing: return String(localized: "Missing")
        case .received: return String(localized: "Received")
        case .signed: return String(localized: "Signed")
        case .needsSignature: return String(localized: "Needs a signature")
        case .unknown: return String(localized: "Status not known")
        }
    }

    static func role(_ role: DealPartyRole) -> String {
        switch role {
        case .buyer: return String(localized: "Buyer")
        case .seller: return String(localized: "Seller")
        case .lender: return String(localized: "Lender")
        case .title: return String(localized: "Title company")
        case .listingAgent: return String(localized: "Listing agent")
        case .buyerAgent: return String(localized: "Buyer's agent")
        case .other: return String(localized: "Also on the deal")
        }
    }

    static func name(_ name: DealDateRow.Name) -> String {
        switch name {
        case .contract: return String(localized: "Contract")
        case .closing: return String(localized: "Closing")
        case let .deadline(label): return label
        }
    }

    static func state(_ state: DealDateRow.State) -> String {
        switch state {
        case .overdue: return String(localized: "Overdue")
        case .today: return String(localized: "Due today")
        case .ahead: return String(localized: "Coming up")
        case .passed: return String(localized: "Not marked done")
        case .done: return String(localized: "Done")
        case .waived: return String(localized: "Waived")
        }
    }
}
