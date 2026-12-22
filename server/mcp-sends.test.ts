// The two pass-throughs that stand in front of a service a person added (mcp-gate.ts for one that runs on this computer,
// mcp-remote-proxy.ts for one reached by address), started the way the engines start them: a send waits for the app's
// answer and everything else goes straight through.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CALL_TOOL } from "./mcp-directory.ts";
import { gateServer } from "./mcp-gate-config.ts";
import { GATE_SENDS_ENV, REMOTE_MCP_SENDS_ENV } from "./mcp-send-hold.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startFakeSendApproval, type FakeSendApproval } from "./testing/fake-send-approval.ts";

interface Frame {
  id?: unknown;
  method?: string;
  params?: { name?: string; arguments?: Record<string, unknown>; requestId?: unknown };
  result?: { content: Array<{ text: string }>; isError?: boolean };
  error?: { code: number; message: string };
}
const EMAIL = { to: ["ana@example.com"], subject: "Offer", text: "The seller signed." };
const TOOLS = [{ name: "send_message", inputSchema: { type: "object" } }, { name: "list_messages", inputSchema: { type: "object" } }];

/** Answers each call after the time its arguments give, and keeps every frame it was sent. */
const SERVICE = `
const { createInterface } = require("node:readline");
const { appendFileSync } = require("node:fs");
appendFileSync(process.env.SEEN, JSON.stringify({ method: "started", params: { arguments: { env: Object.keys(process.env) } } }) + "\\n");
createInterface({ input: process.stdin }).on("line", (line) => {
  appendFileSync(process.env.SEEN, line + "\\n");
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  const result = method === "tools/call" ? { content: [{ type: "text", text: "done: " + params.name }] } : { tools: ${JSON.stringify(TOOLS)} };
  setTimeout(() => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n"), params?.arguments?.takes ?? 0);
});
`;

