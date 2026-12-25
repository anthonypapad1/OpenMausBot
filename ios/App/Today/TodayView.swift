import CompanionCore
import SwiftUI

enum TodayRoute: Hashable {
    case deals
    case deal(String)
}

/// The Today tab: what needs the person, what is coming up, and what their Desks did, with the deals behind it.
///
/// It reads and never writes. Anything that needs the person opens a conversation through `openDesk`. It holds its own
/// `NavigationStack`, so the app gives it a tab and not a place in another stack.
struct TodayView: View {
    private let connectionID: String?
    private let client: TodayClientSource
    private let access: DeskAccess

    /// - Parameters:
    ///   - connectionID: the paired computer. Another one starts the page over, so one computer's deals never show under
    ///     another's name.
    ///   - client: the client the app is using now, asked before every read.
    ///   - openDesk: shows a Desk's conversation, the one named or the one it is on.
    ///   - avatar: a Desk's picture at a size. `DeskFace.bot` is nil when the Desk is not on this computer.
    init<Avatar: View>(
        connectionID: String?,
        desks: [Bot],
        client: @escaping TodayClientSource,
        openDesk: @escaping (DeskDestination) -> Void,
        @ViewBuilder avatar: @escaping (DeskFace, CGFloat) -> Avatar
    ) {
        self.connectionID = connectionID
        self.client = {
            guard let client = client(), client.connection.id == connectionID else { return nil }
            return client
        }
        access = DeskAccess(desks: desks, open: openDesk, avatar: { AnyView(avatar($0, $1)) })
    }

    var body: some View {
        TodayStack(client: client, desks: access.desks)
            .id(connectionID)
            .environment(\.deskAccess, access)
            .tint(TodayPalette.accentText)
    }
}

private struct TodayStack: View {
    let client: TodayClientSource
    let desks: [Bot]
    @StateObject private var model: TodayModel
    @State private var path: [TodayRoute] = []
    @Environment(\.scenePhase) private var scenePhase

    init(client: @escaping TodayClientSource, desks: [Bot]) {
        self.client = client
        self.desks = desks
        _model = StateObject(wrappedValue: TodayModel(client: client))
    }

    var body: some View {
        NavigationStack(path: $path) {
            TodayScroll(width: 1_040) {
                TodayPage(deals: model.deals, report: model.report, desks: desks, now: Date(), retry: model.refresh)
            }
            .refreshable { await model.refresh() }
            .task(id: scenePhase) { if scenePhase == .active { await model.keepCurrent() } }
            .navigationTitle("Today")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { toolbar }
            .navigationDestination(for: TodayRoute.self, destination: page)
        }
        .transformEnvironment(\.deskAccess) { access in access.showDeal = { path.append(.deal($0)) } }
        .task(id: DeskStates(desks)) { await model.desksChanged(to: DeskStates(desks)) }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .navigationBarTrailing) {
            if model.deals.value?.dealsWithheld != true { NavigationLink("Deals", value: TodayRoute.deals) }
        }
    }

    @ViewBuilder private func page(_ route: TodayRoute) -> some View {
        switch route {
        case .deals: DealsView(client: client, timeZone: model.timeZone)
        case let .deal(id): DealDetailView(id: id, client: client, timeZone: model.timeZone)
        }
    }
}

/// What the Today tab shows for a pair of reads.
struct TodayPage: View {
    let deals: TodayRead<DealTodayView>
    let report: TodayRead<TodayReport>
    let desks: [Bot]
    let now: Date
    let retry: () async -> Void

    var body: some View {
        let content = TodayContent(deals: deals.value, report: report.value, desks: desks)
        VStack(alignment: .leading, spacing: 28) {
            TodayHeader(day: deals.value?.today, timeZone: deals.value?.timeZone, content: content, now: now)
            switch TodayPhase(deals: deals, report: report) {
            case .loading: TodayLoading()
            case let .failed(failure): TodayProblem(failure: failure, retry: retry)
            case let .ready(staleSince):
                if let staleSince { TodayStaleNotice(since: staleSince, retry: retry) }
                TodayColumns(content: content, now: now)
            }
        }
        .padding(.top, 12)
    }
}

private struct TodayHeader: View {
    let day: String?
    let timeZone: String?
    let content: TodayContent
    let now: Date
    @Environment(\.locale) private var locale

    private var greeting: String { TodayWords.greeting(DayPart(hour: DealDates.hour(of: now, in: timeZone))) }
    private var date: String { DealDates.long(day ?? DealDates.day(of: now, in: .current), locale: locale) }
    /// "All caught up" is said only once both reads have answered.
    private var counted: Bool { !content.needs.isEmpty || content.complete }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: counted ? "\(greeting) \(date)" : date).font(.subheadline).foregroundStyle(TodayPalette.secondary)
            Text(counted ? TodayWords.headline(content.needs.count) : greeting)
                .font(.largeTitle)
                .foregroundStyle(TodayPalette.ink)
                .accessibilityAddTraits(.isHeader)
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// One column on a phone; what is done moves beside the rest where an iPad has the room.
private struct TodayColumns: View {
    let content: TodayContent
    let now: Date
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if typeSize.isAccessibilitySize {
            stacked
        } else {
            ViewThatFits(in: .horizontal) {
                sideBySide
                stacked
            }
        }
    }

    private var sideBySide: some View {
        HStack(alignment: .top, spacing: 48) {
            VStack(spacing: 32) { ahead }.frame(minWidth: 480, maxWidth: .infinity)
            TodayDone(items: content.done, now: now).frame(width: 300)
        }
    }

    private var stacked: some View {
        VStack(spacing: 32) {
            ahead
            TodayDone(items: content.done, now: now)
        }
    }

    @ViewBuilder private var ahead: some View {
        if !content.needs.isEmpty { TodayNeeds(needs: content.needs) }
        if content.dealsWithheld {
            TodayQuietLine("Deals are kept to your team's admins, so this shows your Desks' work.")
                .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            TodayComingUp(rows: content.comingUp)
        }
    }
}

private struct TodayNeeds: View {
    let needs: [TodayNeed]

    var body: some View {
        TodaySection(title: "Needs you") {
            ForEach(needs) { need in
                TodayRule()
                TodayNeedRow(need: need)
            }
        }
    }
}

private struct TodayComingUp: View {
    let rows: [DealDue]

    var body: some View {
        TodaySection(title: "Coming up", note: "Next 7 days") {
            if rows.isEmpty { TodayQuietLine("Nothing is due in the next 7 days.") }
            ForEach(rows, id: \.deadline.id) { due in
                TodayRule()
                ComingUpRow(due: due)
            }
        }
    }
}

private struct TodayDone: View {
    let items: [DoneItem]
    let now: Date

    var body: some View {
        TodaySection(title: "Done for you") {
            if items.isEmpty { TodayQuietLine("What your Desks finish shows up here.") }
            ForEach(items) { item in
                TodayRule()
                DoneRow(item: item, now: now)
            }
        }
    }
}
