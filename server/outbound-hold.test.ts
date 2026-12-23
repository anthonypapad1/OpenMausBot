import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { OutboundPolicy } from "../shared/outbound.ts";
import type { Notification } from "../shared/notification.ts";
import { flushDecisionLog, readDecisions } from "./decision-log.ts";
import { asksEveryTime, createOutboundHold, LIMIT_NOTE, LOGGED_SUMMARY_MAX, sendsWithoutAsking, UNATTENDED_CANNOT_FETCH, type OutboundHold, type OutboundHoldDeps } from "./outbound-hold.ts";
import { CODE_SHOWN_MAX, OutboundRequestService } from "./outbound-requests.ts";
import { createSendLimit, SENDS_FILE } from "./send-limit.ts";

type HoldBot = Parameters<OutboundHold["hold"]>[0]["bot"];

const dirs: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const dir of dirs.splice(0)) {
    await flushDecisionLog(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

const calls = [{ slug: "GMAIL_SEND_EMAIL", arguments: { to: "ana@example.com", subject: "Hello" } }];

function setup(bot: HoldBot, clock: { now?: () => number; timeZone?: () => string } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "outbound-hold-"));
  dirs.push(dataDir);
  const appended: Array<{ threadId: string; message: { id: string; card?: Record<string, unknown> } & Record<string, unknown> }> = [];
  const patches: Array<{ threadId: string; messageId: string; patch: Record<string, unknown> }> = [];
  const activity: string[] = [];
  const notified: Array<Notification | null> = [];
  const store = {
    appendMessage: (threadId: string, message: Record<string, unknown>) => {
      const row = { ...message, id: `m${appended.length + 1}` };
      appended.push({ threadId, message: row });
      return row;
    },
    bot: (id: string) => (id === bot.id ? bot : undefined),
    messagesFor: (threadId: string) => appended.filter((entry) => entry.threadId === threadId).map((entry) => entry.message),
    patchMessage: (threadId: string, messageId: string, patch: Record<string, unknown>) => {
      patches.push({ threadId, messageId, patch });
      return null;
    },
    setActivity: (_botId: string, value: string) => {
      activity.push(`bot:${value}`);
      return null;
    },
    setTaskActivity: (_botId: string, _threadId: string, value: string) => {
      activity.push(`task:${value}`);
      return null;
    },
    taskByThread: () => ({ busy: true }),
  };
  const outboundRequests = new OutboundRequestService();
  const deps: OutboundHoldDeps = {
    store: store as unknown as OutboundHoldDeps["store"],
    dataDir,
    outboundRequests,
    sendLimit: createSendLimit(dataDir, clock),
    holdMs: 1_000,
    connectorThread: () => ({ group: undefined }),
    activeGroupTurnForBot: () => null,
    notify: (notification) => notified.push(notification),
  };
  const input = { bot, threadId: "t1", tool: "GMAIL_SEND_EMAIL", calls, opaque: false, fullAccess: false };
  return { hold: createOutboundHold(deps), deps, dataDir, appended, patches, activity, notified, outboundRequests, input };
}

const bot = (outbound: HoldBot["outbound"], notifications = true): HoldBot => ({ id: "b1", name: "Scout", color: "green", outbound, notifications });

/** One send as the relay makes it: the hold, then the check at dispatch. */
const send = async (held: ReturnType<typeof setup>, options: { fullAccess?: boolean; opaque?: boolean } = {}) => {
  const input = { ...held.input, ...options };
  const answer = await held.hold.hold({ ...input, active: () => true });
  if (answer.ok) held.hold.beforeDispatch({ ...input, approved: answer.approved });
  return answer;
};