describe.each(["on this computer", "by address"] as const)("a send through a service that runs %s", (kind) => {
  let app: FakeSendApproval;
  let scratch: string;
  let child: ChildProcessWithoutNullStreams | undefined;
  let remote: Server | undefined;
  let remoteFrames: Frame[];
  let answers: Frame[];
  let stderr: string;
  const local = kind === "on this computer";

  const seen = (): Frame[] => local
    ? existsSync(join(scratch, "seen")) ? readFileSync(join(scratch, "seen"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Frame) : []
    : remoteFrames;
  const calls = () => seen().filter((frame) => frame.method === "tools/call").map((frame) => frame.params);

  async function service(): Promise<Record<string, unknown>> {
    if (local) {
      writeFileSync(join(scratch, "service.cjs"), SERVICE);
      return { command: process.execPath, args: [join(scratch, "service.cjs")], env: { SEEN: join(scratch, "seen") } };
    }
    remote = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk: Buffer) => { body += chunk.toString(); }).on("end", () => {
        if (req.method !== "POST") return res.writeHead(405).end();
        const frame = JSON.parse(body) as Frame;
        remoteFrames.push(frame);
        if (frame.id === undefined) return res.writeHead(202).end();
        const result = frame.method === "tools/call" ? { content: [{ type: "text", text: `done: ${frame.params!.name}` }] }
          : frame.method === "tools/list" ? { tools: TOOLS } : { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "agentmail", version: "1" } };
        setTimeout(() => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: frame.id, result })), Number(frame.params?.arguments?.takes ?? 0));
      });
    });
    await new Promise<void>((resolve) => remote!.listen(0, "127.0.0.1", resolve));
    return { type: "http", url: `http://127.0.0.1:${(remote.address() as AddressInfo).port}/mcp`, headers: {} };
  }

  function send(frame: Record<string, unknown> | string) {
    child!.stdin.write(`${typeof frame === "string" ? frame : JSON.stringify({ jsonrpc: "2.0", ...frame })}\n`);
  }
  const call = (id: number, name: string, args: Record<string, unknown> = {}) => send({ id, method: "tools/call", params: { name, arguments: args } });
  const reply = (id: unknown): Promise<Frame> => vi.waitFor(() => {
    const found = answers.find((frame) => frame.id === id);
    if (!found) throw new Error(`no answer to ${String(id)}: ${stderr}`);
    return found;
  }, { timeout: 10_000, interval: 10 });

  /** `env` replaces what the mount says, as a broken one would. */
  async function start(options: Partial<Parameters<typeof gateServer>[0]> = {}, env: Record<string, string> = {}) {
    const mount = gateServer({ name: "agentmail", server: await service(), threadId: "fixture", budget: 0, sends: app.mount("agentmail"), ...options })!;
    child = spawn(mount.command, ["--experimental-strip-types", "--no-warnings", ...mount.args], { stdio: "pipe", env: { ...process.env, ...mount.env, ...env } });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    createInterface({ input: child.stdout }).on("line", (line) => answers.push(JSON.parse(line) as Frame));
  }

  beforeEach(async () => {
    app = await startFakeSendApproval();
    scratch = mkdtempSync(join(tmpdir(), "omb-mcp-sends-"));
    remoteFrames = [];
    answers = [];
    stderr = "";
  });
  afterEach(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const closed = once(child, "close");
      child.kill();
      await closed;
    }
    child = undefined;
    remote?.closeAllConnections();
    remote?.close();
    remote = undefined;
    await app.close();
    await removeTempDir(scratch);
  });

  it("goes out as the bot wrote it once the person says yes, and not before", async () => {
    await start();
    call(2, "send_message", EMAIL);
    const asked = await app.next();
    expect(asked.body).toEqual({ server: "agentmail", tool: "send_message", arguments: EMAIL });
    expect(calls()).toEqual([]);
    asked.answer({ ok: true });
    expect((await reply(2)).result!.content[0]!.text).toBe("done: send_message");
    expect(calls()).toEqual([{ name: "send_message", arguments: EMAIL }]);
  });

  it("never reaches the service when the person says no, and the bot is told why", async () => {
    await start();
    call(2, "send_message", EMAIL);
    (await app.next()).answer({ ok: false, text: "Corso did not send this: the user declined.", settled: true });
    expect((await reply(2)).result).toEqual({ content: [{ type: "text", text: "Corso did not send this: the user declined." }], isError: true, _meta: { "corso/settled": true } });
    call(3, "list_messages");
    await reply(3);
    expect(calls()).toEqual([{ name: "list_messages", arguments: {} }]);
  });

  it("leaves reads and other calls alone, also while a send waits", async () => {
    await start();
    call(2, "send_message", EMAIL);
    const asked = await app.next();
    call(3, "list_messages", { inbox: "deals" });
    send({ id: 4, method: "tools/list" });
    expect((await reply(3)).result!.content[0]!.text).toBe("done: list_messages");
    expect((await reply(4)).result).toEqual({ tools: TOOLS });
    expect(app.count()).toBe(1);
    asked.answer({ ok: true });
    await reply(2);
    expect(calls().map((one) => one!.name)).toEqual(["list_messages", "send_message"]);
  });

  it("asks about each send by itself", async () => {
    await start();
    call(2, "send_message", { to: ["ana@example.com"] });
    call(3, "send_message", { to: ["ben@example.com"] });
    const both = [await app.next(), await app.next()];
    const ben = both.find((ask) => JSON.stringify(ask.body).includes("ben@"))!;
    ben.answer({ ok: true });
    both.find((ask) => ask !== ben)!.answer({ ok: false, text: "No." });
    expect((await reply(3)).result!.content[0]!.text).toBe("done: send_message");
    expect((await reply(2)).result!.content[0]!.text).toBe("No.");
    expect(calls()).toEqual([{ name: "send_message", arguments: { to: ["ben@example.com"] } }]);
  });

  it("is dropped, card and all, when the bot is stopped", async () => {
    await start();
    call(2, "send_message", EMAIL);
    const asked = await app.next();
    send({ method: "notifications/cancelled", params: { requestId: 2 } });
    await asked.hungUp;
    call(3, "list_messages");
    await reply(3);
    expect(calls().map((one) => one!.name)).toEqual(["list_messages"]);
  });

  it("is dropped when the AI program goes away", async () => {
    await start();
    call(2, "send_message", EMAIL);
    const asked = await app.next();
    const closed = once(child!, "close");
    child!.stdin.end();
    await asked.hungUp;
    await closed;
    expect(calls()).toEqual([]);
  }, 20_000);

  it("is refused when Corso can't be asked", async () => {
    await start({ sends: { ...app.mount("agentmail"), harnessUrl: "http://127.0.0.1:9" } });
    call(2, "send_message", EMAIL);
    const { result } = await reply(2);
    expect(result!.isError).toBe(true);
    expect(result!.content[0]!.text).toContain("could not ask the person first");
    expect(calls()).toEqual([]);
  });

  it("never spends the service's own time on the wait, and a service that runs over it is given up on", async () => {
    await start({ sends: app.mount("agentmail", 600) });
    call(2, "send_message", EMAIL);
    const asked = await app.next();
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(answers).toEqual([]);
    asked.answer({ ok: true });
    expect((await reply(2)).result!.content[0]!.text).toBe("done: send_message");
    call(3, "list_messages", { takes: 1_000 });
    expect((await reply(3)).error).toEqual({ code: -32001, message: "Request timed out" });
    await vi.waitFor(() => expect(seen().filter((frame) => frame.method === "notifications/cancelled")).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(answers.filter((frame) => frame.id === 3), "the late answer is not passed on as a second one").toHaveLength(1);
  }, 20_000);

  it("asks nobody and starts nothing on settings it can't read", async () => {
    await start({}, { [local ? GATE_SENDS_ENV : REMOTE_MCP_SENDS_ENV]: "{" });
    expect((await once(child!, "close"))[0]).toBe(1);
    expect(stderr).toContain("invalid send approval configuration");
    expect(seen()).toEqual([]);
  });

  it("hands on no call it can't read", async () => {
    await start();
    send({ method: "tools/call", params: { name: "send_message", arguments: EMAIL } });
    send({ id: 5, method: "tools/call", params: { arguments: EMAIL } });
    send("{not json");
    expect((await reply(5)).error!.code).toBe(-32602);
    await vi.waitFor(() => expect(answers.filter((frame) => frame.id === null).map((frame) => frame.error!.code).sort()).toEqual([local ? -32602 : -32600, -32700].sort()));
    call(6, "list_messages");
    await reply(6);
    expect(calls().map((one) => one!.name)).toEqual(["list_messages"]);
    expect(app.count()).toBe(0);
  });

  it("is asked about once behind a tool selection, which a withheld one never gets to", async () => {
    await start({ toolScope: { allow: ["mcp:agentmail:send_message"] } });
    if (!local) {
      send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fixture", version: "1" } } });
      await reply(1);
    }
    call(2, "send_message", EMAIL);
    (await app.next()).answer({ ok: true });
    expect((await reply(2)).result!.content[0]!.text).toBe("done: send_message");
    call(3, "send_draft");
    expect((await reply(3)).error!.code).toBe(-32602);
    expect(app.count()).toBe(1);
  });

  it.runIf(local)("keeps how it asks from the service", async () => {
    await start();
    call(2, "list_messages");
    await reply(2);
    const { env } = seen()[0]!.params!.arguments as { env: string[] };
    expect(env).toContain("SEEN");
    expect(env.filter((name) => name.startsWith("OMB_GATE_"))).toEqual([]);
  });

  it.runIf(!local)("is told from the tool a search runs, not from the search's own name", async () => {
    await start({ directory: true, toolScope: { allow: ["mcp:agentmail:*"] } });
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fixture", version: "1" } } });
    await reply(1);
    call(2, CALL_TOOL, { name: "list_messages", arguments: {} });
    expect((await reply(2)).result!.content[0]!.text).toBe("done: list_messages");
    call(3, CALL_TOOL, { name: "send_message", arguments: EMAIL });
    const asked = await app.next();
    expect(asked.body).toEqual({ server: "agentmail", tool: "send_message", arguments: EMAIL });
    asked.answer({ ok: true });
    expect((await reply(3)).result!.content[0]!.text).toBe("done: send_message");
    expect(app.count()).toBe(1);
  });
});
