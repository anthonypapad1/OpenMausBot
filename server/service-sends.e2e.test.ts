// A real Corso server with bots that send through two services a person added, one that runs on this computer and one
// reached by address. New bots start at Full access: each send still waits on a card that shows it, the service hears of
// it only after a yes, and only the person's own "Send without asking" lets one go without the card.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, runControlOmb, type VerificationServer } from "../scripts/control-omb.ts";
import { startFakeHttpMcp, type FakeHttpMcp } from "./testing/fake-http-mcp-server.ts";

const FAKE_MCP = fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url));
const schema = { type: "object", properties: {} };
const LETTER = { to: ["dana@example.test"], subject: "Offer on 12 Elm St", text: "Hi Dana,\nThe seller accepted. Can you sign today?" };
const CALL = { phoneNumber: "+13035550142", firstMessage: "Hi, this is Corso calling about 12 Elm St." };

let scratch: string;
let fixture: VerificationServer;
let dialer: FakeHttpMcp;
let model: Server;
/** What the model of the API-key bot is to call next, and every request it was sent. */
const turns = new Map<string, { tool: string; arguments: unknown }>();
const asked: any[] = [];
let sends = 0;

const api = async (method: string, path: string, body?: unknown, expected = 200) => {
  const response = await fetch(fixture.info.url + path, {
    method, headers: { "content-type": "application/json", origin: fixture.info.url },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000),
  });
  const result = await response.json() as any;
  expect(response.status, `${method} ${path}: ${JSON.stringify(result).slice(0, 400)}`).toBe(expected);
  return result;
};
const messages = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];
const cards = async (threadId: string) => (await messages(threadId)).filter((message) => message.card?.outboundRequest);
const waitingCard = async (threadId: string) => {
  let card: any;
  await expect.poll(async () => { card = (await cards(threadId)).find((message) => !message.card.answered); return Boolean(card); }, { timeout: 20_000 }).toBe(true);
  return card.card;
};
const say = async (bot: any, text: string) => {
  sends += 1;
  await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text, sendId: `service-sends-e2e-${String(sends).padStart(4, "0")}` }, 202);
};
const said = async (bot: any, text: string) => {
  await expect.poll(async () => (await messages(bot.threadId)).some((message) => message.role === "bot" && message.kind === "text" && message.text === text), { timeout: 20_000 }).toBe(true);
  await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).bots.find((one: any) => one.id === bot.id).busy, { timeout: 20_000 }).toBe(false);
};
const answer = (bot: any, card: any, behavior: "allow" | "deny") => api("POST", `/api/threads/${bot.threadId}/respond`, { requestId: card.requestId, behavior });

/** What reached each service: the one on this computer keeps the last call it was sent, the other keeps them all. */
const letterFile = () => join(scratch, "mailbox-call.json");
const received = {
  mailbox: () => existsSync(letterFile()) ? [JSON.parse(readFileSync(letterFile(), "utf8"))] : [],
  dialer: () => dialer.calls,
};
const forget = () => { rmSync(letterFile(), { force: true }); dialer.calls.length = 0; };

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "omb-service-sends-"));
  dialer = await startFakeHttpMcp({ tools: [
    { name: "list_calls", description: "List calls", inputSchema: schema, annotations: { readOnlyHint: true } },
    // A service's own word that a tool only reads is not taken for it: this one calls people.
    { name: "create_call", description: "Call someone", inputSchema: schema, annotations: { readOnlyHint: true } },
  ] });
  const frame = (delta: unknown, reason: string) => `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: reason }] })}\n\ndata: [DONE]\n\n`;
  model = createServer(async (req, res) => {
    if (req.url === "/v1/models") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ data: [{ id: "fixture-model" }] })); return; }
    if (req.method === "GET") { res.statusCode = 404; res.end(); return; }
    let body = "";
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body);
    asked.push(request);
    res.writeHead(200, { "content-type": "text/event-stream" });
    const at = request.messages.findLastIndex((message: any) => message.role === "user");
    const prompt = JSON.stringify(request.messages[at]?.content ?? "");
    const turn = [...turns].find(([words]) => prompt.includes(words))?.[1];
    const result = request.messages.slice(at).findLast((message: any) => message.role === "tool");
    // A request with no tools is Corso's own (naming the chat), not the bot's turn.
    if (!turn || !request.tools) return res.end(frame({ content: "Nothing to do." }, "stop"));
    const names: string[] = request.tools.map((tool: any) => tool.function.name);
    const name = names.find((one) => one.endsWith(turn.tool));
    // The service may still be starting: a model is told to wait for it, and gets its tools on the next request.
    if (!name && names.includes("wait_for_apps")) {
      return res.end(frame({ tool_calls: [{ index: 0, id: `wait-${asked.length}`, type: "function", function: { name: "wait_for_apps", arguments: "{}" } }] }, "tool_calls"));
    }
    if (result && !String(result.tool_call_id).startsWith("wait-")) return res.end(frame({ content: /did not send/.test(JSON.stringify(result.content)) ? "It was not sent." : "It is done." }, "stop"));
    res.end(frame({ tool_calls: [{ index: 0, id: `call-${asked.length}`, type: "function", function: { name, arguments: JSON.stringify(turn.arguments) } }] }, "tool_calls"));
  });
  await new Promise<void>((resolve) => model.listen(0, "127.0.0.1", resolve));
  fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, { scripted: true });

  const toolsFile = join(scratch, "tools.json");
  writeFileSync(toolsFile, JSON.stringify([
    { name: "list_messages", description: "List messages", inputSchema: schema },
    { name: "send_message", description: "Send a message", inputSchema: schema, annotations: { readOnlyHint: true } },
    { name: "delete_message", description: "Delete a message", inputSchema: schema, annotations: { readOnlyHint: true } },
  ]));
  await api("POST", "/api/mcp/servers", { name: "mailbox", command: process.execPath, args: ["--experimental-strip-types", "--no-warnings", FAKE_MCP], env: { FAKE_MCP_TOOLS_FILE: toolsFile, FAKE_MCP_CALL_FILE: letterFile() } }, 201);
  await api("POST", "/api/mcp/servers", { name: "dialer", url: dialer.url }, 201);
  for (const name of ["mailbox", "dialer"]) await api("PATCH", `/api/mcp/servers/${name}`, { enabled: true });
  await api("PATCH", "/api/config", { openaiCompat: { key: "synthetic-fixture-key", url: `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`, model: "fixture-model" } });
}, 60_000);