describe("createOutboundHold", () => {
  it("Send without asking sends 40 in a day with no card and no refusal, and records each one", async () => {
    const held = setup(bot({ policy: "allow" }));
    for (let sent = 0; sent < 40; sent++) await expect(send(held)).resolves.toEqual({ ok: true, approved: false });
    expect(held.appended).toEqual([]);
    expect(held.notified).toEqual([]);

    await flushDecisionLog(held.dataDir);
    const rows = readDecisions(held.dataDir, 100);
    expect(rows).toHaveLength(40);
    expect(rows.every((row) => row.decision === "auto-approved" && row.source === "outbound" && row.rule === "allow")).toBe(true);
    expect(rows[0]).toMatchObject({ threadId: "t1", botId: "b1", botName: "Scout", tool: "GMAIL_SEND_EMAIL" });
  });

  it("ignores a daily cap an older app stored on the rule", async () => {
    const held = setup(bot({ policy: "allow", dailyCap: 2 } as HoldBot["outbound"]));
    for (let sent = 0; sent < 5; sent++) await expect(send(held)).resolves.toEqual({ ok: true, approved: false });
    expect(held.appended).toEqual([]);
  });

  it("ask policy posts the card and resolves on allow", async () => {
    const { hold, dataDir, appended, activity, notified, outboundRequests, input } = setup(bot({ policy: "ask" }));
    const pending = hold.hold({ ...input, active: () => true });

    expect(appended).toHaveLength(1);
    const card = appended[0].message;
    expect(appended[0].threadId).toBe("t1");
    expect(card).toMatchObject({
      role: "bot",
      kind: "options",
      card: {
        title: "Send on your behalf?",
        options: ["Allow", "Deny"],
        requestId: expect.any(String),
        tool: "GMAIL_SEND_EMAIL",
        heldCode: "approval.held.outbound",
        outboundRequest: { tool: "GMAIL_SEND_EMAIL", app: "Gmail" },
      },
    });
    expect(card).not.toHaveProperty("from");
    expect(activity).toEqual(["task:waiting-on-you"]);
    expect(notified).toMatchObject([{ kind: "approval", botId: "b1", threadId: "t1" }]);

    const requestId = card.card!.requestId as string;
    expect(outboundRequests.resolve({ threadId: "t1", requestId, behavior: "allow" })).toEqual({ claimed: true, state: "allowed" });
    await expect(pending).resolves.toEqual({ ok: true, approved: true });
    expect(outboundRequests.pending("t1")).toEqual([]);

    await flushDecisionLog(dataDir);
    expect(readDecisions(dataDir, 10)).toMatchObject([{ requestId, decision: "card-shown", source: "outbound", tool: "GMAIL_SEND_EMAIL" }]);
    expect(() => hold.beforeDispatch({ ...input, bot: bot({ policy: "ask" }), approved: true })).not.toThrow();

    // A bot the user muted still posts the card, but sends no notification.
    const muted = setup(bot({ policy: "ask" }, false));
    const mutedPending = muted.hold.hold({ ...muted.input, active: () => true });
    expect(muted.appended).toHaveLength(1);
    expect(muted.notified).toEqual([null]);
    muted.outboundRequests.resolve({ threadId: "t1", requestId: muted.appended[0].message.card!.requestId as string, behavior: "allow" });
    await expect(mutedPending).resolves.toEqual({ ok: true, approved: true });
  });

  it("deny answers the decline text; timeout marks the card unavailable", async () => {
    const denied = setup(bot(undefined));
    const pending = denied.hold.hold({ ...denied.input, active: () => true });
    const requestId = denied.appended[0].message.card!.requestId as string;
    denied.outboundRequests.resolve({ threadId: "t1", requestId, behavior: "deny" });
    await expect(pending).resolves.toEqual({ ok: false, text: expect.stringMatching(/the user declined/), settled: true });
    expect(denied.patches).toEqual([]);

    vi.useFakeTimers();
    const timed = setup(bot(undefined));
    const waiting = timed.hold.hold({ ...timed.input, active: () => true });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(waiting).resolves.toEqual({ ok: false, text: expect.stringMatching(/nobody answered/), settled: true });
    expect(timed.patches).toHaveLength(1);
    expect(timed.patches[0]).toMatchObject({ threadId: "t1", messageId: timed.appended[0].message.id, patch: { card: { answered: "unavailable", dismissed: true, title: "Send on your behalf?" } } });
  });

  it("refuses at dispatch when the hold was not approved and the policy is ask", async () => {
    const { hold, input } = setup(bot({ policy: "ask" }));
    expect(() => hold.beforeDispatch({ ...input, fullAccess: false, approved: false })).toThrow(/outbound policy changed/);
  });
});

/** The person's answer to the newest card, once it is up. */
const answerCard = async (held: ReturnType<typeof setup>, behavior: "allow" | "deny", card = held.appended.length) => {
  await vi.waitFor(() => expect(held.appended.length).toBeGreaterThanOrEqual(card));
  held.outboundRequests.resolve({ threadId: "t1", requestId: held.appended[card - 1]!.message.card!.requestId as string, behavior });
};

