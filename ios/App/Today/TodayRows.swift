import CompanionCore
import SwiftUI

/// Something that needs the person. Touching it opens the conversation with the Desk that looks after it.
struct TodayNeedRow: View {
    let need: TodayNeed

    var body: some View {
        switch need {
        case let .deal(card): DealNeedRow(card: card)
        case let .desk(item, name): DeskNeedRow(item: item, name: name)
        }
    }
}

private struct DealNeedRow: View {
    let card: DealCard
    @Environment(\.deskAccess) private var access
    @Environment(\.locale) private var locale

    private var desk: Bot? { access.desks.desk(named: card.deskName) }

    var body: some View {
        if let desk {
            Button { access.open(DeskDestination(botId: desk.id)) } label: { label(TodayWords.ask(desk.name)) }
                .buttonStyle(TodayRowStyle())
                .accessibilityHint("Opens the conversation with \(desk.name)")
                .accessibilityAction(named: Text("See the deal")) { access.showDeal(card.dealId) }
                .contextMenu {
                    Button { access.showDeal(card.dealId) } label: { Label("See the deal", systemImage: "house") }
                }
        } else {
            NavigationLink(value: TodayRoute.deal(card.dealId)) { label(String(localized: "See the deal")) }
                .buttonStyle(TodayRowStyle())
        }
    }

    private func label(_ action: String) -> some View {
        NeedLabel(tag: TodayWords.tag(card, locale: locale), late: card.state == .overdue, title: card.title, detail: card.address.street, action: action) {
            if let day = card.day {
                DayNumber(day: day, late: card.state == .overdue)
            } else {
                DeskPicture(face: DeskFace(name: card.deskName, bot: desk), size: 36)
            }
        } mark: {
            NeedMark(state: card.state)
        }
    }
}

private struct DeskNeedRow: View {
    let item: NeedsYouItem
    let name: String
    @Environment(\.deskAccess) private var access

    var body: some View {
        Button { access.open(DeskDestination(botId: item.deskId, threadId: item.threadId)) } label: {
            NeedLabel(tag: TodayWords.tag(item, desk: name), late: false, title: TodayWords.title(item), detail: nil, action: TodayWords.action(item)) {
                DeskPicture(face: access.face(botId: item.deskId, name: name), size: 36)
            } mark: {
                EmptyView()
            }
        }
        .buttonStyle(TodayRowStyle())
        .accessibilityHint("Opens the conversation with \(name)")
    }
}

/// Date or picture, then what it is, then what touching it does. Stacks at the largest text sizes.
private struct NeedLabel<Lead: View, Mark: View>: View {
    let tag: String
    let late: Bool
    let title: String
    let detail: String?
    let action: String
    @ViewBuilder let lead: Lead
    @ViewBuilder let mark: Mark

    var body: some View {
        LeadLayout { lead } content: { words }
            .padding(.vertical, 14)
            .accessibilityElement(children: .combine)
    }

    private var words: some View {
        let tagColor: Color = late ? TodayPalette.danger : TodayPalette.ink
        return VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                mark
                Text(tag).font(.footnote.weight(.medium)).foregroundStyle(tagColor)
            }
            Text(title).font(.body.weight(.medium)).foregroundStyle(TodayPalette.ink).lineLimit(4)
            if let detail { Text(detail).font(.subheadline).foregroundStyle(TodayPalette.secondary) }
            Text(action).font(.subheadline.weight(.medium)).foregroundStyle(TodayPalette.accentText).padding(.top, 5)
        }
        .multilineTextAlignment(.leading)
    }
}

