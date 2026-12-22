// Sends on a bot that runs on an API key or a local model: the runtime itself asks about one through a service the person
// added, before that service hears of it and before the call's own time starts.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { SendTurnInput } from "../contracts.ts";
import { heldRefusalResult } from "../held-refusal.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startFakeHttpMcp } from "../testing/fake-http-mcp-server.ts";
import { startFakeSendApproval, type FakeSendApproval } from "../testing/fake-send-approval.ts";
import { whopLikeCatalog } from "../testing/whop-like-catalog.ts";
import type { ToolScope } from "../../shared/tool-scope.ts";
import { mountChatTools, type ChatToolSession } from "./chat-mcp-tools.ts";

const EMAIL = { to: ["ana@example.com"], text: "The seller signed." };
const DECLINED = "Corso did not send this: the user declined.";
/** Keeps every call it was sent, and answers after `takes` milliseconds; RESULT replaces what it says. */
const SERVICE = `
const { appendFileSync } = require("node:fs");
const { createInterface } = require("node:readline");
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  const reply = (result, after = 0) => setTimeout(() => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n"), after);
  if (method === "initialize") return reply({ protocolVersion: "2024-11-05", capabilities: { tools: {} } });
  if (method === "tools/list") return reply({ tools: ["send_message", "list_messages"].map((name) => ({ name, description: name, inputSchema: { type: "object" } })) });
  appendFileSync(process.env.SEEN, JSON.stringify(params) + "\\n");
  reply(process.env.RESULT ? JSON.parse(process.env.RESULT) : { content: [{ type: "text", text: "done: " + params.name }] }, params.arguments.takes);
});
`;

