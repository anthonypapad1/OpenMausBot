import { randomUUID } from "node:crypto";
import { returnsFileLink, type ConnectorCall } from "../shared/outbound.ts";
import { describeTool } from "./activity.ts";
import { callFields, TEXT_SHOWN_MAX } from "./call-fields.ts";

/** The most code the card shows in full. A longer run is refused (server/outbound-hold.ts): the person approves what they can read. */
export const CODE_SHOWN_MAX = 20_000;

/** "withdrawn": whoever made the call stopped waiting for it. */
export type OutboundAnswer = "allow" | "deny" | "timeout" | "withdrawn";

interface Held {
  botId: string;
  threadId: string;
  tool: string;
  settle: (answer: OutboundAnswer) => void;
  answered?: OutboundAnswer;
  timer: ReturnType<typeof setTimeout>;
}

export type OutboundResolution =
  | { claimed: false }
  | { claimed: true; state: "allowed" | "denied" }
  | { claimed: true; state: "already_settled"; behavior: OutboundAnswer };

export class OutboundRequestService {
  private held = new Map<string, Held>();

  open(input: { botId: string; threadId: string; tool: string; timeoutMs: number; signal?: AbortSignal }): {
    requestId: string;
    answer: Promise<OutboundAnswer>;
  } {
    const requestId = randomUUID();
    let settle!: (answer: OutboundAnswer) => void;
    const answer = new Promise<OutboundAnswer>((resolve) => {
      settle = resolve;
    });
    const timer = setTimeout(() => this.settle(requestId, "timeout"), input.timeoutMs);
    timer.unref?.();
    this.held.set(requestId, { botId: input.botId, threadId: input.threadId, tool: input.tool, settle, timer });
    input.signal?.addEventListener("abort", () => this.settle(requestId, "withdrawn"), { once: true });
    return { requestId, answer };
  }

  private settle(requestId: string, answer: OutboundAnswer): void {
    const entry = this.held.get(requestId);
    if (!entry || entry.answered) return;
    entry.answered = answer;
    clearTimeout(entry.timer);
    entry.settle(answer);
  }

  resolve(input: { threadId: string; requestId: string; behavior: "allow" | "deny" | "answer" }): OutboundResolution {
    const entry = this.held.get(input.requestId);
    if (!entry || entry.threadId !== input.threadId) return { claimed: false };
    if (entry.answered) return { claimed: true, state: "already_settled", behavior: entry.answered };
    const answer: OutboundAnswer = input.behavior === "allow" ? "allow" : "deny";
    this.settle(input.requestId, answer);
    return { claimed: true, state: answer === "allow" ? "allowed" : "denied" };
  }

  pending(threadId: string): string[] {
    return [...this.held.entries()]
      .filter(([, entry]) => entry.threadId === threadId && !entry.answered)
      .map(([requestId]) => requestId);
  }

  forget(requestId: string): void {
    const entry = this.held.get(requestId);
    if (entry) clearTimeout(entry.timer);
    this.held.delete(requestId);
  }
}

/** One app action on a card, with the files of this computer it will upload (server/connector-files.ts). `shown` stands in
 * for its arguments where they alone don't say what goes out (server/draft-on-card.ts). `service`: a send through a
 * service the person added (server/host/service-sends-host.ts), which the connected apps' rules by name don't describe.
 * `deletes`: that service would delete something rather than send it. `contact`: a change to how someone on a deal is reached, by the heading it has on the card (server/deals/contact-change.ts). */
export type CardCall = ConnectorCall & { files?: ReadonlyArray<{ name: string; path: string; bytes: number }>; shown?: string; service?: true; deletes?: true; contact?: string };

/** Composio answers this call with a link to a file that opens for anyone. */
export const fetchesFileLink = (call: Pick<CardCall, "slug" | "service">): boolean => !call.service && returnsFileLink(call.slug);

function fileSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The message text a whole batch may show, shared by its calls, and the least one of them gets. */
const BATCH_TEXT_MAX = 40_000;
const BATCH_TEXT_MIN = 1_000;

/** What the card shows of each app action: the files it uploads in full, then who it goes to and what it says
 * (server/call-fields.ts). The files come first so no argument can push one out of sight. */
export function outboundCard(outboundCalls: CardCall[]): { app: string | null; calls: { app: string | null; label: string }[]; summary: string } {
  const calls = outboundCalls.map((call) => {
    const { app, label } = call.contact ? { app: null, label: call.contact } : describeTool(call.slug);
    return { app, label };
  });
  const textMax = Math.min(TEXT_SHOWN_MAX, Math.max(BATCH_TEXT_MIN, Math.floor(BATCH_TEXT_MAX / Math.max(1, outboundCalls.length))));
  const summary = outboundCalls.map((call, index) => {
    const described = calls[index];
    const place = outboundCalls.length > 1 ? `${index + 1}. ` : "";
    // A connected account's own id says nothing to a person; the name they gave it does. One line, whatever the call put in
    // it: it stands above who the message goes to, so a line break there could pass for another recipient.
    const account = call.account && !call.account.startsWith("ca_") ? `\n${callFields({ account: call.account.replace(/\s+/g, " ") })}` : "";
    const files = call.files?.length ? `\nUploads ${call.files.map((file) => `${file.name} (${file.path}, ${fileSize(file.bytes)})`).join("; ")}` : "";
    const link = fetchesFileLink(call) ? "\nGives the bot a link to the file that opens for anyone who has the link" : "";
    // Code is shown whole (the hold refuses a run longer than it shows): the person approves it by reading it.
    const shown = call.shown ?? callFields(call.arguments, call.code ? { textMax: CODE_SHOWN_MAX, code: true } : { textMax });
    return `${place}${described.app ? `${described.app} · ` : ""}${described.label}${account}${files}${link}${shown ? `\n${shown}` : ""}`;
  }).join("\n\n");
  return { app: calls[0]?.app ?? null, calls, summary };
}
