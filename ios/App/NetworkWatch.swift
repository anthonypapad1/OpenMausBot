import CompanionCore
import Foundation
import Network

/// Tells the encrypted connection when the phone moves between Wi-Fi and
/// cellular, so it finds its new way to the Mac without waiting for the old
/// one to time out. It also says so once when the app comes back on screen.
@MainActor
final class NetworkWatch {
    static let shared = NetworkWatch()
    private var monitor: NWPathMonitor?

    func start() {
        guard monitor == nil else { return }
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { _ in
            Task { await SecureLinkPool.shared.networkChanged() }
        }
        monitor.start(queue: DispatchQueue(label: "ai.runcorso.network"))
        self.monitor = monitor
    }

    func stop() {
        monitor?.cancel()
        monitor = nil
    }
}
