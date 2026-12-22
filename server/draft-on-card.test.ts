import { afterEach, describe, expect, it, vi } from "vitest";

import { sendsDraft, withDraftsShown, type DraftRelay } from "./draft-on-card.ts";

afterEach(() => vi.restoreAllMocks());

/** The relay as Composio answers it: one multi-execute result, as an MCP event stream. */
const relayed = (data: unknown, seen: unknown[] = []): DraftRelay => async (frame) => {
  seen.push(frame);
  const { tool_slug } = (frame as { params: { arguments: { tools: Array<{ tool_slug: string }> } } }).params.arguments.tools[0]!;
  const result = { content: [{ type: "text", text: JSON.stringify({ successful: true, data: { results: [{ tool_slug, response: { successful: true, data } }] } }) }] };
  return { status: 200, bytes: new TextEncoder().encode(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: "corso-draft-read", result })}\n\n`) };
};
const base64 = (text: string) => Buffer.from(text).toString("base64url");
const gmail = (over: Record<string, unknown> = {}) => ({
  id: "d1",
  message: {
    id: "m1",
    payload: {
      mimeType: "multipart/alternative",
      headers: [{ name: "To", value: "Ana <ana@example.com>" }, { name: "Subject", value: "Friday" }, { name: "X-Other", value: "no" }],
      parts: [{ mimeType: "text/plain", body: { data: base64("See you Friday.\n\nSam") } }, { mimeType: "text/html", body: { data: base64("<p>See you Friday.</p>") } }],
    },
    ...over,
  },
});

describe("sendsDraft", () => {
  it("knows the sends that name a saved draft", () => {
    expect(["GMAIL_SEND_DRAFT", "OUTLOOK_SEND_DRAFT", "GMAIL_SEND_EMAIL", "GMAIL_CREATE_EMAIL_DRAFT", "toString"].map((slug) => sendsDraft({ slug })))
      .toEqual([true, true, false, false, false]);
  });
});

describe("withDraftsShown", () => {
  it("reads a Gmail draft and shows who it goes to and what it says", async () => {
    const seen: any[] = [];
    const [shown] = await withDraftsShown([{ slug: "GMAIL_SEND_DRAFT", account: "work", arguments: { draft_id: "d1", user_id: "me" } }], relayed(gmail(), seen));
    expect(shown!.shown).toBe("To: Ana <ana@example.com>\nSubject: Friday\n\nSee you Friday.\n\nSam");
    // The read goes through the same relay, from the same account, and names the same draft.
    expect(seen).toHaveLength(1);
    expect(seen[0].params).toEqual({ name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: "GMAIL_GET_DRAFT", account: "work", arguments: { draft_id: "d1", user_id: "me", format: "full" } }] } });
  });

  it("reads an Outlook draft, HTML and all its recipients", async () => {
    const people = (...addresses: string[]) => addresses.map((address) => ({ emailAddress: { address } }));
    const [shown] = await withDraftsShown([{ slug: "OUTLOOK_SEND_DRAFT", arguments: { message_id: "m7" } }], relayed({
      subject: "Closing", toRecipients: people("ana@example.com", "lee@example.com"), ccRecipients: people("kim@example.com"), bccRecipients: [],
      body: { contentType: "html", content: "<p>All set for <b>Thursday</b>.</p>" },
    }));
    expect(shown!.shown).toBe("To: ana@example.com, lee@example.com\nCc: kim@example.com\nSubject: Closing\n\nAll set for Thursday.");
  });

  it("says so plainly when the draft can't be read, and leaves other calls alone", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const other = { slug: "GMAIL_SEND_EMAIL", arguments: { to: "ana@example.com" } };
    const draft = { slug: "GMAIL_SEND_DRAFT", arguments: { draft_id: "d1" } };
    const unread = "Corso could not read this draft, so it can't show you what it says. Check it in Gmail before you allow this.";
    const failing: DraftRelay[] = [
      async () => ({ status: 502, bytes: new Uint8Array() }),
      async () => { throw new Error("offline"); },
      async () => ({ status: 200, bytes: new TextEncoder().encode("not an answer") }),
    ];
    for (const relay of failing) {
      const [same, shown] = await withDraftsShown([other, draft], relay);
      expect(same).toBe(other);
      expect(shown).toEqual({ ...draft, shown: unread });
    }
    const [noId] = await withDraftsShown([{ slug: "OUTLOOK_SEND_DRAFT", arguments: {} }], async () => { throw new Error("must not be asked"); });
    expect(noId!.shown).toContain("Check it in Outlook before you allow this.");
  });
});
