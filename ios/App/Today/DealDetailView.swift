import CompanionCore
import SwiftUI

/// One deal: its dates, documents, people and what the Desks did on it. A Desk changes a deal, so the page offers the
/// Desk to ask rather than anything to edit.
struct DealDetailView: View {
    let timeZone: TimeZone
    @StateObject private var model: ReadModel<DealDetail>

    init(id: String, client: @escaping TodayClientSource, timeZone: TimeZone) {
        self.timeZone = timeZone
        _model = StateObject(wrappedValue: ReadModel(client: client) { try await $0.deal(id: id) })
    }

    var body: some View {
        TodayScroll {
            DealPage(read: model.read, now: Date(), timeZone: timeZone, retry: model.refresh)
        }
        .refreshable { await model.refresh() }
        .task { await model.refresh() }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let detail = model.read.value, model.read.failure != .gone { DealAskBar(deskName: detail.deskName) }
        }
        .navigationTitle("Deal")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// The Desk to ask, always within reach of a thumb.
struct DealAskBar: View {
    let deskName: String
    @Environment(\.deskAccess) private var access

    var body: some View {
        if let desk = access.desks.desk(named: deskName) {
            VStack(spacing: 0) {
                TodayRule()
                Button { access.open(DeskDestination(botId: desk.id)) } label: {
                    Text(TodayWords.ask(desk.name)).frame(maxWidth: 400)
                }
                .buttonStyle(TodayPrimaryButtonStyle())
                .accessibilityHint("Opens the conversation, where you can ask for a change")
                .padding(.horizontal, 20)
                .padding(.vertical, 10)
            }
            .frame(maxWidth: .infinity)
            .background(TodayPalette.paper.ignoresSafeArea(edges: .bottom))
        }
    }
}

struct DealPage: View {
    let read: TodayRead<DealDetail>
    let now: Date
    let timeZone: TimeZone
    let retry: () async -> Void

    /// A deal that has been removed is not shown as it was.
    private var phase: TodayPhase { read.failure == .gone ? .failed(.gone) : TodayPhase(read) }

    var body: some View {
        VStack(alignment: .leading, spacing: 32) {
            switch phase {
            case .loading: TodayLoading()
            case let .failed(failure): TodayProblem(failure: failure, retry: retry)
            case let .ready(staleSince):
                if let detail = read.value {
                    DealHeader(deal: detail.deal)
                    if let staleSince { TodayStaleNotice(since: staleSince, retry: retry) }
                    DealDateList(rows: detail.dates(now: now, timeZone: timeZone))
                    DealDocuments(documents: detail.documents)
                    DealPeople(people: detail.parties)
                    DealWork(activity: detail.recentActivity, now: now)
                }
            }
        }
        .padding(.top, 12)
    }
}

private struct DealHeader: View {
    let deal: Deal
    @Environment(\.locale) private var locale

    private var facts: String {
        [TodayWords.status(deal.status), TodayWords.facts(deal, locale: locale)].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    var body: some View {
        let address = DealAddress(deal.address)
        VStack(alignment: .leading, spacing: 4) {
            VStack(alignment: .leading, spacing: 4) {
                Text(address.street).font(.largeTitle).foregroundStyle(TodayPalette.ink)
                if !address.place.isEmpty { Text(address.place).font(.body).foregroundStyle(TodayPalette.secondary) }
                Text(verbatim: facts).font(.body).foregroundStyle(TodayPalette.ink).padding(.top, 6)
            }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            if let link = deal.transactionLink { transaction(link) }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private func transaction(_ link: URL) -> some View {
        Link(destination: link) {
            Label("Open the transaction", systemImage: "arrow.up.forward.square")
                .font(.body.weight(.medium))
                .foregroundStyle(TodayPalette.accentText)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .accessibilityHint("Opens \(link.host ?? "") in your browser")
    }
}

private struct DealDateList: View {
    let rows: [DealDateRow]

    var body: some View {
        TodaySection(title: "Dates") {
            if rows.isEmpty { TodayQuietLine("No dates yet.") }
            ForEach(rows) { row in
                TodayRule()
                DealDateLine(row: row)
            }
        }
    }
}

struct DealDateMark: View {
    let state: DealDateRow.State

    var body: some View {
        mark.frame(width: 10, height: 10).accessibilityHidden(true)
    }

    @ViewBuilder private var mark: some View {
        switch state {
        case .overdue: Circle().fill(TodayPalette.markOverdue)
        case .today: Circle().fill(TodayPalette.markDue)
        case .done: Circle().fill(TodayPalette.markDone)
        case .ahead, .passed, .waived: Circle().strokeBorder(TodayPalette.secondary, lineWidth: 1.5)
        }
    }
}

private struct DealDateLine: View {
    let row: DealDateRow
    @Environment(\.locale) private var locale
    @Environment(\.dynamicTypeSize) private var typeSize

    private var settled: Bool { row.state == .done || row.state == .waived }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            DealDateMark(state: row.state)
            if typeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 4) {
                    name
                    day
                }
            } else {
                name.frame(maxWidth: .infinity, alignment: .leading)
                day
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.vertical, 11)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private var day: some View {
        Text(verbatim: DealDates.shortWithTime(row.day, row.time, locale: locale))
            .font(.subheadline.monospacedDigit())
            .foregroundStyle(TodayPalette.secondary)
    }

    private var name: some View {
        let ink: Color = settled ? TodayPalette.secondary : TodayPalette.ink
        let stateInk: Color = row.state == .overdue ? TodayPalette.danger : TodayPalette.secondary
        return VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: TodayWords.name(row.name)).font(.body.weight(settled ? .regular : .medium)).foregroundStyle(ink)
            if row.state != .ahead { Text(TodayWords.state(row.state)).font(.footnote).foregroundStyle(stateInk) }
        }
    }
}

private struct DealDocuments: View {
    let documents: [DealDocument]

