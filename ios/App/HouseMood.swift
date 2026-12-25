// What the someone in a Desk's house is up to. The Mac draws the same four
// (src/lib/desk-marks.ts, houseMood): asleep at night with nothing to do,
// awake, working with the light on, and waiting on the person.
import CompanionCore
import Foundation

enum HouseMood: String, CaseIterable {
    case asleep, awake, working, waiting

    /// Moods whose motion says something. Only these move in a list.
    var showsActivity: Bool { self == .working }

    private static let nightFrom = 20, morningFrom = 6

    static func forBot(_ bot: Bot, last: Message?, hour: Int = Calendar.current.component(.hour, from: Date())) -> HouseMood {
        if bot.activity == "waiting-on-you" { return .waiting }
        if bot.busy == true || bot.activity == "working" { return .working }
        // A computer too old to send `activity` still shows its open question.
        if bot.activity == nil, last?.kind == .options { return .waiting }
        return hour >= nightFrom || hour < morningFrom ? .asleep : .awake
    }

    static func forChat(_ chat: Chat, in state: CompanionState) -> HouseMood {
        switch chat {
        case let .bot(bot): return forBot(bot, last: state.lastVisibleMessage(forThread: bot.threadId))
        case .room: return chat.busy ? .working : .awake
        }
    }
}
