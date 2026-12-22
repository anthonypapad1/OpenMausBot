import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SessionRegistry } from "./sessions.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HOST = "acme.example.test";
const INSTANCES = { claude: { driver: "claudeAgent", config: { cli: join(ROOT, "server/testing/fake-claude-cli.ts") } } };
let port: number;
let home: string;
let child: ChildProcess;
let log = "";
let pairedToken: string;
let env: NodeJS.ProcessEnv;

function call(path: string, options: { method?: string; token?: string; local?: boolean; body?: unknown } = {}) {
  return new Promise<{ status: number; body: any }>((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", port, path, method: options.method ?? "GET", headers: {
      ...(options.local ? {} : { host: HOST, "x-forwarded-for": "203.0.113.8", "x-forwarded-proto": "https" }),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.body === undefined ? {} : { "content-type": "application/json" }),
    } }, (res) => {
      let raw = "";
      res.on("data", (chunk) => (raw += chunk));
      res.on("end", () => {
        let body: unknown = raw;
        try { body = JSON.parse(raw); } catch {}
        resolve({ status: res.statusCode!, body });
      });
    });
    req.on("error", reject);
    req.end(options.body === undefined ? undefined : JSON.stringify(options.body));
  });
}

async function start(extra: NodeJS.ProcessEnv = {}) {
  await waitForExit(child, { signal: "SIGTERM" });
  child = spawn(process.execPath, [join(ROOT, "server/index.ts")], { cwd: ROOT, env: { ...env, ...extra }, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout?.on("data", (chunk) => (log += chunk));
  child.stderr?.on("data", (chunk) => (log += chunk));
  await vi.waitFor(async () => expect((await call("/api/health", { local: true })).status).toBe(200), { timeout: 20_000, interval: 100 });
}

async function createBot() {
  const provider = (await call("/api/instances", { local: true })).body.instances.find((instance: any) => instance.instanceId === "claude");
  const created = await call("/api/bots", { method: "POST", local: true, body: {
    name: "Fixture", requireAvailableModel: true, modelSelection: { instanceId: "claude", model: provider.models.default },
  } });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  return created.body.bot;
}

beforeAll(async () => {
  port = await freePortBlock([0, 1], 35_000, 5_000);
  home = mkdtempSync(join(tmpdir(), "omb-hosted-server-"));
  const data = join(home, ".openmausbot");
  mkdirSync(join(home, "static"));
  writeFileSync(join(home, "static", "index.html"), "<!doctype html><title>Fixture workspace</title>");
  pairedToken = new SessionRegistry({ file: join(data, "sessions.json") }).issue({ label: "Paired device", scopes: ["admin", "client"] }).token;
  writeFileSync(join(data, "config.json"), JSON.stringify({ signIn: { admins: ["member@example.test"] }, instances: INSTANCES }));
  env = {
    ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    HOME: home, USERPROFILE: home, OMB_PORT: String(port), OMB_WEBHOOK_PORT: String(port + 1),
    OMB_STATIC_DIR: join(home, "static"), OMB_BROWSER_CONNECTION: join(home, "browser-connection.json"),
    OMB_ADMIN_URL: "https://admin.example.test", OMB_ADMIN_WORKSPACE: "acme", OMB_ADMIN_MEMBERSHIP: "portal", OMB_PUBLIC_URL: `https://${HOST}`,
  };
  await start({ OMB_LOOPBACK_TRUST: "owner" });
}, 30_000);

afterAll(async () => {
  await waitForExit(child, { signal: "SIGTERM" });
  await removeTempDir(home);
});

describe("a server set up for portal sign-in, which Corso has no client for", () => {
  it("refuses every remote way in and keeps the owner's own access on this machine", async () => {
    for (const path of ["/", "/pair", "/api/auth/hosted/start"]) expect((await call(path)).status, path).toBe(503);
    expect((await call("/api/auth/session", { token: pairedToken })).status).toBe(503);
    for (const path of ["/api/auth/pair", "/api/auth/pairing", "/api/auth/email/start", "/api/auth/email/verify"]) {
      expect((await call(path, { method: "POST" })).status, path).toBe(403);
    }
    expect((await call("/.well-known/openmausbot/environment")).body.capabilities.emailSignIn).toBe(false);
    expect((await call("/", { local: true })).body).toContain("Fixture workspace");
    expect((await call("/api/auth/session", { local: true })).body.kind).toBe("loopback");
  });

  it("starts bots at Ask, never opens a task with Full access, and takes no Azure Live call from a local request", async () => {
    const bot = await createBot();
    expect(bot.approvalMode).toBe("ask");
    expect((await call(`/api/bots/${bot.id}/tasks`, { method: "POST", local: true, body: { title: "Must not become Full", approvalMode: "full" } })).status).toBe(403);
    const after = (await call("/api/bots?messages=0", { local: true })).body.bots.find((one: any) => one.id === bot.id);
    expect(after.tasks).toEqual(bot.tasks);
    expect((await call("/api/live/settings", { method: "PATCH", local: true, body: { provider: "azure", azureEndpoint: "https://fixture.openai.azure.com", azureDeployment: "fixture-dep" } })).status).toBe(200);
    expect(await call("/api/live/session", { method: "POST", local: true, body: { botId: bot.id, sdp: "v=0\r\n", client: "web" } }))
      .toMatchObject({ status: 403, body: { error: expect.stringContaining("only an admin or the owner of this server can start one") } });
  });

  it("treats a local caller without a session as a service by default: guarded messages work, admin changes do not", async () => {
    const bot = await createBot();
    await start();
    expect(log).toContain("local requests: service trust (hosted workspace)");
    expect((await call("/api/auth/session", { local: true })).body).toMatchObject({ kind: "loopback", scopes: ["client"], trust: "service" });
    const task = await call(`/api/bots/${bot.id}/tasks`, { method: "POST", local: true, body: { title: "From a service" } });
    expect(task.status, JSON.stringify(task.body)).toBe(201);
    const threadId = task.body.task.threadId as string;
    const page = await call(`/api/threads/${threadId}/messages?limit=0`, { local: true });
    expect(page.status).toBe(200);
    const sendId = "servicejob_0123456789abcdef";
    const sent = await call(`/api/bots/${bot.id}/messages/guarded`, { method: "POST", local: true, body: {
      threadId, text: "hello from a service", sendId, expectedActiveLeafId: page.body.activeLeafId ?? null, expectedApprovalMode: "ask",
    } });
    expect(sent.status, JSON.stringify(sent.body)).toBe(202);
    expect((await call(`/api/bots/${bot.id}/requests/${sendId}?threadId=${threadId}`, { local: true })).status).toBe(200);
    const refused: Array<[string, string, unknown?]> = [
      ["PUT", "/api/config", { decisions: { retentionDays: 1 } }],
      ["GET", "/api/config"],
      ["POST", "/api/webhooks", { name: "Backdoor", prompt: "hi", botId: bot.id }],
      ["GET", "/api/auth/sessions"],
      ["POST", "/api/bots", { name: "Rogue" }],
      ["PATCH", `/api/bots/${bot.id}`, { approvalMode: "auto", acknowledgeLocalAuto: true }],
      ["POST", `/api/bots/${bot.id}/messages`, { text: "unguarded", threadId }],
      ["POST", "/api/live/session", { botId: bot.id, sdp: "v=0\r\n", client: "web" }],
    ];
    for (const [method, path, body] of refused) {
      const response = await call(path, { method, local: true, ...(body === undefined ? {} : { body }) });
      expect(response.status, `${method} ${path}`).toBe(403);
      expect(response.body.error, `${method} ${path}`).toMatch(/shared server|may only use the service routes/);
    }
  }, 30_000);
});
