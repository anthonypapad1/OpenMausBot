import CompanionCore
import SwiftUI

/// The app once a computer is paired: the day, and the Desks. A chat asked for
/// from outside (a notification, a widget, a row on Today) opens under Desks.
struct HomeTabs: View {
    private enum Tab { case today, desks }

    @EnvironmentObject private var session: Session
    @State private var tab = HomeTabs.first

    var body: some View {
        TabView(selection: $tab) {
            today
                .tabItem { Label("Today", systemImage: "sun.max") }
                .tag(Tab.today)
            ChatListView()
                .tabItem { Label("Desks", systemImage: "house") }
                .tag(Tab.desks)
        }
        .tint(DeskPalette.accent)
        .onValueChange(of: session.pendingChat) { if $0 != nil { tab = .desks } }
        .onValueChange(of: session.notificationChat) { if $0 != nil { tab = .desks } }
        .onAppear {
            if session.pendingChat != nil || session.notificationChat != nil { tab = .desks }
        }
    }

    private var today: some View {
        TodayView(
            connectionID: session.connection?.id,
            desks: session.state.bots,
            client: { session.todayClient() },
            openDesk: open
        ) { face, size in
            if let bot = face.bot {
                BotAvatarView(bot: bot, size: size, mood: HouseMood.forBot(bot, last: nil))
            } else {
                HouseAvatar(color: DeskLook.color(name: face.name, given: "desk-stone"), size: size)
            }
        }
    }

    private func open(_ desk: DeskDestination) {
        guard let thread = desk.threadId ?? session.state.bot(desk.botId)?.threadId else { return }
        tab = .desks
        session.openChat(threadId: thread)
    }

    /// The UI tests start from the list of Desks.
    private static var first: Tab {
        #if DEBUG
        let arguments = ProcessInfo.processInfo.arguments
        if arguments.contains("-store-preview"), !arguments.contains("-today-preview") { return .desks }
        #endif
        return .today
    }
}