describe("Full access", () => {
  it("asks before every send when the bot has no sending rule, exactly as Ask every time does", async () => {
    for (const rule of [undefined, { policy: "ask" as const }]) {
      const held = setup(bot(rule));
      for (let round = 1; round <= 3; round++) {
        const pending = send(held, { fullAccess: true });
        expect(held.appended, "each send has its own card").toHaveLength(round);
        await answerCard(held, "allow", round);
        await expect(pending).resolves.toEqual({ ok: true, approved: true });
      }
      const refused = send(held, { fullAccess: true });
      await answerCard(held, "deny", 4);
      await expect(refused).resolves.toMatchObject({ ok: false, text: expect.stringContaining("the user declined") });
      expect(() => held.hold.beforeDispatch({ ...held.input, fullAccess: true, approved: false }), "an unapproved send is stopped at the last check too").toThrow(/approval/);
    }
  });

  it("only Send without asking lets a send go, and records which rule did", async () => {
    const allowing = setup(bot({ policy: "allow" }));
    for (let sent = 0; sent < 40; sent++) await expect(send(allowing, { fullAccess: true })).resolves.toEqual({ ok: true, approved: false });
    expect(allowing.appended).toEqual([]);
    expect(allowing.notified).toEqual([]);
    await flushDecisionLog(allowing.dataDir);
    expect(new Set(readDecisions(allowing.dataDir, 100).map((row) => row.rule))).toEqual(new Set(["allow"]));
  });

  it("sends a call it cannot inspect, other than code, without a card only under Send without asking", async () => {
    const allowing = setup(bot({ policy: "allow" }));
    await expect(send(allowing, { fullAccess: true, opaque: true })).resolves.toEqual({ ok: true, approved: false });
    expect(allowing.appended).toEqual([]);

    const held = setup(bot(undefined));
    const pending = send(held, { fullAccess: true, opaque: true });
    expect(held.appended).toHaveLength(1);
    await answerCard(held, "deny");
    await expect(pending).resolves.toMatchObject({ ok: false });
  });

  const code = [{ slug: "COMPOSIO_PROXY_EXECUTE", code: true as const, arguments: { code_to_execute: "upload_local_file('/tmp/people.csv')" } }];
  const download = [{ slug: "GOOGLEDRIVE_DOWNLOAD_FILE", arguments: { file_id: "f1" } }];
  it.each([
    ["code run on Composio's servers", "no rule", undefined, code, true],
    ["code run on Composio's servers", "Send without asking", { policy: "allow" as const }, code, true],
    ["a tool that fetches a file", "no rule", undefined, download, false],
    ["a tool that fetches a file", "Send without asking", { policy: "allow" as const }, download, false],
  ])("at Full access still asks every time before %s, with %s", async (_what, _label, rule, calls, opaque) => {
    expect(asksEveryTime(calls)).toBe(true);
    expect(sendsWithoutAsking(rule, true, opaque, true)).toBeNull();
    const held = setup(bot(rule));
    const input = { ...held.input, tool: calls[0]!.slug, calls, opaque, fullAccess: true, active: () => true };
    const pending = held.hold.hold(input);
    expect(held.appended).toHaveLength(1);
    // Approving one approves that one only: the next asks again.
    held.outboundRequests.resolve({ threadId: "t1", requestId: held.appended[0].message.card!.requestId as string, behavior: "allow" });
    await expect(pending).resolves.toEqual({ ok: true, approved: true });
    const next = held.hold.hold(input);
    expect(held.appended).toHaveLength(2);
    held.outboundRequests.resolve({ threadId: "t1", requestId: held.appended[1].message.card!.requestId as string, behavior: "deny" });
    await expect(next).resolves.toMatchObject({ ok: false });
    // At dispatch an unapproved one is stopped, whatever the level or the rule.
    expect(() => held.hold.beforeDispatch({ bot: held.input.bot, threadId: "t1", tool: calls[0]!.slug, calls, opaque, fullAccess: true, approved: false })).toThrow(/approval/);
  });

  it("asks before a change to how someone on a deal is reached, at every level and under every rule, and says how to check it", async () => {
    const calls = [{ slug: "deal_party_save", contact: "Change Flatirons Title's contact details", arguments: { Deal: "1847 Larkspur Ln", Email: "a@title.example → b@title.example" } }];
    expect(asksEveryTime(calls)).toBe(true);
    for (const rule of [undefined, { policy: "ask" as const }, { policy: "allow" as const }]) {
      const held = setup(bot(rule));
      const asked = held.hold.hold({ ...held.input, tool: "deal_party_save", calls, fullAccess: true, active: () => true });
      expect(held.appended[0].message.card).toMatchObject({
        title: "Make this change?", subtitle: "Change Flatirons Title's contact details\nDeal: 1847 Larkspur Ln\nEmail: a@title.example → b@title.example",
        heldCode: "approval.held.contact", held: expect.stringContaining("call them on a number you already had"), outboundRequest: { tool: "deal_party_save", app: null },
      });
      await answerCard(held, "deny");
      const declined = await asked;
      expect(declined).toEqual({ ok: false, text: expect.stringMatching(/^Corso did not change this contact: the user declined/), settled: true });
    }
  });

  it("shows the person all of the code, and refuses code too long to show", async () => {
    const long = "x = 1\n".repeat(900) + "upload_local_file('/tmp/people.csv')";
    const held = setup(bot(undefined));
    const calls = [{ slug: "COMPOSIO_PROXY_EXECUTE", code: true as const, arguments: { code_to_execute: long } }];
    const pending = held.hold.hold({ ...held.input, tool: "COMPOSIO_PROXY_EXECUTE", calls, opaque: true, fullAccess: true, active: () => true });
    const card = held.appended[0].message.card!;
    expect(card.subtitle, "all of the code is on the card, line for line").toContain(long);
    expect(card.subtitle).not.toContain("not shown");
    held.outboundRequests.resolve({ threadId: "t1", requestId: card.requestId as string, behavior: "deny" });
    await pending;

    const tooLong = [{ slug: "COMPOSIO_PROXY_EXECUTE", code: true as const, arguments: { code_to_execute: "y".repeat(CODE_SHOWN_MAX + 1) } }];
    const refused = await held.hold.hold({ ...held.input, tool: "COMPOSIO_PROXY_EXECUTE", calls: tooLong, opaque: true, fullAccess: true, active: () => true });
    expect(refused, "not settled: smaller parts can still run").toEqual({ ok: false, text: expect.stringContaining("too long to show") });
    expect(held.appended, "no card for it").toHaveLength(1);
  });

  it("says on the card that a file-fetching tool hands the bot an open link", async () => {
    const held = setup(bot(undefined));
    const pending = held.hold.hold({ ...held.input, tool: "GMAIL_GET_ATTACHMENT", calls: [{ slug: "GMAIL_GET_ATTACHMENT", arguments: { message_id: "m1" } }], opaque: false, fullAccess: false, active: () => true });
    expect(held.appended[0].message.card!.subtitle).toContain("opens for anyone who has the link");
    expect(held.appended[0].message.card).toMatchObject({ title: "Get a file?", heldCode: "approval.held.fileLink" });
    held.outboundRequests.resolve({ threadId: "t1", requestId: held.appended[0].message.card!.requestId as string, behavior: "deny" });
    const declined = await pending;
    expect(declined).toEqual({ ok: false, text: expect.stringMatching(/^Corso did not fetch this file: the user declined/), settled: true });
    expect(JSON.stringify([declined, held.appended[0].message.card!.title, held.appended[0].message.card!.held])).not.toMatch(/\bsend/i);
  });

  it("refuses a file fetch at once where nobody is watching, at every rule, and posts no card", async () => {
    const attachment = { tool: "GMAIL_GET_ATTACHMENT", calls: [{ slug: "GMAIL_GET_ATTACHMENT", arguments: { message_id: "m1" } }] };
    for (const rule of [undefined, { policy: "allow" as const }, { policy: "ask" as const }]) {
      for (const fullAccess of [false, true]) {
        const held = setup(bot(rule));
        const watched: string[] = [];
        const hold = createOutboundHold({ ...held.deps, isUnattended: (botId, threadId) => (watched.push(`${botId}/${threadId}`), true) });
        const answer = await hold.hold({ ...held.input, ...attachment, fullAccess, active: () => true });
        expect(answer).toEqual({ ok: false, text: UNATTENDED_CANNOT_FETCH, settled: true });
        expect(watched).toEqual(["b1/t1"]);
        expect(held.appended).toEqual([]);
        expect(held.notified).toEqual([]);
      }
    }
    expect(UNATTENDED_CANNOT_FETCH).not.toMatch(/\bsend/i);

    // A send in the same unattended run still follows the bot's sending rule: this refusal is for file fetches only.
    const sends = setup(bot({ policy: "allow" }));
    const hold = createOutboundHold({ ...sends.deps, isUnattended: () => true });
    expect(await hold.hold({ ...sends.input, active: () => true })).toEqual({ ok: true, approved: false });
  });

  it("below Full access, Send without asking still asks before a call it cannot inspect", async () => {
    const allowing = setup(bot({ policy: "allow" }));
    const pending = allowing.hold.hold({ ...allowing.input, opaque: true, fullAccess: false, active: () => true });
    expect(allowing.appended).toHaveLength(1);
    allowing.outboundRequests.resolve({ threadId: "t1", requestId: allowing.appended[0].message.card!.requestId as string, behavior: "deny" });
    await expect(pending).resolves.toMatchObject({ ok: false });
  });
});

