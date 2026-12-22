import type { OutboundPolicy, SendLimitReason } from "../shared/outbound.ts";
import { DEFAULT_OUTBOUND_POLICY, isOutboundTool, normalizeOutboundPolicy } from "../shared/outbound.ts";
import type { Notification } from "../shared/notification.ts";
import { HELD_NOTE } from "./auto-approve.ts";
import { appendDecision } from "./decision-log.ts";
import type { HeldRefusal } from "./held-refusal.ts";
import { buildNotification } from "./notify.ts";
import type { OutboundRequestService } from "./outbound-requests.ts";
import { CODE_SHOWN_MAX, fetchesFileLink, outboundCard, type CardCall } from "./outbound-requests.ts";
import type { SendLimit } from "./send-limit.ts";
import { sendWeight } from "./send-weight.ts";
import type { BotRecord, GroupRecord, Store } from "./store.ts";
import { turnWaitedOnPerson } from "./waiting-on-person.ts";
import { serverLine } from "./server-lines.ts";

/** How long a card for a send or a change waits on the person before it times out. The engine's own limit on one tool call
 * has to outlast it (server/harness-budget.ts, RELAY_TIMEOUT_MS in server/connector-proxy.ts, server/drivers/codex.ts). */
export const OUTBOUND_HOLD_MS = 9 * 60_000;
/** The decision log keeps the start of what a card said; the card itself, in the conversation, has all of it. */
export const LOGGED_SUMMARY_MAX = 2_000;

/** The bot fields the hold reads. */
export type OutboundHoldBot = Pick<BotRecord, "id" | "name" | "color" | "outbound" | "avatarUrl" | "notifications">;

export interface OutboundHoldDeps {
  store: Pick<Store, "appendMessage" | "bot" | "messagesFor" | "patchMessage" | "setActivity" | "setTaskActivity" | "taskByThread">;
  dataDir: string;
  outboundRequests: OutboundRequestService;
  /** Today's counts, for a bot that may send up to a number a day. */
  sendLimit: Pick<SendLimit, "take">;
  /** How long a card waits before it times out. */
  holdMs: number;
  connectorThread: (botId: string, threadId: string) => { group?: GroupRecord } | null;
  activeGroupTurnForBot: (botId: string) => { threadId: string } | null;
  notify: (notification: Notification | null) => void;
  /** The language of the person the thread's cards are for. */
  threadLanguage?: (threadId: string) => string | undefined;
  /** Whether the bot's run in this thread has nobody watching (a routine's run). */
  isUnattended?: (botId: string, threadId: string) => boolean;
}

/** What a bot's unattended run is told at once, instead of a card nobody is there to answer. */
export const UNATTENDED_CANNOT_FETCH = "Corso did not fetch this file: this run has nobody watching, and the app hands back a link to the "
  + "file that opens for anyone, which needs the person's OK each time. Do not retry it in this run. Say which file is needed, so the "
  + "person can ask for it in a chat.";

export type OutboundHoldAnswer = { ok: true; approved: boolean; /** What today counts now, this call included, when it goes under the daily limit. */ counted?: number } | ({ ok: false } & HeldRefusal);

type HeldCall = Pick<CardCall, "slug" | "code" | "service" | "deletes" | "contact">;

/** On the card of a bot with a daily limit: why this one asks. Older apps and phones show this English. */
export const LIMIT_NOTE: Record<SendLimitReason, string> = {
  reached: "It has used today's limit for sending without asking, so it asks you first.",
  short: "This would go over today's limit for sending without asking, so it asks you first.",
  always: "Payments, signatures and deletions always ask you first.",
  unknown: "Corso can't tell how many people this reaches, so it asks you first.",
  unreadable: "Corso can't tell how many it has sent today, so it asks you first.",
};

/** The rule a send or a change goes out under without the card, or null when it waits on the card. Only the person's own
 * "Send without asking" lets one go: no access level stands in for it, Full included.
 * Security: `alwaysAsks` (see asksEveryTime) waits on the card at every access level and under every sending rule. */
export function sendsWithoutAsking(rule: OutboundPolicy | undefined, fullAccess: boolean, opaque: boolean, alwaysAsks = false): "allow" | null {
  if (alwaysAsks) return null;
  // A call it cannot inspect (an app tool this app does not know) goes out under "allow" only at Full access.
  return (rule ?? DEFAULT_OUTBOUND_POLICY).policy === "allow" && (!opaque || fullAccess) ? "allow" : null;
}

/** Calls the person approves one by one. Two can leave a file behind a link anyone can open: code run on Composio's
 * servers, which can put a file in its storage, and a tool that fetches a file, which Composio answers with such a link.
 * The third changes how someone on a deal is reached, which is where a closing's money and papers go. */
export function asksEveryTime(calls: readonly HeldCall[]): boolean {
  return calls.some((call) => call.code === true || call.contact !== undefined || fetchesFileLink(call));
}