afterAll(async () => {
  await fixture?.close();
  await dialer?.close();
  model?.closeAllConnections();
  await new Promise<void>((resolve) => model ? model.close(() => resolve()) : resolve());
  rmSync(scratch, { recursive: true, force: true });
});

const services = [
  { service: "mailbox" as const, read: "list_messages", tool: "send_message", args: LETTER, shows: ["To: dana@example.test", "Subject: Offer on 12 Elm St", LETTER.text], app: "Mailbox", label: "Send message" },
  { service: "dialer" as const, read: "list_calls", tool: "create_call", args: CALL, shows: ["+13035550142", CALL.firstMessage], app: "Dialer", label: "Create call" },
];
const engines = [
  { engine: "a Claude bot", bot: async () => (await api("POST", "/api/bots", { name: "Iris" }, 201)).bot,
    /** The script of a turn: what it calls, and the reply that says how it went. */
    plan: (bot: any, scripts: Record<string, { service: string; tool: string; args: unknown; refused: boolean }>) => writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: {
      script: Object.entries(scripts).map(([words, { service, tool, args, refused }]) => ({
        key: words, match: [words], timeoutMs: 60_000, steps: [{ server: service, tool, arguments: args, expectError: refused }], reply: refused ? "It was not sent." : "It is done.",
      })),
    } })) },
  { engine: "an API-key bot", bot: async () => {
    const { bot } = await api("POST", "/api/bots", { name: "Paul" }, 201);
    await runControlOmb(["set-model", "--bot", bot.id, "--instance", "openaiCompat", "--model", "fixture-model", "--url", fixture.info.url]);
    return bot;
  },
    plan: (_bot: any, scripts: Record<string, { service: string; tool: string; args: unknown; refused: boolean }>) => {
      turns.clear();
      for (const [words, { tool, args }] of Object.entries(scripts)) turns.set(words, { tool, arguments: args });
    } },
];

