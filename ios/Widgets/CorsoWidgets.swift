// The widget extension: the bot's Live Activity in the Dynamic Island and
// on the lock screen, and the home-screen widgets that render the updates
// snapshot. The face is the mascot engine's resting face for the state —
// the system renders a snapshot, so it cannot move here, but it changes
// with every update.
import ActivityKit
import SwiftUI
import WidgetKit

@main
struct CorsoWidgets: WidgetBundle {
    var body: some Widget {
        BotActivityWidget()
        NeedsYouWidget()
        UpdatesDigestWidget()
        WorkingMonitorWidget()
        if #available(iOS 17.0, *) {
            BotWidget()
        }
    }
}

struct BotActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: BotActivityAttributes.self) { context in
            LockScreenView(context: context)
                .activityBackgroundTint(.black)
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    RingedHouse(context: context, size: 68)
                        .padding(.leading, 2)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(context.state.headline)
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(.white)
                        Text(context.state.line)
                            .font(.system(size: 13))
                            .foregroundStyle(.white.opacity(0.7))
                            .lineLimit(2)
                        // the one clock iOS keeps ticking for us
                        Text(timerInterval: context.state.since...context.state.since.addingTimeInterval(86_400), countsDown: false)
                            .font(.system(size: 12, weight: .medium).monospacedDigit())
                            .foregroundStyle(.white.opacity(0.5))
                    }
                    .padding(.top, 2)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    if let threadId = context.state.approvalThreadId, let requestId = context.state.requestId {
                        AnswerButtons(context: context, threadId: threadId, requestId: requestId)
                            .padding(.top, 4)
                    }
                }
            } compactLeading: {
                HouseAvatar(color: context.attributes.color, size: 24, mood: HouseMood(rawValue: context.state.face) ?? .awake)
            } compactTrailing: {
                compactTrailing(context)
            } minimal: {
                HouseAvatar(color: context.attributes.color, size: 22, mood: HouseMood(rawValue: context.state.face) ?? .awake)
            }
            .keylineTint(DeskPalette.color(context.attributes.color))
        }
    }

    @ViewBuilder
    private func compactTrailing(_ context: ActivityViewContext<BotActivityAttributes>) -> some View {
        switch context.state.kind {
        case "needsYou":
            Image(systemName: "hand.raised.fill")
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(DeskPalette.color(context.attributes.color))
        case "working":
            Image(systemName: "circle.dotted")
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(.white.opacity(0.8))
        default:
            Circle().fill(DeskPalette.color(context.attributes.color)).frame(width: 8, height: 8)
        }
    }
}

private struct LockScreenView: View {
    let context: ActivityViewContext<BotActivityAttributes>

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            RingedHouse(context: context, size: 60)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    if context.state.kind == "needsYou" {
                        Image(systemName: "hand.raised.fill")
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(DeskPalette.color(context.attributes.color))
                    }
                    Text(context.state.headline)
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(.white)
                }
                Text(context.state.line)
                    .font(.system(size: 13))
                    .foregroundStyle(.white.opacity(0.7))
                    .lineLimit(2)
                if let threadId = context.state.approvalThreadId, let requestId = context.state.requestId {
                    AnswerButtons(context: context, threadId: threadId, requestId: requestId)
                        .padding(.top, 4)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(14)
    }
}

/// The card's options, as pills — exactly the options the card offered.
private struct AnswerButtons: View {
    let context: ActivityViewContext<BotActivityAttributes>
    let threadId: String
    let requestId: String

    var body: some View {
        // Answering from the activity itself is an interactive-widget feature,
        // and those arrived in iOS 17. Below that the buttons would be dead
        // pills, so say where the answer lives instead of pretending.
        if #available(iOS 17.0, *) {
            buttons
        } else {
            Text("Open Corso to answer")
                .font(.system(size: 13, weight: .medium))
                .foregroundStyle(.white.opacity(0.7))
        }
    }

    @available(iOS 17.0, *)
    private var buttons: some View {
        HStack(spacing: 8) {
            ForEach(context.state.options, id: \.self) { option in
                Button(intent: AnswerApprovalIntent(
                    threadId: threadId,
                    requestId: requestId,
                    choice: option,
                    isPermission: context.state.isPermission
                )) {
                    Text(option)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .frame(height: 34)
                        .background(
                            Capsule().fill(
                                option.caseInsensitiveCompare("Deny") == .orderedSame
                                    ? Color.white.opacity(0.16)
                                    : DeskPalette.color(context.attributes.color)
                            )
                        )
                }
                .buttonStyle(.plain)
            }
        }
    }
}

/// The house with a ring filling up around it. The system draws a snapshot,
/// so the house holds still; the ring is a timer-driven `ProgressView`, the
/// one kind of motion iOS keeps going in a Live Activity on its own.
private struct RingedHouse: View {
    let context: ActivityViewContext<BotActivityAttributes>
    let size: CGFloat

    var body: some View {
        ZStack {
            ProgressView(timerInterval: context.state.since...context.state.since.addingTimeInterval(60), countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }
                .progressViewStyle(.circular)
                .tint(DeskPalette.color(context.attributes.color))
                .frame(width: size + 14, height: size + 14)
            HouseAvatar(color: context.attributes.color, size: size, mood: HouseMood(rawValue: context.state.face) ?? .awake)
        }
    }
}
