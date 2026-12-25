// A Desk as a little house with someone peeking out of its window: the Mac's
// src/components/HouseAvatar.tsx, drawn in the same 100-unit square with the
// same numbers. The light is on while it works. Purely a picture: the words
// beside it say the same, so it is hidden from VoiceOver.
import CompanionCore
import SwiftUI

enum DeskPalette {
    /// src/styles.css: `--desk-*` and `--identity-*`, light then dark.
    private static let hex: [String: (light: String, dark: String)] = [
        "desk-indigo": ("#3B4FD2", "#95A0FF"),
        "desk-sky": ("#4C93C9", "#6AAEDE"),
        "desk-coral": ("#E2664C", "#F08369"),
        "desk-graphite": ("#1F1E1C", "#DAD6CD"),
        "desk-stone": ("#7B766B", "#A39D90"),
        "desk-plum": ("#6A4C9C", "#A98BDC"),
        "green": ("#007F48", "#009957"),
        "blue": ("#1B6ADC", "#377FE6"),
        "red": ("#D12C34", "#D94B52"),
        "orange": ("#A95914", "#E78531"),
        "purple": ("#8057C8", "#8D69CE"),
        "cyan": ("#0A7891", "#0EA5C6"),
        "pink": ("#CA2D72", "#D84F8B"),
        "yellow": ("#896A19", "#D8A729"),
        "teal": ("#017C6F", "#01A492"),
        "coral": ("#CD361E", "#E5634E"),
    ]

    /// Corso's own colour, for what belongs to no single Desk. AppShared/Colors.xcassets holds the same two values.
    static let accent = color("desk-indigo")

    /// Words and symbols on a filled Desk colour: those are light in dark mode, where white on them is hard to read.
    static let onFill = Color(light: "#FFFFFF", dark: "#1F1E1C")

    static func color(_ name: String) -> Color {
        let shade = hex[name] ?? ("#7B766B", "#A39D90")
        return Color(light: shade.light, dark: shade.dark)
    }
}

/// The house's outlines, in the Mac's 100-unit square.
private enum HouseShape {
    static let body = path { p in
        p.move(to: at(50, 4.5))
        p.addCurve(to: at(56.6, 7.1), control1: at(52.6, 4.5), control2: at(54.6, 5.5))
        p.addLine(to: at(87.6, 32.5))
        p.addCurve(to: at(93, 43.1), control1: at(91, 35.3), control2: at(93, 38.5))
        p.addLine(to: at(93, 80))
        p.addCurve(to: at(82, 91), control1: at(93, 86.4), control2: at(88.4, 91))
        p.addLine(to: at(18, 91))
        p.addCurve(to: at(7, 80), control1: at(11.6, 91), control2: at(7, 86.4))
        p.addLine(to: at(7, 43.1))
        p.addCurve(to: at(12.4, 32.5), control1: at(7, 38.5), control2: at(9, 35.3))
        p.addLine(to: at(43.4, 7.1))
        p.addCurve(to: at(50, 4.5), control1: at(45.4, 5.5), control2: at(47.4, 4.5))
    }

    static let window = path { p in
        p.move(to: at(27, 66.5))
        p.addLine(to: at(27, 49))
        p.addCurve(to: at(41, 35), control1: at(27, 40.4), control2: at(32.4, 35))
        p.addLine(to: at(59, 35))
        p.addCurve(to: at(73, 49), control1: at(67.6, 35), control2: at(73, 40.4))
        p.addLine(to: at(73, 66.5))
    }

    static let frame = path { p in
        p.move(to: at(22.5, 68))
        p.addLine(to: at(22.5, 48.4))
        p.addCurve(to: at(40.4, 30.5), control1: at(22.5, 37.6), control2: at(29.6, 30.5))
        p.addLine(to: at(59.6, 30.5))
        p.addCurve(to: at(77.5, 48.4), control1: at(70.4, 30.5), control2: at(77.5, 37.6))
        p.addLine(to: at(77.5, 68))
    }

    static let feet: Path = {
        var p = Path()
        for x in [24.0, 60.0] {
            p.move(to: at(x, 84))
            p.addLine(to: at(x + 16, 84))
            p.addLine(to: at(x + 16, 90.5))
            p.addArc(center: at(x + 8, 90.5), radius: 8, startAngle: .degrees(0), endAngle: .degrees(180), clockwise: false)
            p.closeSubpath()
        }
        return p
    }()

    static let sleepingEyes: Path = {
        var p = Path()
        for x in [34.5, 57.5] {
            p.move(to: at(x, 57.5))
            p.addCurve(to: at(x + 8, 57.5), control1: at(x + 1.6, 60.5), control2: at(x + 6.4, 60.5))
        }
        return p
    }()

    static func at(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: x, y: y) }

    private static func path(_ draw: (inout Path) -> Void) -> Path {
        var p = Path()
        draw(&p)
        p.closeSubpath()
        return p
    }
}

struct HouseAvatar: View {
    let color: String
    var size: CGFloat = 52
    var mood: HouseMood = .awake
    /// Motion is opt-in: only a Desk at work, on a screen about it, glows.
    var animated = false

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var bright = false

    private var moves: Bool { animated && mood == .working && !reduceMotion }

