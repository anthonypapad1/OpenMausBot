// Which colour a Desk's house is. The Mac decides the same way: a Desk Corso
// ships with has one colour of its own (src/lib/desk-marks.ts), and any other
// has the colour it was given. Keep the two lists in step.
import Foundation

public enum DeskLook {
    private static let desks: [String: String] = [
        "corso": "desk-plum",
        "deal desk": "desk-indigo",
        "listing desk": "desk-sky",
        "marketing desk": "desk-coral",
        "inbox desk": "desk-graphite",
        "compliance desk": "desk-stone",
        "office compliance desk": "desk-stone",
        "lease desk": "desk-sky",
        "maintenance desk": "desk-coral",
        "owner desk": "desk-indigo",
        "my move desk": "desk-indigo",
    ]

    /// The palette name for a Desk: its own, or `given` when it has none.
    public static func color(name: String, given: String) -> String {
        desks[name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()] ?? given
    }
}

extension Bot {
    /// What its house, its button and its name are drawn in. `color` stays
    /// what the computer stores, which the profile edits.
    public var houseColor: String { DeskLook.color(name: name, given: color) }
}