    var body: some View {
        TodaySection(title: "Documents") {
            if documents.isEmpty { TodayQuietLine("No documents yet.") }
            ForEach(documents) { document in
                TodayRule()
                DealDocumentLine(document: document)
            }
        }
    }
}

private struct DealDocumentLine: View {
    let document: DealDocument

    private var symbol: String {
        switch document.status {
        case .signed: return "checkmark.seal"
        case .received: return "doc"
        case .needsSignature: return "signature"
        case .missing: return "doc.badge.ellipsis"
        case .unknown: return "questionmark.circle"
        }
    }

    private var detail: String {
        let status = TodayWords.document(document.status)
        return document.required == false ? "\(status) · \(String(localized: "Optional"))" : status
    }

    var body: some View {
        let waiting = document.status == .needsSignature || (document.status == .missing && document.required != false)
        let ink: Color = waiting ? TodayPalette.ink : TodayPalette.secondary
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: symbol).foregroundStyle(ink).frame(width: 24).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(document.name).font(.body).foregroundStyle(TodayPalette.ink)
                Text(verbatim: detail).font(.footnote.weight(waiting ? .medium : .regular)).foregroundStyle(ink)
            }
        }
        .padding(.vertical, 11)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

private struct DealPeople: View {
    let people: [DealParty]

    var body: some View {
        TodaySection(title: "People") {
            if people.isEmpty { TodayQuietLine("Nobody yet.") }
            ForEach(people) { person in
                TodayRule()
                DealPersonLine(person: person)
            }
        }
    }
}

private struct DealPersonLine: View {
    let person: DealParty

    var body: some View {
        HStack(alignment: .center, spacing: 4) {
            words.frame(maxWidth: .infinity, alignment: .leading)
            if let call = person.callURL { reach(call, "phone", "Call \(person.name)") }
            if let mail = person.mailURL { reach(mail, "envelope", "Email \(person.name)") }
        }
        .padding(.vertical, 8)
        .frame(minHeight: 60)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(person.name).font(.body.weight(.medium)).foregroundStyle(TodayPalette.ink)
            Text(TodayWords.role(person.role)).font(.footnote).foregroundStyle(TodayPalette.secondary)
            ForEach([person.phone, person.email].compactMap { $0 }, id: \.self) { contact in
                Text(verbatim: contact).font(.footnote).foregroundStyle(TodayPalette.secondary).textSelection(.enabled)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func reach(_ url: URL, _ symbol: String, _ label: LocalizedStringKey) -> some View {
        Link(destination: url) {
            Image(systemName: symbol)
                .font(.title3)
                .foregroundStyle(TodayPalette.accentText)
                .frame(minWidth: 48, minHeight: 48)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(label)
    }
}

private struct DealWork: View {
    let activity: [DealActivity]
    let now: Date

    var body: some View {
        TodaySection(title: "Activity") {
            if activity.isEmpty { TodayQuietLine("What your Desks do on this deal shows up here.") }
            ForEach(activity) { item in
                TodayRule()
                DealWorkLine(item: item, now: now)
            }
        }
    }
}

private struct DealWorkLine: View {
    let item: DealActivity
    let now: Date
    @Environment(\.deskAccess) private var access
    @Environment(\.locale) private var locale

    var body: some View {
        LeadLayout { DeskPicture(face: access.face(botId: item.botId, name: item.botName), size: 30) } content: {
            VStack(alignment: .leading, spacing: 3) {
                Text(item.summary).font(.body).foregroundStyle(TodayPalette.ink)
                Text(verbatim: "\(item.botName) · \(DealDates.ago(item.at, now: now, locale: locale))")
                    .font(.footnote)
                    .foregroundStyle(TodayPalette.secondary)
            }
        }
        .padding(.vertical, 12)
        .accessibilityElement(children: .combine)
    }
}