    var body: some View {
        ZStack {
            Canvas { context, canvas in
                Self.scale(&context, canvas)
                Self.drawHouse(in: context, tint: DeskPalette.color(color), mood: mood)
            }
            if moves {
                // The light breathes. An opacity the system animates itself,
                // so nothing is redrawn per frame.
                Canvas { context, canvas in
                    Self.scale(&context, canvas)
                    context.fill(HouseShape.window, with: .color(Color(hex: "#FFF3D0")))
                    Self.drawEyes(in: context, mood: mood)
                }
                .opacity(bright ? 0.55 : 0)
                .animation(.easeInOut(duration: 1.3).repeatForever(autoreverses: true), value: bright)
                .onAppear { bright = true }
                .onDisappear { bright = false }
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    private static func scale(_ context: inout GraphicsContext, _ canvas: CGSize) {
        let side = min(canvas.width, canvas.height) / 100
        context.scaleBy(x: side, y: side)
    }

    private static func drawHouse(in context: GraphicsContext, tint: Color, mood: HouseMood) {
        context.fill(HouseShape.feet, with: .color(tint))
        context.fill(HouseShape.feet, with: .color(.black.opacity(0.18)))
        context.fill(HouseShape.body, with: .color(tint))
        let shade = Gradient(stops: [
            .init(color: .white.opacity(0.24), location: 0),
            .init(color: .white.opacity(0), location: 0.5),
            .init(color: .black.opacity(0), location: 0.5),
            .init(color: .black.opacity(0.2), location: 1),
        ])
        context.fill(HouseShape.body, with: .linearGradient(shade, startPoint: HouseShape.at(24, 4.5), endPoint: HouseShape.at(71.5, 91)))
        context.fill(HouseShape.frame, with: .color(tint))
        context.fill(HouseShape.frame, with: .color(.white.opacity(0.14)))
        drawWindow(in: context, mood: mood)
        drawEyes(in: context, mood: mood)
        let sill = Path(roundedRect: CGRect(x: 18, y: 68, width: 64, height: 7.6), cornerRadius: 3.8)
        context.fill(sill, with: .color(tint))
        context.fill(sill, with: .color(.white.opacity(0.12)))
        context.fill(Path(roundedRect: CGRect(x: 20, y: 75.4, width: 60, height: 3), cornerRadius: 1.5), with: .color(.black.opacity(0.16)))
    }

    private static func drawWindow(in context: GraphicsContext, mood: HouseMood) {
        switch mood {
        case .working, .waiting:
            let light = Gradient(stops: [
                .init(color: Color(hex: "#FFE9B0"), location: 0),
                .init(color: Color(hex: "#FFD071"), location: 0.6),
                .init(color: Color(hex: "#F6B64C"), location: 1),
            ])
            context.fill(HouseShape.window, with: .radialGradient(light, center: HouseShape.at(50, 52.3), startRadius: 0, endRadius: 30))
        case .awake:
            context.fill(HouseShape.window, with: .color(Color(hex: "#F5F0E4")))
        case .asleep:
            context.fill(HouseShape.window, with: .color(Color(hex: "#C9C6D6")))
        }
        let shadow = Gradient(stops: [.init(color: .black.opacity(0.2), location: 0), .init(color: .black.opacity(0), location: 0.45)])
        context.fill(HouseShape.window, with: .linearGradient(shadow, startPoint: HouseShape.at(50, 35), endPoint: HouseShape.at(50, 66.5)))
    }

    private static func drawEyes(in context: GraphicsContext, mood: HouseMood) {
        let ink = Color(hex: "#1F1E1C")
        if mood == .asleep {
            context.stroke(HouseShape.sleepingEyes, with: .color(ink), style: StrokeStyle(lineWidth: 2.6, lineCap: .round))
            return
        }
        // It looks up when it needs the person.
        let lift = mood == .waiting ? -4.0 : 0
        for x in [38.5, 61.5] {
            context.fill(Path(ellipseIn: CGRect(x: x - 4.6, y: 50.8 + lift, width: 9.2, height: 12.4)), with: .color(ink))
            context.fill(Path(ellipseIn: CGRect(x: x, y: 53.3 + lift, width: 3, height: 3)), with: .color(.white))
        }
    }
}

/// The person, not a Desk: the roster header and the settings row. A letter
/// rather than a house, since a house means "this is a Desk".
struct ProfileAvatar: View {
    let name: String
    var size: CGFloat = 34

    var body: some View {
        Circle()
            .fill(DeskPalette.accent)
            .frame(width: size, height: size)
            .overlay {
                Text(initial)
                    .font(.system(size: size * 0.45, weight: .semibold))
                    .foregroundStyle(DeskPalette.onFill)
            }
    }

    private var initial: String {
        String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased()
    }
}

extension Color {
    init(hex: String) {
        var value: UInt64 = 0
        Scanner(string: hex.replacingOccurrences(of: "#", with: "")).scanHexInt64(&value)
        self.init(
            .sRGB,
            red: Double((value >> 16) & 0xFF) / 255,
            green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255,
            opacity: 1
        )
    }

    /// One colour for a light screen and one for a dark one.
    init(light: String, dark: String) {
        #if canImport(UIKit)
        self.init(uiColor: UIColor { trait in
            UIColor(Color(hex: trait.userInterfaceStyle == .dark ? dark : light))
        })
        #else
        self.init(hex: light)
        #endif
    }
}
