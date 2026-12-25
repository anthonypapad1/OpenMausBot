import CompanionCore
import SwiftUI

typealias TodayClientSource = @MainActor () -> CompanionClient?

/// Today's two reads, as a view watches them.
@MainActor
final class TodayModel: ObservableObject {
    @Published private(set) var deals = TodayRead<DealTodayView>()
    @Published private(set) var report = TodayRead<TodayReport>()
    private var feed: TodayFeed?

    init(client: @escaping TodayClientSource) {
        feed = TodayFeed(client: client) { [weak self] in self?.take() }
    }

    var phase: TodayPhase { TodayPhase(deals: deals, report: report) }

    /// The zone the deals' days are counted in: the computer's, once it has said.
    var timeZone: TimeZone { deals.value.flatMap { TimeZone(identifier: $0.timeZone) } ?? .current }

    private func take() {
        guard let feed else { return }
        deals = feed.deals
        report = feed.report
    }

    func refresh() async { await feed?.refresh(fresh: true) }

    /// Reads now and every minute until the page goes away or the app leaves the screen.
    func keepCurrent() async {
        await feed?.refresh(fresh: true)
        while !Task.isCancelled {
            try? await Task.sleep(nanoseconds: TodayFeed.pollSeconds * 1_000_000_000)
            guard !Task.isCancelled else { return }
            await feed?.refresh()
        }
    }

    func desksChanged(to desks: DeskStates) async { await feed?.desksChanged(to: desks) }
}

/// One read a page shows: the deal list, or one deal.
@MainActor
final class ReadModel<Value: Sendable>: ObservableObject {
    @Published private(set) var read = TodayRead<Value>()
    private let latest: LatestRead<Value>

    init(client: @escaping TodayClientSource, ask: @escaping @MainActor (CompanionClient) async throws -> Value) {
        let latest = LatestRead<Value> {
            guard let client = client() else { throw APIError.transport("This computer is offline.") }
            return try await ask(client)
        }
        self.latest = latest
        latest.changed = { [weak self, weak latest] in
            guard let self, let latest else { return }
            self.read = latest.current
        }
    }

    func refresh() async { await latest.refresh(fresh: true) }
}
