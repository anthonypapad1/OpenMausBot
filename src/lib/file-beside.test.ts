import { describe, expect, it } from "vitest";
import type { Message } from "@/state/store";
import { fileNow } from "./file-beside";

let n = 0;
const line = (extra: Partial<Message> = {}): Message => ({ id: `m${++n}`, role: "bot", kind: "text", text: "Here", at: n, ...extra });
const sent = (path: string, name: string, extra: Partial<Message> = {}, source?: string) =>
  line({ attachments: [{ kind: "file", path, name, mime: "text/markdown", ...(source ? { source } : {}) }], ...extra });
const step = (ok?: boolean) => line({ kind: "activity", text: undefined, tool: { name: "Edit", ...(ok === undefined ? {} : { ok }) } });
const at = (message: Message, path: string) => ({ path, message: { threadId: "t", messageId: message.id } });

describe("a file the bot sent", () => {
  it("is followed to the newest copy of the same original", () => {
    const first = sent("/a/1", "offer.md", {}, "/w/offer.md"), other = sent("/a/2", "offer.md", {}, "/w/old/offer.md"), last = sent("/a/3", "offer-final.md", {}, "/w/offer.md");
    expect(fileNow(at(first, "/a/1"), [first, other, last, line()], true)).toEqual({ path: "/a/3", messageId: last.id, revision: last.id });
    expect(fileNow(at(first, "/a/1"), [first, other], false)).toMatchObject({ path: "/a/1", messageId: first.id });
  });

  it("is followed by name when its original is not known", () => {
    const first = sent("/a/1", "offer.md"), last = sent("/a/2", "offer.md");
    expect(fileNow(at(first, "/a/1"), [first, sent("/a/9", "notes.md"), last], false).path).toBe("/a/2");
  });

  it("is never swapped for a person's file or another bot's, nor for an older copy", () => {
    const older = sent("/a/0", "offer.md"), first = sent("/a/1", "offer.md");
    const theirs = sent("/a/2", "offer.md", { role: "user" }), teammate = sent("/a/3", "offer.md", { from: { botId: "b2", name: "B", color: "blue" } });
    expect(fileNow(at(first, "/a/1"), [older, first, theirs, teammate], false).path).toBe("/a/1");
  });
});

describe("a file a message links", () => {
  it("is read again after each finished step and at the end, not for a step still running", () => {
    const link = line();
    const revision = (messages: Message[], busy = true) => fileNow(at(link, "/w/offer.md"), messages, busy).revision;
    const before = revision([link]);
    expect(revision([link, step()])).toBe(before);
    expect(revision([link, step(true)])).not.toBe(before);
    expect(revision([link, step(true)], false)).not.toBe(revision([link, step(true)]));
  });
});
