import CompanionCore
import SwiftUI

/// Whose picture to draw: a Desk on this computer, or only its name when the Desk is not here.
struct DeskFace {
    let name: String
    let bot: Bot?
}

/// What the pages under Today take from the app around them.
struct DeskAccess {
    var desks: [Bot] = []
    var open: (DeskDestination) -> Void = { _ in }
    /// Shows a deal's page on top of the current one.
    var showDeal: (String) -> Void = { _ in }
    var avatar: (DeskFace, CGFloat) -> AnyView = { _, _ in AnyView(EmptyView()) }

    func face(botId: String, name: String) -> DeskFace {
        DeskFace(name: name, bot: desks.first { $0.id == botId } ?? desks.desk(named: name))
    }
}

private struct DeskAccessKey: EnvironmentKey {
    static let defaultValue = DeskAccess()
}

extension EnvironmentValues {
    var deskAccess: DeskAccess {
        get { self[DeskAccessKey.self] }
        set { self[DeskAccessKey.self] = newValue }
    }
}

/// A Desk's picture, grown with the person's text size. The name is always in words beside it.
struct DeskPicture: View {
    let face: DeskFace
    @ScaledMetric private var size: CGFloat
    @Environment(\.deskAccess) private var access

    init(face: DeskFace, size: CGFloat) {
        self.face = face
        _size = ScaledMetric(wrappedValue: size, relativeTo: .body)
    }

    var body: some View {
        access.avatar(face, size).accessibilityHidden(true)
    }
}

/// A strong rule, a heading, and rows parted by light rules.
struct TodaySection<Rows: View>: View {
    let title: LocalizedStringKey
    var note: LocalizedStringKey?
    @ViewBuilder let rows: Rows

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Rectangle().fill(TodayPalette.ink).frame(height: 1)
            heading.padding(.top, 12).padding(.bottom, 10)
            rows
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var heading: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: 8) { headingWords }
            VStack(alignment: .leading, spacing: 2) { headingWords }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    @ViewBuilder private var headingWords: some View {
        Text(title).font(.title3.weight(.medium)).foregroundStyle(TodayPalette.ink)
        if let note { Text(note).font(.subheadline).foregroundStyle(TodayPalette.secondary) }
    }
}

struct TodayRule: View {
    var body: some View { Rectangle().fill(TodayPalette.hairline).frame(height: 1).accessibilityHidden(true) }
}

struct TodayQuietLine: View {
    let text: LocalizedStringKey

    init(_ text: LocalizedStringKey) { self.text = text }

    var body: some View {
        Text(text).font(.body).foregroundStyle(TodayPalette.secondary)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.vertical, 8)
    }
}

/// A row that answers a touch anywhere on it, never less than 44 points tall.
struct TodayRowStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
            .opacity(configuration.isPressed ? 0.55 : 1)
    }
}

struct TodayPrimaryButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.medium))
            .foregroundStyle(.white)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
            .frame(minHeight: 48)
            .background(TodayPalette.accentFill, in: RoundedRectangle(cornerRadius: 10))
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

/// Above what is shown once a later read has failed.
struct TodayStaleNotice: View {
    let since: Date
    let retry: () async -> Void
    @Environment(\.locale) private var locale

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Couldn't refresh. This is how things looked at \(time).")
                .font(.subheadline)
                .foregroundStyle(TodayPalette.secondary)
                .fixedSize(horizontal: false, vertical: true)
            TodayRetryButton(retry: retry)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var time: String {
        let style = Date.FormatStyle(date: .omitted, time: .shortened, locale: locale)
        guard !Calendar.current.isDateInToday(since) else { return since.formatted(style) }
        return since.formatted(style.weekday(.abbreviated).month(.abbreviated).day())
    }
}

struct TodayRetryButton: View {
    let retry: () async -> Void
    @State private var trying = false

    var body: some View {
        Button {
            guard !trying else { return }
            trying = true
            Task {
                await retry()
                trying = false
            }
        } label: {
            Text(trying ? "Trying…" : "Try again")
                .font(.body.weight(.medium))
                .foregroundStyle(TodayPalette.accentText)
                .frame(minWidth: 44, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(trying)
    }
}

/// The whole page when there is nothing to show yet.
struct TodayProblem: View {
    let failure: TodayFailure
    let retry: () async -> Void

    private var words: (title: LocalizedStringKey, detail: LocalizedStringKey) {
        switch failure {
        case .unreachable:
            return ("Couldn't reach your computer", "Check that Corso is running there and try again.")
        case .olderComputer:
            return ("Update Corso on your computer", "The version it runs can't show this on a phone yet.")
        case .withheld:
            return ("Deals are kept to your team's admins", "Ask an admin for access if you need them here.")
        case .gone:
            return ("This deal isn't in your list anymore", "It may have been removed on your computer.")
        }
    }

    private var canRetry: Bool { failure == .unreachable || failure == .olderComputer }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(words.title).font(.title2).foregroundStyle(TodayPalette.ink).accessibilityAddTraits(.isHeader)
            Text(words.detail).font(.body).foregroundStyle(TodayPalette.secondary)
            if canRetry { TodayRetryButton(retry: retry) }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 24)
    }
}

struct TodayLoading: View {
    var body: some View {
        ProgressView()
            .frame(maxWidth: .infinity, minHeight: 160)
            .accessibilityLabel("Loading")
    }
}

/// A scrolling page on paper, held to a readable width on an iPad.
struct TodayScroll<Content: View>: View {
    var width: CGFloat = 680
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            content
                .padding(.horizontal, 20)
                .padding(.bottom, 32)
                .frame(maxWidth: width, alignment: .leading)
                .frame(maxWidth: .infinity)
        }
        .background(TodayPalette.paper.ignoresSafeArea())
    }
}