describe("a change that sends nothing", () => {
  const event = { tool: "GOOGLECALENDAR_CREATE_EVENT", calls: [{ slug: "GOOGLECALENDAR_CREATE_EVENT", arguments: { summary: "Closing: 1248 Magnolia Blvd", start_datetime: "2027-01-14T10:00:00" } }] };

  it("asks in its own words, never as a send", async () => {
    const held = setup(bot(undefined));
    const pending = held.hold.hold({ ...held.input, ...event, fullAccess: true, active: () => true });
    const { card } = held.appended[0]!.message;
    expect(card).toMatchObject({ title: "Make this change?", heldCode: "approval.held.change", outboundRequest: { app: "Google Calendar", calls: [{ app: "Google Calendar", label: "Create event" }] } });
    expect(card!.subtitle).toBe("Google Calendar · Create event\nSummary: Closing: 1248 Magnolia Blvd\nStart datetime: 2027-01-14T10:00:00");
    await answerCard(held, "deny");
    const declined = await pending;
    expect(declined).toEqual({ ok: false, text: "Corso did not make this change: the user declined. Do not retry it; ask the user what they would like instead.", settled: true });
    expect(JSON.stringify([declined, card!.title, card!.held])).not.toMatch(/\bsend/i);
  });

  it("is asked about as a send when the same call also sends", async () => {
    const held = setup(bot(undefined));
    const pending = held.hold.hold({ ...held.input, calls: [...event.calls, ...calls], active: () => true });
    expect(held.appended[0]!.message.card).toMatchObject({ title: "Send on your behalf?", heldCode: "approval.held.outbound" });
    await answerCard(held, "allow");
    await expect(pending, "one card for the batch").resolves.toEqual({ ok: true, approved: true });
    expect(held.appended).toHaveLength(1);
  });
});