/** The daily limit a bot sends under, or null. */
function dailyLimit(rule: OutboundPolicy | undefined): number | null {
  const kept = normalizeOutboundPolicy(rule);
  return kept?.policy === "limit" ? kept.perDay : null;
}

/** What a held call is, for its card and its refusals. A deal's contact is a call of its own. Of the apps' calls, code
 * comes first, since nothing here can tell what it sends; then a send anywhere in the batch, then any other change.
 * Fetching files is none of these. */
type HeldKind = "send" | "code" | "change" | "file" | "contact";
function heldKind(calls: readonly HeldCall[]): HeldKind {
  if (calls.some((call) => call.contact !== undefined)) return "contact";
  if (calls.some((call) => call.code === true)) return "code";
  if (calls.some((call) => call.service ? !call.deletes : isOutboundTool(call.slug))) return "send";
  return calls.length > 0 && calls.every(fetchesFileLink) ? "file" : "change";
}
const DID: Record<HeldKind, string> = { send: "send this", code: "run this", change: "make this change", file: "fetch this file", contact: "change this contact" };
const HELD_CODE = { send: "approval.held.outbound", code: "approval.held.outbound", change: "approval.held.change", file: "approval.held.fileLink", contact: "approval.held.contact" } as const satisfies Record<HeldKind, keyof typeof HELD_NOTE>;

/** What the bot does about a card nobody answered: the work is kept where the person will find it. */
const KEEP_IT = "Put exactly what you would have sent or changed in your reply (an email can also be saved as a draft), so the person can say yes to it in this chat";
const NOBODY_ANSWERED = `nobody answered the approval in time. ${KEEP_IT}. Do not try it again before they do.`;
/** An unattended run's later sends and changes, once a card of the same run went unanswered. */
const NOBODY_THERE = `nobody answered this run's earlier approval, so it is not asked for another. ${KEEP_IT}. Do not try any send or change again in this run.`;

const CODE_TOO_LONG = "Corso did not run this: the code is too long to show the person in full, and they approve each run "
  + `by reading it. Run it in smaller parts (under ${CODE_SHOWN_MAX.toLocaleString("en-US")} characters each).`;

export interface OutboundHold {
  /** A send or a change goes out without asking (the bot's rule is "allow", or "limit" with room left today, which this
   * counts at once, before it can go out) or waits on the person's card. `fullAccess`: the turn
   * runs at Full access. `show`: what the card says of a call whose arguments don't (server/draft-on-card.ts), read
   * before the card and again after the OK. `signal`: whoever made the call stopped waiting, so its card goes too. */
  hold(input: { bot: OutboundHoldBot; threadId: string; tool: string; calls: CardCall[]; opaque: boolean; fullAccess: boolean; active: () => boolean; show?: (calls: CardCall[]) => Promise<CardCall[]>; signal?: AbortSignal }): Promise<OutboundHoldAnswer>;
  /** At dispatch time, against the bot as it is now: a call that needs no card is recorded; otherwise the hold must have been approved, or have `counted` it under a limit the bot still has. Throws the refusal text. */
  beforeDispatch(input: { bot: OutboundHoldBot; threadId: string; tool: string; calls?: readonly HeldCall[]; opaque: boolean; fullAccess: boolean; approved: boolean; counted?: number }): void;
}

