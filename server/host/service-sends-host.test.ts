import type { ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";

import { SERVICE_SEND_PATH } from "../mcp-send-hold.ts";
import type { OutboundHold, OutboundHoldAnswer } from "../outbound-hold.ts";
import { PASS } from "../routes/table.ts";
import { createServiceSendsHost } from "./service-sends-host.ts";

const turn = { botId: "b1", threadId: "t1", generation: "g1" };
const body = { server: "agentmail", tool: "send_message", arguments: { to: ["ana@example.com"] } };

function host(answer: OutboundHoldAnswer | (() => Promise<OutboundHoldAnswer>) = { ok: true, approved: true }) {
  const state = { bot: { id: "b1", name: "Scout", color: "green" } as Record<string, unknown> | null, active: true, fullAccess: true, stopped: new AbortController() };
  const hold = vi.fn<OutboundHold["hold"]>(async () => typeof answer === "function" ? answer() : answer);
  const beforeDispatch = vi.fn<OutboundHold["beforeDispatch"]>();
  const mint = vi.fn(() => "sends-token");
  const sends = createServiceSendsHost({
    harnessUrl: "http://127.0.0.1:8799", mint, bot: () => state.bot as never, sendsFreely: () => state.fullAccess,
    active: () => state.active, signal: () => state.stopped.signal, outbound: () => ({ hold, beforeDispatch }),
  });
  const replies: Array<{ status: number; body: unknown }> = [];
  const headed: unknown[] = [];
  const res = { writeHead: (status: number, headers?: unknown) => { headed.push([status, headers]); return { end: () => {} }; } } as unknown as ServerResponse;
  const ask = (asked: unknown = body, method = "POST", path = SERVICE_SEND_PATH) =>
    sends.route({ method, path, res, turn, readBody: async () => asked, json: (_res, status, reply) => { replies.push({ status, body: reply }); } });
  return { sends, state, hold, beforeDispatch, mint, replies, headed, ask };
}

describe("the app's answer to a send through a service the person added", () => {
  it("gives a turn's services this app's address and a bearer of their own", () => {
    const { sends, mint } = host();
    expect(sends.mount(turn)).toEqual({ harnessUrl: "http://127.0.0.1:8799", token: "sends-token" });
    expect(mint).toHaveBeenCalledWith(turn);
  });

  it("puts the call on the person's card as a send, and says yes once they do", async () => {
    const { ask, hold, beforeDispatch, replies, state } = host();
    await ask();
    const calls = [{ slug: "mcp__agentmail__send_message", arguments: body.arguments, service: true }];
    expect(hold).toHaveBeenCalledWith(expect.objectContaining({ bot: state.bot, threadId: "t1", tool: "mcp__agentmail__send_message", calls, opaque: false, fullAccess: true, signal: state.stopped.signal }));
    expect(beforeDispatch).toHaveBeenCalledWith(expect.objectContaining({ calls, approved: true, fullAccess: true }));
    expect(replies).toEqual([{ status: 200, body: { ok: true } }]);
  });

  it("hands back why not when they don't", async () => {
    const { ask, beforeDispatch, replies } = host({ ok: false, text: "Corso did not send this: the user declined.", settled: true });
    await ask();
    expect(replies).toEqual([{ status: 200, body: { ok: false, text: "Corso did not send this: the user declined.", settled: true } }]);
    expect(beforeDispatch).not.toHaveBeenCalled();
  });

  it("says no when the turn or the bot was gone by the time they answered, or whoever asked had hung up", async () => {
    for (const change of [(state: ReturnType<typeof host>["state"]) => { state.active = false; }, (state: ReturnType<typeof host>["state"]) => { state.bot = null; }, (state: ReturnType<typeof host>["state"]) => { state.stopped.abort(); }]) {
      const asked = host(async () => { change(asked.state); return { ok: true, approved: true }; });
      await asked.ask();
      expect(asked.replies).toEqual([{ status: 200, body: { ok: false, text: "Corso did not send this: this turn has ended." } }]);
      expect(asked.beforeDispatch).not.toHaveBeenCalled();
    }
  });

  it("says no when the last check does, with that check's words", async () => {
    const { ask, beforeDispatch, replies } = host({ ok: true, approved: false });
    beforeDispatch.mockImplementation(() => { throw new Error("The outbound policy changed. Ask for approval again before trying this."); });
    await ask();
    expect(replies).toEqual([{ status: 200, body: { ok: false, text: "The outbound policy changed. Ask for approval again before trying this." } }]);
  });

  it("holds a turn whose access was lowered while the person decided to the lower one", async () => {
    const asked = host(async () => { asked.state.fullAccess = false; return { ok: true, approved: true }; });
    await asked.ask();
    expect(asked.beforeDispatch).toHaveBeenCalledWith(expect.objectContaining({ fullAccess: false }));
  });

  it("asks nobody for a bot that is gone, or about a call it can't name", async () => {
    const gone = host();
    gone.state.bot = null;
    await gone.ask();
    expect(gone.replies).toEqual([{ status: 200, body: { ok: false, text: "This Desk no longer exists." } }]);
    expect(gone.hold).not.toHaveBeenCalled();
    for (const asked of [null, {}, { server: "agentmail" }, { server: " ", tool: "x" }, { server: "agentmail", tool: "x".repeat(201) }, { server: 1, tool: "x" }]) {
      const unread = host();
      await unread.ask(asked);
      expect(unread.replies).toEqual([{ status: 400, body: { error: "Name the service and its tool." } }]);
      expect(unread.hold).not.toHaveBeenCalled();
    }
  });

  it("answers its own path alone, and only a POST", async () => {
    const { ask, hold, headed } = host();
    await expect(ask(body, "POST", "/api/internal/wait")).resolves.toBe(PASS);
    await ask(body, "GET");
    expect(headed).toEqual([[405, { allow: "POST" }]]);
    expect(hold).not.toHaveBeenCalled();
  });
});
