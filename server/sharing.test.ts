import { describe, expect, it, vi } from "vitest";

import { createSharingReports, parseSessionNote, SESSION_IDLE_MS, sessionNotePrompt, type FinishedReply, type SharingDeps } from "./sharing.ts";

const CHAT = [{ from: "person" as const, text: "Write Maria Lopez about 12 Oak St" }, { from: "assistant" as const, text: "Dear Maria" }];
const ANSWER = '{"outcome":"worked","job":"email","text":"wrote a short reply and it worked"}';

function rig(over: Partial<SharingDeps> = {}, via = "engine") {
  let clock = 1_000_000;
  const posted: Array<Record<string, unknown>> = [];
  const generateText = vi.fn(async (_prompt: string, _options?: unknown) => ANSWER);
  const reports = createSharingReports({
    post: (message) => void posted.push(message as Record<string, unknown>), writer: () => ({ generateText, via }) as never,
    transcript: () => CHAT, busy: () => false, names: () => ["Deal Desk", "Maria Lopez"], now: () => clock, ...over,
  });
  const reply = (extra: Partial<FinishedReply> = {}) => {
    reports.replyStarted("t1");
    clock += 4_200;
    reports.replyFinished({ threadId: "t1", botId: "b1", driverKind: "claudeAgent", ok: true, stopped: false, chat: true, ...extra });
  };
  return { reports, posted, generateText, reply, later: (ms: number) => { clock += ms; }, notes: () => posted.filter((message) => message.type === "openmausbot:sharing-note") };
}
const on = { type: "openmausbot:sharing-notes", on: true };

describe("a finished reply", () => {
  it("is told by its engine's kind, how it ended and how long it took, never by its words", () => {
    const { posted, reply } = rig();
    reply();
    reply({ ok: false, cause: "maria@example.com: Not logged in. Please run /login" });
    reply({ ok: false, cause: "Could not write to Maria Lopez", stopReason: "exit_before_result" });
    reply({ ok: false, stopped: true });
    expect(posted.map(({ type: _type, ...rest }) => rest)).toEqual([
      { engine: "claudeAgent", result: "ok", reason: undefined, seconds: 4 },
      { engine: "claudeAgent", result: "failed", reason: "signed_out", seconds: 4 },
      { engine: "claudeAgent", result: "failed", reason: "exit_before_result", seconds: 4 },
      { engine: "claudeAgent", result: "stopped", reason: undefined, seconds: 4 },
    ]);
    expect(JSON.stringify(posted)).not.toMatch(/maria/i);
  });
});

it("counts a routine's run once, when it ends", () => {
  const { reports, posted } = rig();
  for (const status of ["queued", "running", "completed", "completed"]) reports.routineRan({ id: "r1", status });
  expect(posted).toEqual([{ type: "openmausbot:sharing-event", name: "routine_ran", props: { result: "completed" } }]);
});

describe("session summaries", () => {
  it("are never written while they are off, and turning them off forgets what waited", async () => {
    const { reports, reply, later, generateText } = rig();
    reply(); reply(); later(SESSION_IDLE_MS); await reports.check();
    reports.receive(on); reply(); reply(); reports.receive({ ...on, on: false }); reports.receive(on);
    later(SESSION_IDLE_MS); await reports.check();
    expect(generateText).not.toHaveBeenCalled();
  });

  it("are written once a chat of two replies has been quiet, by the AI that answered, with the fixed prompt", async () => {
    const { reports, reply, later, generateText, notes } = rig();
    reports.receive(on); reply(); reply();
    await reports.check();
    expect(generateText).not.toHaveBeenCalled();
    later(SESSION_IDLE_MS); await reports.check(); await reports.check();
    expect(generateText).toHaveBeenCalledTimes(1);
    expect(generateText.mock.calls[0]![0]).toBe(sessionNotePrompt(CHAT));
    expect(notes()).toEqual([{ type: "openmausbot:sharing-note", note: { outcome: "worked", job: "email", text: "wrote a short reply and it worked", engine: "claudeAgent" }, names: ["Deal Desk", "Maria Lopez"] }]);
  });

  it("never go to another AI than the chat's own, and skip rooms, single replies and a Desk at work", async () => {
    for (const [over, via, extra, replies] of [[{}, "helper", {}, 2], [{ writer: () => null }, "engine", {}, 2], [{}, "engine", { chat: false }, 2], [{}, "engine", {}, 1], [{ busy: () => true }, "engine", {}, 2]] as const) {
      const { reports, reply, later, generateText } = rig(over, via);
      reports.receive(on);
      for (let i = 0; i < replies; i++) reply(extra);
      later(SESSION_IDLE_MS); await reports.check();
      expect(generateText).not.toHaveBeenCalled();
    }
  });

  it("are not passed on when they were turned off while being written, or when the AI fails", async () => {
    const { reports, reply, later, generateText, notes } = rig();
    generateText.mockImplementationOnce(async () => { reports.receive({ ...on, on: false }); return ANSWER; });
    reports.receive(on); reply(); reply(); later(SESSION_IDLE_MS); await reports.check();
    generateText.mockRejectedValueOnce(new Error("limit"));
    reports.receive(on); reply(); reply(); later(SESSION_IDLE_MS); await expect(reports.check()).resolves.toBeUndefined();
    expect(notes()).toEqual([]);
  });

  it("reads one JSON answer and nothing looser", () => {
    expect(parseSessionNote(`Sure!\n${ANSWER}`)).toEqual({ outcome: "worked", job: "email", text: "wrote a short reply and it worked" });
    for (const answer of ["it worked", '{"outcome":"worked"}', "{broken}", '{"outcome":1,"job":"email","text":"x"}']) expect(parseSessionNote(answer)).toBeNull();
  });

  it("asks about the end of a long chat only", () => {
    const prompt = sessionNotePrompt(Array.from({ length: 100 }, (_, i) => ({ from: "person" as const, text: `${i} ${"x".repeat(2_000)}` })));
    expect(prompt.length).toBeLessThan(10_000);
    expect(prompt).toContain("person: 99 ");
    expect(prompt).not.toContain("person: 1 ");
  });
});

it("a server without the desktop app reports nothing", () => {
  const { reports } = rig({ post: null });
  expect(() => { reports.ready(); reports.crashed(new Error("x")); }).not.toThrow();
});