/// A column for the date or the picture that holds from the top of the page to the bottom.
struct LeadLayout<Lead: View, Content: View>: View {
    @ViewBuilder let lead: Lead
    @ViewBuilder let content: Content
    @ScaledMetric(relativeTo: .body) private var column: CGFloat = 50
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: 6) {
                lead
                content
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            HStack(alignment: .top, spacing: 12) {
                lead.frame(width: column, alignment: .leading)
                content.frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

private struct NeedMark: View {
    let state: DealCard.State

    var body: some View {
        mark.frame(width: 8, height: 8).accessibilityHidden(true)
    }

    @ViewBuilder private var mark: some View {
        switch state {
        case .overdue: Circle().fill(TodayPalette.markOverdue)
        case .dueToday: Circle().fill(TodayPalette.markDue)
        case .signature: Circle().strokeBorder(TodayPalette.secondary, lineWidth: 1)
        }
    }
}

/// The day of the month, large enough to read across a room. The words beside it say the full date.
private struct DayNumber: View {
    let day: String
    let late: Bool
    @Environment(\.locale) private var locale

    var body: some View {
        Text(DealDates.number(day, locale: locale))
            .font(.largeTitle.monospacedDigit())
            .foregroundStyle(late ? TodayPalette.danger : TodayPalette.ink)
            .lineLimit(1)
            .fixedSize()
            .accessibilityHidden(true)
    }
}

/// A deadline in the coming week. Touching it opens the deal.
struct ComingUpRow: View {
    let due: DealDue
    @Environment(\.deskAccess) private var access
    @Environment(\.locale) private var locale

    private var deskName: String { DeskNames.deadline(side: due.side, status: due.dealStatus) }

    private var title: String {
        guard let time = due.deadline.dueTime else { return due.deadline.label }
        return "\(due.deadline.label) · \(DealDates.time(time, locale: locale))"
    }

    private var spokenDay: String {
        let day = DealDates.long(due.deadline.dueDate, locale: locale)
        guard let days = due.daysAway else { return day }
        return "\(day), \(DealDates.away(days: days, locale: locale))"
    }

    var body: some View {
        NavigationLink(value: TodayRoute.deal(due.dealId)) {
            HStack(alignment: .top, spacing: 12) {
                LeadLayout { dayBlock } content: { words }
                DeskPicture(face: DeskFace(name: deskName, bot: access.desks.desk(named: deskName)), size: 28)
            }
            .padding(.vertical, 12)
        }
        .buttonStyle(TodayRowStyle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(spokenDay). \(title), \(due.address)")
        .accessibilityHint("Opens the deal")
        .accessibilityAddTraits(.isButton)
    }

    private var dayBlock: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(DealDates.weekday(due.deadline.dueDate, locale: locale)).font(.footnote).foregroundStyle(TodayPalette.secondary)
            Text(DealDates.number(due.deadline.dueDate, locale: locale)).font(.title.monospacedDigit()).foregroundStyle(TodayPalette.ink)
        }
        .fixedSize()
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.body.weight(.medium)).foregroundStyle(TodayPalette.ink)
            Text(DealAddress(due.address).street).font(.subheadline).foregroundStyle(TodayPalette.secondary)
        }
        .multilineTextAlignment(.leading)
    }
}

/// A finished piece of work. A note on a deal opens the deal; other work opens the conversation it was done in.
struct DoneRow: View {
    let item: DoneItem
    let now: Date
    @Environment(\.deskAccess) private var access
    @Environment(\.locale) private var locale

    private var face: DeskFace { access.face(botId: item.botId, name: item.deskName) }

    var body: some View {
        if let dealId = item.dealId {
            NavigationLink(value: TodayRoute.deal(dealId)) { label }
                .buttonStyle(TodayRowStyle())
                .accessibilityHint("Opens the deal")
        } else {
            Button { access.open(DeskDestination(botId: item.botId, threadId: item.threadId)) } label: { label }
                .buttonStyle(TodayRowStyle())
                .accessibilityHint("Opens the conversation with \(item.deskName)")
        }
    }

    private var label: some View {
        LeadLayout { DeskPicture(face: face, size: 30) } content: {
            VStack(alignment: .leading, spacing: 3) {
                Text(item.text).font(.body).foregroundStyle(TodayPalette.ink)
                Text(verbatim: detail).font(.footnote).foregroundStyle(TodayPalette.secondary)
            }
            .multilineTextAlignment(.leading)
        }
        .padding(.vertical, 12)
        .accessibilityElement(children: .combine)
    }

    private var detail: String {
        [item.deskName, item.place, DealDates.ago(item.at, now: now, locale: locale)].filter { !$0.isEmpty }.joined(separator: " · ")
    }
}
