import SwiftUI

/// Corso's paper, graphite and indigo, in light and dark. Marks are solid shapes beside words and never colour text.
enum TodayPalette {
    /// AppShared/Colors.xcassets repeats these two as LaunchPaper, for the moment before the app draws.
    static let paper = pair(0xF2F1EC, 0x1F1E1C)
    static let card = pair(0xFAF9F6, 0x272623)
    static let hairline = pair(0xCBC6BA, 0x45423D)
    static let ink = pair(0x1F1E1C, 0xF2F1EC)
    static let secondary = pair(0x4A4E54, 0xC9C5BB)
    static let accentFill = pair(0x3B4FD2, 0x5563D8)
    static let accentText = pair(0x2F41B8, 0xA9B2FF)
    static let danger = pair(0xA82B2A, 0xF0918A)

    static let markOverdue = pair(0xC13B3A, 0xEA6F69)
    static let markDue = pair(0xE0A23B, 0xE8B04F)
    static let markDone = pair(0x6F8A6B, 0x8FB08A)

    private static func pair(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(uiColor: UIColor { traits in solid(traits.userInterfaceStyle == .dark ? dark : light) })
    }

    private static func solid(_ hex: UInt32) -> UIColor {
        UIColor(
            red: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: 1
        )
    }
}

extension View {
    /// The warm paper every Corso screen sits on, in place of the system's
    /// white and of the grey a List or a Form brings with it.
    func paperScreen() -> some View {
        scrollContentBackground(.hidden)
            .background(TodayPalette.paper.ignoresSafeArea())
    }
}
