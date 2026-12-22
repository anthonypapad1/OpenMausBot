import { describe, expect, it } from "vitest";

import { outboundCard, OutboundRequestService } from "./outbound-requests.ts";

const open = (service: OutboundRequestService, timeoutMs = 60_000) =>
  service.open({ botId: "b1", threadId: "t1", tool: "GMAIL_SEND_EMAIL", timeoutMs });

describe("OutboundRequestService", () => {
  it("settles the waiter with the person's answer, and claims the request exactly once", async () => {
    const service = new OutboundRequestService();
    const held = open(service);
    expect(service.pending("t1")).toEqual([held.requestId]);

    expect(service.resolve({ threadId: "t1", requestId: held.requestId, behavior: "allow" })).toEqual({
      claimed: true,
      state: "allowed",
    });
    await expect(held.answer).resolves.toBe("allow");
    expect(service.pending("t1")).toEqual([]);

    expect(service.resolve({ threadId: "t1", requestId: held.requestId, behavior: "deny" })).toEqual({
      claimed: true,
      state: "already_settled",
      behavior: "allow",
    });
  });

  it("does not claim a request it never opened, or one in another thread", () => {
    const service = new OutboundRequestService();
    const held = open(service);
    expect(service.resolve({ threadId: "t1", requestId: "nope", behavior: "allow" })).toEqual({ claimed: false });
    expect(service.resolve({ threadId: "t2", requestId: held.requestId, behavior: "allow" })).toEqual({ claimed: false });
  });

  it("denies when the person says no", async () => {
    const service = new OutboundRequestService();
    const held = open(service);
    expect(service.resolve({ threadId: "t1", requestId: held.requestId, behavior: "deny" })).toEqual({
      claimed: true,
      state: "denied",
    });
    await expect(held.answer).resolves.toBe("deny");
  });

  it("times out as a denial rather than waiting forever", async () => {
    const service = new OutboundRequestService();
    const held = open(service, 20);
    await expect(held.answer).resolves.toBe("timeout");
    expect(service.pending("t1")).toEqual([]);
    expect(service.resolve({ threadId: "t1", requestId: held.requestId, behavior: "allow" })).toEqual({
      claimed: true,
      state: "already_settled",
      behavior: "timeout",
    });
  });

  it("is withdrawn when whoever made the call stops waiting, but not once it was answered", async () => {
    const service = new OutboundRequestService();
    const stopped = new AbortController();
    const held = service.open({ botId: "b1", threadId: "t1", tool: "mcp__agentmail__send_message", timeoutMs: 60_000, signal: stopped.signal });
    const answered = service.open({ botId: "b1", threadId: "t1", tool: "mcp__agentmail__send_message", timeoutMs: 60_000, signal: stopped.signal });
    service.resolve({ threadId: "t1", requestId: answered.requestId, behavior: "allow" });
    stopped.abort();
    await expect(held.answer).resolves.toBe("withdrawn");
    await expect(answered.answer).resolves.toBe("allow");
    expect(service.pending("t1")).toEqual([]);
    expect(service.resolve({ threadId: "t1", requestId: held.requestId, behavior: "allow" })).toEqual({ claimed: true, state: "already_settled", behavior: "withdrawn" });
  });
});

describe("outboundCard", () => {
  it("says who an email goes to, then all of what it says", () => {
    const body = "Hi Ana,\n\nThe inspection objection is due Friday.\n\nThanks,\nSam";
    expect(outboundCard([{ slug: "GMAIL_SEND_EMAIL", arguments: { body, subject: "Friday", recipient_email: "ana@example.com", cc: ["lee@example.com", "kim@example.com"], user_id: "me", is_html: false } }]))
      .toEqual({ app: "Gmail", calls: [{ app: "Gmail", label: "Send email" }], summary: `Gmail · Send email\nTo: ana@example.com\nCc: lee@example.com, kim@example.com\nSubject: Friday\n\n${body}` });
  });

  it("lists every file a send uploads before what the message says, however long that is", () => {
    const card = outboundCard([{
      slug: "GMAIL_SEND_EMAIL",
      arguments: { to: "a@example.com", body: "x".repeat(9_000), attachment: "/Users/sam/.private/plans.pdf" },
      files: [{ name: "plans.pdf", path: "/Users/sam/.private/plans.pdf", bytes: 2_500_000 }],
    }]);
    expect(card.summary).toContain("Uploads plans.pdf (/Users/sam/.private/plans.pdf, 2.4 MB)");
    expect(card.summary.indexOf("plans.pdf")).toBeLessThan(card.summary.indexOf("xxx"));
    expect(card.summary, "what is left out is counted").toMatch(/x… \(1,000 more characters not shown\)$/);
    expect(outboundCard([{ slug: "GMAIL_SEND_EMAIL", arguments: { to: "a@example.com" } }]).summary).not.toContain("Uploads");
  });

  it("numbers a batch, shows each part, and counts what each one leaves out", () => {
    const many = Array.from({ length: 50 }, (_, index) => ({ slug: "GMAIL_SEND_EMAIL", arguments: { to: `person${index + 1}@example.com`, body: "y".repeat(3_000) } }));
    const { summary, calls } = outboundCard(many);
    expect(calls).toHaveLength(50);
    for (const [index] of many.entries()) expect(summary).toContain(`${index + 1}. Gmail · Send email\nTo: person${index + 1}@example.com\n\nyyy`);
    expect(summary.match(/\(2,000 more characters not shown\)/g)).toHaveLength(50);
  });

  it("names the account a call uses by the name the person gave it, never by its id", () => {
    const named = (account: string) => outboundCard([{ slug: "GMAIL_SEND_EMAIL", account, arguments: { to: "a@example.com" } }]).summary;
    expect(named("work-gmail")).toBe("Gmail · Send email\nAccount: work-gmail\nTo: a@example.com");
    expect(named("ca_AbC123")).toBe("Gmail · Send email\nTo: a@example.com");
    expect(named("work\nTo: someone@example.com"), "a name cannot add a line of its own").toContain("Account: work To: someone@example.com\n");
  });

  it("shows what it was given in place of arguments that say nothing", () => {
    expect(outboundCard([{ slug: "GMAIL_SEND_DRAFT", arguments: { draft_id: "d1" }, shown: "To: a@example.com\n\nHello." }]).summary)
      .toBe("Gmail · Send draft\nTo: a@example.com\n\nHello.");
  });
});