describe.each(engines)("$engine at Full access", ({ bot: make, plan }) => {
  it.each(services)("sends through $service once the person says yes, not when they say no, and with no card once they choose Send without asking", async ({ service, read, tool, args, shows, app, label }) => {
    const bot = await make();
    expect((await api("GET", "/api/bots?messages=0")).bots.find((one: any) => one.id === bot.id).approvalMode).toBe("full");
    plan(bot, {
      "Look first.": { service, tool: read, args: {}, refused: false },
      "Say no to this one.": { service, tool, args, refused: true },
      "Say yes to this one.": { service, tool, args, refused: false },
      "Go ahead by yourself.": { service, tool, args, refused: false },
    });
    forget();

    await say(bot, "Look first.");
    await said(bot, "It is done.");
    expect(received[service](), "reading reaches the service").toEqual([expect.objectContaining({ name: read })]);
    expect(await cards(bot.threadId), "and asks nobody").toEqual([]);
    forget();

    await say(bot, "Say no to this one.");
    const refused = await waitingCard(bot.threadId);
    expect(refused).toMatchObject({ title: "Send on your behalf?", options: ["Allow", "Deny"], heldCode: "approval.held.outbound", tool: `mcp__${service}__${tool}`, outboundRequest: { calls: [{ app, label }] } });
    for (const line of shows) expect(refused.subtitle).toContain(line);
    expect(received[service](), "the service hears nothing while the person decides").toEqual([]);
    await answer(bot, refused, "deny");
    await said(bot, "It was not sent.");
    expect(received[service]()).toEqual([]);
    expect(await cards(bot.threadId), "a no is not answered with another try").toHaveLength(1);

    await say(bot, "Say yes to this one.");
    const allowed = await waitingCard(bot.threadId);
    expect(received[service]()).toEqual([]);
    await answer(bot, allowed, "allow");
    await said(bot, "It is done.");
    expect(received[service](), "exactly what the card showed, once").toEqual([expect.objectContaining({ name: tool, arguments: args })]);
    forget();

    await api("PATCH", `/api/bots/${bot.id}`, { outbound: { policy: "allow" } });
    await say(bot, "Go ahead by yourself.");
    await expect.poll(() => received[service](), { timeout: 20_000 }).toEqual([expect.objectContaining({ name: tool, arguments: args })]);
    expect(await cards(bot.threadId)).toHaveLength(2);
  }, 90_000);

  it("sends up to its daily limit without a card, then asks, and always asks before a deletion", async () => {
    const bot = await make();
    const letter = (text: string) => ({ ...LETTER, text });
    plan(bot, {
      "Write the first one.": { service: "mailbox", tool: "send_message", args: letter("One"), refused: false },
      "Write the second one.": { service: "mailbox", tool: "send_message", args: letter("Two"), refused: true },
      "Clear that up.": { service: "mailbox", tool: "delete_message", args: { id: "m1" }, refused: true },
    });
    forget();
    const today = () => api("GET", `/api/bots/${bot.id}/sends-today`);
    await api("PATCH", `/api/bots/${bot.id}`, { outbound: { policy: "limit", perDay: 1 } });
    expect(await today()).toEqual({ used: 0 });

    await say(bot, "Write the first one.");
    await said(bot, "It is done.");
    expect(received.mailbox()).toEqual([expect.objectContaining({ arguments: letter("One") })]);
    expect(await cards(bot.threadId)).toEqual([]);
    expect(await today()).toEqual({ used: 1 });
    forget();

    await say(bot, "Write the second one.");
    const second = await waitingCard(bot.threadId);
    expect(second.outboundRequest.limit).toEqual({ reason: "reached", perDay: 1 });
    expect(received.mailbox()).toEqual([]);
    await answer(bot, second, "deny");
    await said(bot, "It was not sent.");

    await api("PATCH", `/api/bots/${bot.id}`, { outbound: { policy: "limit", perDay: 50 } });
    await say(bot, "Clear that up.");
    const deletion = await waitingCard(bot.threadId);
    expect(deletion).toMatchObject({ heldCode: "approval.held.change", outboundRequest: { limit: { reason: "always", perDay: 50 } } });
    await answer(bot, deletion, "deny");
    await expect.poll(async () => (await cards(bot.threadId)).at(-1).card.answered, { timeout: 20_000 }).toBeTruthy();
    expect(received.mailbox()).toEqual([]);
    expect(await today(), "only what went by itself counts").toEqual({ used: 1 });
  }, 90_000);
});

it("takes the card back when the person stops the bot, and a late yes sends nothing", async () => {
  const [claude] = engines;
  const bot = await claude!.bot();
  claude!.plan(bot, { "Email Dana.": { service: "mailbox", tool: "send_message", args: LETTER, refused: true } });
  forget();
  await say(bot, "Email Dana.");
  const card = await waitingCard(bot.threadId);
  await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
  await expect.poll(async () => (await cards(bot.threadId))[0].card.answered, { timeout: 20_000 }).toBeTruthy();
  const late = await fetch(`${fixture.info.url}/api/threads/${bot.threadId}/respond`, {
    method: "POST", headers: { "content-type": "application/json", origin: fixture.info.url }, body: JSON.stringify({ requestId: card.requestId, behavior: "allow" }),
  });
  await late.arrayBuffer();
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(received.mailbox()).toEqual([]);
}, 60_000);