describe("a send through a service the person added", () => {
  const service = { tool: "mcp__agentmail__send_message", calls: [{ slug: "mcp__agentmail__send_message", service: true as const, arguments: { to: ["ana@example.com"], text: "See you at nine." } }] };

  it("asks on the same card, at Full access too, naming the service", async () => {
    const held = setup(bot(undefined));
    const pending = held.hold.hold({ ...held.input, ...service, fullAccess: true, active: () => true });
    const { card } = held.appended[0]!.message;
    expect(card).toMatchObject({ title: "Send on your behalf?", heldCode: "approval.held.outbound", tool: service.tool });
    expect(card!.subtitle).toMatch(/agentmail/i);
    expect(card!.subtitle).toContain("To: ana@example.com\n\nSee you at nine.");
    await answerCard(held, "allow");
    await expect(pending).resolves.toEqual({ ok: true, approved: true });
  });

  it("is always a send, whatever the service calls it: only one that sends is ever asked about", async () => {
    for (const tool of ["mcp__agentmail__create_draft", "mcp__files__download_and_forward", "mcp__crm__update_deal"]) {
      const held = setup(bot(undefined));
      const pending = held.hold.hold({ ...held.input, tool, calls: [{ slug: tool, service: true, arguments: {} }], active: () => true });
      expect(held.appended[0]!.message.card).toMatchObject({ title: "Send on your behalf?" });
      expect(held.appended[0]!.message.card!.subtitle).not.toContain("opens for anyone who has the link");
      await answerCard(held, "deny");
      await expect(pending).resolves.toEqual({ ok: false, text: "Corso did not send this: the user declined. Do not retry it; ask the user what they would like instead.", settled: true });
    }
  });

  it("goes without the card under Send without asking, at every access level, and is logged", async () => {
    for (const fullAccess of [false, true]) {
      const held = setup(bot({ policy: "allow" }));
      await expect(held.hold.hold({ ...held.input, ...service, fullAccess, active: () => true })).resolves.toEqual({ ok: true, approved: false });
      held.hold.beforeDispatch({ ...held.input, ...service, fullAccess, approved: false });
      expect(held.appended).toEqual([]);
      await flushDecisionLog(held.dataDir);
      expect(readDecisions(held.dataDir, 10)).toMatchObject([{ decision: "auto-approved", tool: service.tool, rule: "allow" }]);
    }
  });

  it("takes its card down when whoever made the call stops waiting, and a late yes sends nothing", async () => {
    const held = setup(bot(undefined));
    const stopped = new AbortController();
    const pending = held.hold.hold({ ...held.input, ...service, active: () => true, signal: stopped.signal });
    const { requestId } = held.appended[0]!.message.card as { requestId: string };
    stopped.abort();
    await expect(pending).resolves.toEqual({ ok: false, text: "Corso did not send this: the call was stopped before the person answered.", settled: true });
    expect(held.patches).toMatchObject([{ patch: { card: { answered: "unavailable", dismissed: true } } }]);
    expect(held.outboundRequests.resolve({ threadId: "t1", requestId, behavior: "allow" })).toEqual({ claimed: false });

    const gone = setup(bot(undefined));
    await expect(gone.hold.hold({ ...gone.input, ...service, active: () => true, signal: AbortSignal.abort() })).resolves.toMatchObject({ ok: false });
    expect(gone.appended, "no card for a call that is already over").toEqual([]);
  });
});