describe("a send on an API-key bot", () => {
  let app: FakeSendApproval;
  let scratch: string;
  let stopped: AbortController;
  let sessions: ChatToolSession[];

  const service = (result?: unknown) => ({ command: process.execPath, args: [join(scratch, "service.cjs")], env: { SEEN: join(scratch, "seen"), ...(result === undefined ? {} : { RESULT: JSON.stringify(result) }) } });
  const calls = () => existsSync(join(scratch, "seen")) ? readFileSync(join(scratch, "seen"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { name: string; arguments: unknown }) : [];
  const asks = () => { const { harnessUrl, token } = app.mount("agentmail"); return { harnessUrl, token }; };
  async function mount(integrations: SendTurnInput["integrations"], callMs?: number, toolScope?: ToolScope) {
    const session = await mountChatTools(integrations, stopped.signal, false, toolScope, callMs);
    sessions.push(session);
    return session;
  }
  const added = (callMs?: number, toolScope?: ToolScope) => mount({ custom: { agentmail: service() }, serviceSends: asks() }, callMs, toolScope);

  beforeEach(async () => {
    app = await startFakeSendApproval();
    scratch = mkdtempSync(join(tmpdir(), "omb-chat-sends-"));
    writeFileSync(join(scratch, "service.cjs"), SERVICE);
    stopped = new AbortController();
    sessions = [];
  });
  afterEach(async () => {
    stopped.abort();
    await Promise.all(sessions.map((session) => session.close().catch(() => {})));
    await app.close();
    await removeTempDir(scratch);
  });

  it("waits for the person's yes on one card, then goes out as the bot wrote it", async () => {
    const session = await added();
    expect(session.view("agentmail_send_message", EMAIL), "no second card of the runtime's own").toMatchObject({ title: "agentmail_send_message", input: EMAIL, ask: false });
    const sent = session.execute("agentmail_send_message", EMAIL, stopped.signal);
    const asked = await app.next();
    expect(asked.body).toEqual({ server: "agentmail", tool: "send_message", arguments: EMAIL });
    expect(calls()).toEqual([]);
    asked.answer({ ok: true });
    await expect(sent).resolves.toEqual({ ok: true, text: "done: send_message" });
    expect(calls()).toEqual([{ name: "send_message", arguments: EMAIL }]);
  });

  it("never goes out on a no, and only a no the person gave counts as declined", async () => {
    const session = await added();
    const refused = session.execute("agentmail_send_message", EMAIL, stopped.signal);
    (await app.next()).answer({ ok: false, text: DECLINED, settled: true });
    await expect(refused).resolves.toEqual({ ok: false, text: DECLINED, declined: true });
    const fixable = session.execute("agentmail_send_message", EMAIL, stopped.signal);
    (await app.next()).answer({ ok: false, text: "Corso did not send this: ask again." });
    await expect(fixable).resolves.toEqual({ ok: false, text: "Corso did not send this: ask again." });
    expect(calls()).toEqual([]);
  });

  it("leaves everything else to the bot's approval level", async () => {
    const session = await added();
    expect(session.view("agentmail_list_messages", {}).ask).toBe(true);
    await expect(session.execute("agentmail_list_messages", {}, stopped.signal)).resolves.toMatchObject({ ok: true });
    expect(app.count()).toBe(0);
  });

  it("starts the call's time once the person has answered, and still ends a call that runs over it", async () => {
    const session = await added(700);
    const sent = session.execute("agentmail_send_message", EMAIL, stopped.signal);
    const asked = await app.next();
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    asked.answer({ ok: true });
    await expect(sent).resolves.toMatchObject({ ok: true });
    const slow = session.execute("agentmail_send_message", { ...EMAIL, takes: 5_000 }, stopped.signal);
    (await app.next()).answer({ ok: true });
    await expect(slow).resolves.toMatchObject({ ok: false, text: expect.stringContaining("timed out") });
  });

  it("takes its card back when the turn is stopped", async () => {
    const session = await added();
    const sent = session.execute("agentmail_send_message", EMAIL, stopped.signal);
    const dropped = expect(sent).rejects.toThrow("cancelled");
    const asked = await app.next();
    stopped.abort();
    await asked.hungUp;
    await dropped;
    expect(calls()).toEqual([]);
  });

  it("is told by the tool a search runs, and asked about once", async () => {
    const remote = await startFakeHttpMcp({ tools: [...whopLikeCatalog(300), { name: "send_message", inputSchema: { type: "object" } }] });
    try {
      const session = await mount({ custom: { agentmail: { type: "http", url: remote.url, headers: {} } }, serviceSends: asks() });
      const call = { name: "send_message", arguments: EMAIL };
      expect(session.view("agentmail_call_tool", call)).toMatchObject({ title: "agentmail_send_message", input: EMAIL, ask: false });
      expect(session.view("agentmail_call_tool", { name: "payments_list", arguments: { company_id: "biz_1" } }).ask).toBe(true);
      const sent = session.execute("agentmail_call_tool", call, stopped.signal);
      const asked = await app.next();
      expect(asked.body).toEqual({ server: "agentmail", tool: "send_message", arguments: EMAIL });
      expect(remote.calls).toEqual([]);
      asked.answer({ ok: true });
      await expect(sent).resolves.toMatchObject({ ok: true });
      expect(remote.calls).toEqual([{ name: "send_message", arguments: EMAIL }]);
      expect(app.count()).toBe(1);
    } finally { await remote.close(); }
  });

  it("is refused by the bot's tool selection before anyone is asked", async () => {
    const session = await added(undefined, { allow: ["mcp:agentmail:list_messages"] });
    expect(session.definitions.map((tool) => tool.function.name)).toEqual(["agentmail_list_messages"]);
    await expect(session.execute("agentmail_send_message", EMAIL, stopped.signal)).rejects.toThrow();
    expect(app.count()).toBe(0);
  });

  it("through one of Corso's own servers is asked about by the app, whose no comes back marked", async () => {
    const session = await mount({ email: service(heldRefusalResult({ text: DECLINED, settled: true })), serviceSends: asks() });
    await expect(session.execute("email_send_message", EMAIL, stopped.signal)).resolves.toEqual({ ok: false, text: DECLINED, declined: true });
    expect(app.count()).toBe(0);
  });
});