export function createOutboundHold(deps: OutboundHoldDeps): OutboundHold {
  const { store, outboundRequests, connectorThread, activeGroupTurnForBot, notify } = deps;
  const DATA_DIR = deps.dataDir;
  const { holdMs } = deps;
  /** Unattended runs whose card nobody answered, by bot and conversation, with whether that run still goes on. */
  const unanswered = new Map<string, () => boolean>();

  return {
    async hold({ bot: currentSender, threadId, tool: outboundTool, calls: outboundCalls, opaque, fullAccess, active, show, signal }) {
      const refuseOutbound = (text: string): OutboundHoldAnswer => ({ ok: false, text });
      const settled = (text: string): OutboundHoldAnswer => ({ ok: false, text, settled: true });
      if (outboundCalls.some((call) => call.code === true && (JSON.stringify(call.arguments) ?? "").length > CODE_SHOWN_MAX)) return refuseOutbound(CODE_TOO_LONG);
      if (!sendsWithoutAsking(currentSender.outbound, fullAccess, opaque, asksEveryTime(outboundCalls))) {
        const perDay = dailyLimit(currentSender.outbound);
        let limit: { reason: SendLimitReason; perDay: number } | undefined;
        if (perDay !== null && !asksEveryTime(outboundCalls)) {
          const weight = sendWeight(outboundCalls, opaque);
          const taken = "count" in weight ? deps.sendLimit.take(currentSender.id, weight.count, perDay) : null;
          if (taken?.ok) return { ok: true, approved: false, counted: taken.used };
          limit = { reason: taken ? taken.why : (weight as { asks: "always" | "unknown" }).asks, perDay };
        }
        const fetchesFile = outboundCalls.some(fetchesFileLink);
        const kind = heldKind(outboundCalls);
        const did = DID[kind];
        // Nobody is watching a routine's run: no rule lets a file fetch go by itself, so it is refused now rather than after the card times out.
        if (fetchesFile && deps.isUnattended?.(currentSender.id, threadId)) return settled(UNATTENDED_CANNOT_FETCH);
        const run = `${currentSender.id}/${threadId}`;
        if (unanswered.get(run)?.()) return settled(`Corso did not ${did}: ${NOBODY_THERE}`);
        const { app, calls, summary } = outboundCard(show ? await show(outboundCalls) : outboundCalls);
        if (!active() || signal?.aborted) return refuseOutbound(`Corso did not ${did}: this turn has ended.`);
        const owner = connectorThread(currentSender.id, threadId);
        const held = outboundRequests.open({ botId: currentSender.id, threadId, tool: outboundTool, timeoutMs: holdMs, signal });
        const card = store.appendMessage(threadId, {
          role: "bot",
          kind: "options",
          ...(owner?.group ? { from: { botId: currentSender.id, name: currentSender.name, color: currentSender.color } } : {}),
          card: {
            title: kind === "file" ? serverLine(deps.threadLanguage?.(threadId), "server.outbound.getFile")
              : kind === "change" || kind === "contact" ? serverLine(deps.threadLanguage?.(threadId), "server.outbound.change") : "Send on your behalf?",
            subtitle: summary,
            options: ["Allow", "Deny"],
            requestId: held.requestId,
            tool: outboundTool,
            held: limit ? LIMIT_NOTE[limit.reason] : HELD_NOTE[HELD_CODE[kind]],
            heldCode: HELD_CODE[kind],
            outboundRequest: { tool: outboundTool, app, calls, ...(limit ? { limit } : {}) },
          },
        });
        appendDecision(DATA_DIR, {
          threadId, requestId: held.requestId, botId: currentSender.id, botName: currentSender.name,
          tool: outboundTool, summary: summary.slice(0, LOGGED_SUMMARY_MAX), decision: "card-shown", source: "outbound",
        });
        if (owner?.group) {
          if (activeGroupTurnForBot(currentSender.id)?.threadId === threadId) store.setActivity(currentSender.id, "waiting-on-you");
        } else if (store.taskByThread(currentSender.id, threadId)?.busy) {
          store.setTaskActivity(currentSender.id, threadId, "waiting-on-you");
        }
        notify(buildNotification("approval", currentSender, threadId, summary.slice(0, 400), { avatarUrl: currentSender.avatarUrl }));
        const answer = await held.answer;
        outboundRequests.forget(held.requestId);
        if (active()) {
          const waiting = store.bot(currentSender.id);
          if (owner?.group) {
            if (activeGroupTurnForBot(currentSender.id)?.threadId === threadId && turnWaitedOnPerson(waiting)) store.setActivity(waiting.id, "working");
          } else if (turnWaitedOnPerson(store.taskByThread(currentSender.id, threadId))) {
            store.setTaskActivity(currentSender.id, threadId, "working");
          }
        }
        if (answer !== "allow") {
          if (answer !== "deny") {
            const stale = store.messagesFor(threadId).find((message) => message.id === card.id);
            if (stale?.card && !stale.card.answered) {
              store.patchMessage(threadId, stale.id, { card: { ...stale.card, answered: "unavailable", dismissed: true } });
            }
            // Nobody is there to answer the next one either, and each would hold the run for as long again.
            if (answer === "timeout" && deps.isUnattended?.(currentSender.id, threadId)) unanswered.set(run, active);
          }
          return settled(`Corso did not ${did}: ${answer === "timeout" ? NOBODY_ANSWERED
            : answer === "withdrawn" ? "the call was stopped before the person answered."
              : "the user declined. Do not retry it; ask the user what they would like instead."}`);
        }
        // Security: the person allowed what the card said. A draft edited while it waited says something else.
        if (show && outboundCard(await show(outboundCalls)).summary !== summary) return refuseOutbound(`Corso did not ${did}: it changed after the person was asked, so they did not see what it says now. Try it once more, so they are asked about it as it is.`);
        return { ok: true, approved: true };
      }
      return { ok: true, approved: false };
    },
    beforeDispatch({ bot: fresh, threadId, tool: outboundTool, calls = [], opaque, fullAccess, approved, counted }) {
      const perDay = dailyLimit(fresh.outbound);
      const rule = sendsWithoutAsking(fresh.outbound, fullAccess, opaque, asksEveryTime(calls))
        ?? (counted !== undefined && perDay !== null && counted <= perDay ? "limit" : null);
      if (rule) {
        appendDecision(DATA_DIR, { threadId, botId: fresh.id, botName: fresh.name, tool: outboundTool, decision: "auto-approved", source: "outbound", rule });
      } else if (!approved) {
        throw new Error("The outbound policy changed. Ask for approval again before trying this.");
      }
    },
  };
}