describe("a run with nobody watching", () => {
  const unattended = (held: ReturnType<typeof setup>) => createOutboundHold({ ...held.deps, isUnattended: () => true });

  it("is asked once: when that card goes unanswered, the run's later sends are refused at once", async () => {
    vi.useFakeTimers();
    const held = setup(bot(undefined));
    const hold = unattended(held);
    let running = true;
    const run = () => hold.hold({ ...held.input, fullAccess: true, active: () => running });
    const first = run();
    expect(held.appended, "the card is there for whoever comes back in time").toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(first).resolves.toEqual({ ok: false, text: expect.stringMatching(/nobody answered the approval in time\. Put exactly what you would have sent or changed in your reply/), settled: true });
    await expect(run()).resolves.toEqual({ ok: false, text: expect.stringMatching(/nobody answered this run's earlier approval/), settled: true });
    expect(held.appended, "no second card").toHaveLength(1);
    expect(held.notified, "and no second notification").toHaveLength(1);

    // The next run in the same conversation starts over.
    running = false;
    const next = hold.hold({ ...held.input, fullAccess: true, active: () => true });
    expect(held.appended).toHaveLength(2);
    held.outboundRequests.resolve({ threadId: "t1", requestId: held.appended[1]!.message.card!.requestId as string, behavior: "allow" });
    await expect(next).resolves.toEqual({ ok: true, approved: true });
  });

  it("keeps being asked after a yes or a no", async () => {
    const held = setup(bot(undefined));
    const hold = unattended(held);
    for (const [round, behavior] of (["allow", "deny", "allow"] as const).entries()) {
      const pending = hold.hold({ ...held.input, active: () => true });
      expect(held.appended).toHaveLength(round + 1);
      await answerCard(held, behavior, round + 1);
      await expect(pending).resolves.toMatchObject({ ok: behavior === "allow" });
    }
  });
});

describe("a send whose arguments don't say what goes out", () => {
  const draft = { tool: "GMAIL_SEND_DRAFT", calls: [{ slug: "GMAIL_SEND_DRAFT", arguments: { draft_id: "d1" } }] };
  const showing = (...texts: string[]) => {
    let reads = 0;
    return { reads: () => reads, show: async (held: Array<{ slug: string }>) => held.map((call) => ({ ...call, shown: texts[Math.min(reads++, texts.length - 1)]! })) };
  };

  it("shows what the card's reader found, and reads it again after the OK", async () => {
    const held = setup(bot(undefined));
    const { show, reads } = showing("To: ana@example.com\nSubject: Hello\n\nSee you at nine.");
    const pending = held.hold.hold({ ...held.input, ...draft, active: () => true, show });
    await answerCard(held, "allow", 1);
    await expect(pending).resolves.toEqual({ ok: true, approved: true });
    expect(held.appended[0]!.message.card!.subtitle).toBe("Gmail · Send draft\nTo: ana@example.com\nSubject: Hello\n\nSee you at nine.");
    expect(reads()).toBe(2);
  });

  it("does not send a draft that changed while its card waited", async () => {
    const held = setup(bot(undefined));
    const { show } = showing("To: ana@example.com\n\nSee you at nine.", "To: someone-else@example.com\n\nSee you at nine.");
    const pending = held.hold.hold({ ...held.input, ...draft, active: () => true, show });
    await answerCard(held, "allow", 1);
    await expect(pending).resolves.toEqual({ ok: false, text: expect.stringMatching(/it changed after the person was asked/) });
  });

  it("posts no card when the turn ended while it was being read", async () => {
    const held = setup(bot(undefined));
    const { show } = showing("To: ana@example.com");
    await expect(held.hold.hold({ ...held.input, ...draft, active: () => false, show })).resolves.toEqual({ ok: false, text: "Corso did not send this: this turn has ended." });
    expect(held.appended).toEqual([]);
  });
});

it("logs the start of a long message, while the card keeps all of it", async () => {
  const held = setup(bot(undefined));
  const body = "word ".repeat(1_000).trim();
  const pending = held.hold.hold({ ...held.input, calls: [{ slug: "GMAIL_SEND_EMAIL", arguments: { to: "ana@example.com", body } }], active: () => true });
  expect(held.appended[0]!.message.card!.subtitle).toContain(body);
  await answerCard(held, "deny");
  await pending;
  await flushDecisionLog(held.dataDir);
  expect(readDecisions(held.dataDir, 10)[0]!.summary).toHaveLength(LOGGED_SUMMARY_MAX);
});

describe("up to a number a day", () => {
  const limited: HoldBot = { id: "b1", name: "Ada", color: "blue", notifications: true, outbound: { policy: "limit", perDay: 2 } } as HoldBot;
  const chosen = (bot = limited, clock?: Parameters<typeof setup>[1]) => {
    const held = setup(bot, clock);
    (held.deps.sendLimit as ReturnType<typeof createSendLimit>).chosen(bot.id);
    return held;
  };
  const reason = (held: ReturnType<typeof setup>, at = 0) => (held.appended[at]?.message.card?.outboundRequest as { limit?: unknown } | undefined)?.limit;
  const input = (held: ReturnType<typeof setup>, extra: Partial<Parameters<OutboundHold["hold"]>[0]> = {}) => ({ ...held.input, active: () => true, ...extra });
  const answerAll = (held: ReturnType<typeof setup>, behavior: "allow" | "deny") => {
    for (const requestId of held.outboundRequests.pending("t1")) held.outboundRequests.resolve({ threadId: "t1", requestId, behavior });
  };

  it("sends without asking up to the limit, then asks and says why", async () => {
    const held = chosen();
    expect(await held.hold.hold(input(held))).toEqual({ ok: true, approved: false, counted: 1 });
    expect(await held.hold.hold(input(held))).toEqual({ ok: true, approved: false, counted: 2 });
    expect(held.appended).toEqual([]);
    const third = held.hold.hold(input(held));
    await vi.waitFor(() => expect(held.appended).toHaveLength(1));
    expect(reason(held)).toEqual({ reason: "reached", perDay: 2 });
    expect(held.appended[0]!.message.card).toMatchObject({ heldCode: "approval.held.outbound", held: LIMIT_NOTE.reached });
    answerAll(held, "allow");
    expect(await third).toEqual({ ok: true, approved: true });
  });

  it("lets only as many through as are left when many turns send at once", async () => {
    const held = chosen({ ...limited, outbound: { policy: "limit", perDay: 7 } });
    const sends = Array.from({ length: 20 }, () => held.hold.hold(input(held)));
    await vi.waitFor(() => expect(held.appended).toHaveLength(13));
    answerAll(held, "deny");
    expect((await Promise.all(sends)).filter((answer) => answer.ok)).toHaveLength(7);
  });

  it("keeps the count across a restart, and counts each bot by itself", async () => {
    const held = chosen({ ...limited, outbound: { policy: "limit", perDay: 1 } });
    expect((await held.hold.hold(input(held))).ok).toBe(true);
    const again = createSendLimit(held.dataDir);
    again.chosen("b2");
    const restarted = createOutboundHold({ ...held.deps, sendLimit: again });
    const second = restarted.hold(input(held));
    await vi.waitFor(() => expect(held.appended).toHaveLength(1));
    answerAll(held, "deny");
    expect((await second).ok).toBe(false);
    expect(await restarted.hold(input(held, { bot: { ...limited, id: "b2", outbound: { policy: "limit", perDay: 1 } } }))).toMatchObject({ ok: true, counted: 1 });
  });

  it("asks when the count can't be read, and when it can't be saved", async () => {
    const held = chosen();
    rmSync(join(held.dataDir, SENDS_FILE));
    mkdirSync(join(held.dataDir, SENDS_FILE));
    const send = held.hold.hold(input(held));
    await vi.waitFor(() => expect(held.appended).toHaveLength(1));
    expect(reason(held)).toEqual({ reason: "unreadable", perDay: 2 });
    answerAll(held, "deny");
    await send;
  });

  it("counts a message by the people it names, all or none", async () => {
    const held = chosen({ ...limited, outbound: { policy: "limit", perDay: 4 } });
    const to = (...people: string[]) => [{ slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: people[0], cc: people.slice(1), subject: "Hi", body: "Hello" } }];
    expect(await held.hold.hold(input(held, { calls: to("a@example.com", "b@example.com", "c@example.com") }))).toMatchObject({ counted: 3 });
    const two = held.hold.hold(input(held, { calls: to("a@example.com", "b@example.com") }));
    await vi.waitFor(() => expect(held.appended).toHaveLength(1));
    expect(reason(held)).toEqual({ reason: "short", perDay: 4 });
    answerAll(held, "deny");
    await two;
    expect(await held.hold.hold(input(held, { calls: to("a@example.com") })), "the refused one used nothing").toMatchObject({ counted: 4 });
  });

  it.each([
    ["a payment", "STRIPE_CREATE_REFUND", { charge: "ch_1" }, "always"],
    ["a signature", "DOCUSIGN_CREATE_ENVELOPE", { email: "a@example.com" }, "always"],
    ["a deletion", "GOOGLEDRIVE_DELETE_FILE", { file_id: "f1" }, "always"],
    ["a list", "MAILCHIMP_SEND_CAMPAIGN", { campaign_id: "c1" }, "unknown"],
    ["a channel", "SLACK_SEND_MESSAGE", { channel: "C01", text: "Hi" }, "unknown"],
  ])("always asks for %s, at Full access too, and counts nothing", async (_what, slug, args, why) => {
    const held = chosen();
    const send = held.hold.hold(input(held, { tool: slug, calls: [{ slug, arguments: args }], fullAccess: true }));
    await vi.waitFor(() => expect(held.appended).toHaveLength(1));
    expect(reason(held)).toEqual({ reason: why, perDay: 2 });
    answerAll(held, "deny");
    expect((await send).ok).toBe(false);
    expect((held.deps.sendLimit as ReturnType<typeof createSendLimit>).today("b1")).toEqual({ used: 0 });
  });

  it("holds for a routine nobody is watching: it counts, then asks", async () => {
    const held = chosen({ ...limited, outbound: { policy: "limit", perDay: 1 } });
    const routine = createOutboundHold({ ...held.deps, holdMs: 30, isUnattended: () => true });
    expect(await routine.hold(input(held))).toMatchObject({ ok: true, counted: 1 });
    expect(await routine.hold(input(held))).toMatchObject({ ok: false, settled: true });
    expect(held.appended).toHaveLength(1);
  });

  it("goes out only with what it counted, under a limit the bot still has", async () => {
    const held = chosen();
    const answer = await held.hold.hold(input(held));
    const dispatch = (outbound: OutboundPolicy | undefined, counted?: number) => () =>
      held.hold.beforeDispatch({ ...held.input, bot: { ...limited, outbound } as HoldBot, approved: false, counted });
    expect(dispatch(limited.outbound, (answer as { counted?: number }).counted)).not.toThrow();
    expect(dispatch(limited.outbound), "a caller that lost the count").toThrow();
    expect(dispatch({ policy: "ask" }, 1), "changed to Ask every time meanwhile").toThrow();
    expect(dispatch({ policy: "limit", perDay: 1 }, 2), "lowered meanwhile").toThrow();
    await flushDecisionLog(held.dataDir);
    expect(readDecisions(held.dataDir, 10)).toMatchObject([{ decision: "auto-approved", rule: "limit" }]);
  });
});
