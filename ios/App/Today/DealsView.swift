import CompanionCore
import SwiftUI

/// Every deal the Desks keep, open or closed, found by address.
struct DealsView: View {
    let timeZone: TimeZone
    @StateObject private var model: ReadModel<[DealListItem]>
    @State private var showsOpen = true
    @State private var query = ""

    init(client: @escaping TodayClientSource, timeZone: TimeZone) {
        self.timeZone = timeZone
        _model = StateObject(wrappedValue: ReadModel(client: client) { try await $0.deals(.all) })
    }

    var body: some View {
        TodayScroll {
            DealsPage(read: model.read, showsOpen: $showsOpen, query: query, now: Date(), timeZone: timeZone, retry: model.refresh)
        }
        .refreshable { await model.refresh() }
        .task { await model.refresh() }
        .searchable(text: $query, prompt: "Search by address")
        .navigationTitle("Deals")
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct DealsPage: View {
    let read: TodayRead<[DealListItem]>
    @Binding var showsOpen: Bool
    let query: String
    let now: Date
    let timeZone: TimeZone
    let retry: () async -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            switch TodayPhase(read) {
            case .loading: TodayLoading()
            case let .failed(failure): TodayProblem(failure: failure, retry: retry)
            case let .ready(staleSince):
                picker
                if let staleSince { TodayStaleNotice(since: staleSince, retry: retry) }
                list(DealListContent(read.value ?? [], open: showsOpen, query: query))
            }
        }
        .padding(.top, 12)
    }

    private var picker: some View {
        Picker("Show", selection: $showsOpen) {
            Text("Open").tag(true)
            Text("Closed").tag(false)
        }
        .pickerStyle(.segmented)
        .labelsHidden()
    }

    @ViewBuilder private func list(_ content: DealListContent) -> some View {
        if content.groups.isEmpty { empty }
        ForEach(content.groups) { group in
            DealGroup(group: group, now: now, timeZone: timeZone)
        }
    }

    @ViewBuilder private var empty: some View {
        if !query.trimmingCharacters(in: .whitespaces).isEmpty {
            TodayQuietLine(showsOpen ? "No open deal matches “\(query)”." : "No closed deal matches “\(query)”.")
        } else if showsOpen {
            TodayQuietLine("No open deals. Tell Deal Desk about one and it shows up here.")
        } else {
            TodayQuietLine("No closed deals yet.")
        }
    }
}

private struct DealGroup: View {
    let group: DealListContent.Group
    let now: Date
    let timeZone: TimeZone

    var body: some View {
        TodaySection(title: LocalizedStringKey(TodayWords.status(group.status))) {
            LazyVStack(spacing: 0) {
                ForEach(group.deals) { item in
                    TodayRule()
                    DealRow(item: item, now: now, timeZone: timeZone)
                }
            }
        }
    }
}

private struct DealRow: View {
    let item: DealListItem
    let now: Date
    let timeZone: TimeZone
    @Environment(\.locale) private var locale

    private var address: DealAddress { DealAddress(item.deal.address) }

    var body: some View {
        NavigationLink(value: TodayRoute.deal(item.deal.id)) {
            HStack(alignment: .center, spacing: 12) {
                words.frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.forward").font(.footnote.weight(.semibold)).foregroundStyle(TodayPalette.secondary)
                    .accessibilityHidden(true)
            }
            .padding(.vertical, 14)
            .accessibilityElement(children: .combine)
        }
        .buttonStyle(TodayRowStyle())
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(address.street).font(.body.weight(.medium)).foregroundStyle(TodayPalette.ink)
            if !address.place.isEmpty { Text(address.place).font(.subheadline).foregroundStyle(TodayPalette.secondary) }
            Text(verbatim: TodayWords.facts(item.deal, locale: locale)).font(.subheadline).foregroundStyle(TodayPalette.secondary)
            when.padding(.top, 3)
        }
        .multilineTextAlignment(.leading)
    }

    @ViewBuilder private var when: some View {
        if item.deal.status.isOpen {
            if let next = item.nextDeadline { DealNextDate(deadline: next, now: now, timeZone: timeZone) }
        } else if item.deal.status == .closed, let day = item.deal.closingDate {
            Text("Closed \(DealDates.withYear(day, locale: locale))").font(.subheadline).foregroundStyle(TodayPalette.ink)
        }
    }
}

/// "Appraisal · Tue, Nov 24", marked when it is late or due.
private struct DealNextDate: View {
    let deadline: DealDeadline
    let now: Date
    let timeZone: TimeZone
    @Environment(\.locale) private var locale

    var body: some View {
        let state = deadline.state(now: now, timeZone: timeZone, dealIsOpen: true)
        let color: Color = state == .overdue ? TodayPalette.danger : TodayPalette.ink
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            if state != .ahead { DealDateMark(state: state) }
            Text(verbatim: words(state)).font(.subheadline.weight(.medium)).foregroundStyle(color)
        }
    }

    private func words(_ state: DealDateRow.State) -> String {
        switch state {
        case .overdue:
            return [TodayWords.state(state), deadline.label, DealDates.short(deadline.dueDate, locale: locale)].joined(separator: " · ")
        case .today:
            let time = deadline.dueTime.map { DealDates.time($0, locale: locale) }
            return [TodayWords.state(state), deadline.label, time].compactMap { $0 }.joined(separator: " · ")
        case .ahead, .passed, .done, .waived:
            return "\(deadline.label) · \(DealDates.shortWithTime(deadline.dueDate, deadline.dueTime, locale: locale))"
        }
    }
}
