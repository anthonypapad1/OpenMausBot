import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createDesktopSharing, sharingAllowed } from "./sharing-main.mjs";

const flush = () => new Promise(done => setTimeout(done, 20));

async function main(run, { packaged = true, env = {}, region = "US", analytics = null } = {}) {
  const userData = mkdtempSync(path.join(tmpdir(), "corso-sharing-"));
  const handlers = new Map(), wire = [], sent = [], choices = [];
  const app = Object.assign(new EventEmitter(), {
    isPackaged: packaged, getPath: () => userData, getVersion: () => "1.0.3", isReady: () => true, getLocaleCountryCode: () => region,
  });
  const sharing = createDesktopSharing({
    app, env, ipcMain: { handle: (channel, handler) => { assert.ok(!handlers.has(channel)); handlers.set(channel, handler); }, on: (channel, handler) => handlers.set(channel, handler) },
    fetch: async (url, { body }) => { wire.push({ url, body }); return { status: 204 }; },
    prefs: { analytics: () => analytics, setAnalytics: on => choices.push(on) }, isLocal: event => event.local === true,
    windows: () => [{ isDestroyed: () => false, webContents: { send: (channel, view) => sent.push([channel, view]) } }],
  });
  const ask = (channel, ...args) => handlers.get(channel)({ local: true }, ...args);
  try { await run({ sharing, handlers, ask, wire, sent, choices, userData }); } finally { rmSync(userData, { recursive: true, force: true }); }
}

test("only an installed copy a person uses shares: never a development build, a smoke test or CI", () => {
  assert.equal(sharingAllowed({ packaged: true, env: {} }), true);
  for (const each of [{ packaged: false, env: {} }, { packaged: undefined, env: {} }, { packaged: true, env: { OMB_SMOKE_TEST: "1" } }, { packaged: true, env: { CI: "true" } }]) assert.equal(sharingAllowed(each), false);
});

test("the notice, the switch and the list work from this computer's page, end to end", () => main(async ({ sharing, ask, wire, sent, choices, userData }) => {
  sharing.stage("started");
  assert.deepEqual(ask("privacy:state"), { sends: true, noticed: false, usage: true, notes: false, askNotes: false, deleting: false });
  ask("privacy:report", "event", { name: "message_sent", props: { engine: "claude" } });
  assert.equal(ask("privacy:act", "usage", true).noticed, true);
  assert.deepEqual(choices, [true]);
  assert.equal(sent.at(-1)[0], "privacy:changed");
  ask("privacy:report", "event", { name: "message_sent", props: { engine: "claude", text: "Dear Maria" } });
  ask("privacy:report", "crash", { where: "main", type: "TypeError", message: "Maria is not a function", stack: "" });
  assert.equal(sharing.receive({ type: "openmausbot:sharing-reply", engine: "claudeAgent", result: "ok", seconds: 2 }), true);
  assert.equal(sharing.receive({ type: "something else" }), false);
  await sharing.quit();
  assert.deepEqual(wire.map(({ url }) => url), ["https://runcorso.ai/api/app/crash", "https://runcorso.ai/api/app/usage"]);
  assert.deepEqual(JSON.parse(wire[1].body).events.map(event => event.name), ["install_first_open", "app_open", "app_active_day", "message_sent", "reply_done"]);
  assert.equal(JSON.parse(wire[0].body).crashes[0].where, "window", "a page can only report itself");
  assert.doesNotMatch(wire.map(({ body }) => body).join(), /maria/i);
  assert.deepEqual(ask("privacy:shared").map(entry => entry.body).sort(), wire.map(({ body }) => body).sort());
  assert.deepEqual(readdirSync(userData).sort(), ["shared-with-corso.json", "sharing.json"]);
}));

test("no other page can read or change anything, and nothing it reports counts", () => main(async ({ sharing, ask, handlers, wire }) => {
  sharing.stage("started"); ask("privacy:act", "usage", true); await sharing.quit(); wire.length = 0;
  for (const channel of ["privacy:state", "privacy:shared"]) assert.throws(() => handlers.get(channel)({ local: false }), /only available/);
  assert.throws(() => handlers.get("privacy:act")({ local: false }, "usage", true), /only available/);
  for (const action of ["constructor", "__proto__", "start"]) assert.throws(() => ask("privacy:act", action, true), /Unknown/);
  for (const report of [null, "x", 7]) assert.doesNotThrow(() => ask("privacy:report", "event", report));
}));

test("a development build with everything switched on sends nothing", () => main(async ({ sharing, ask, wire }) => {
  sharing.stage("started"); ask("privacy:act", "usage", true); ask("privacy:act", "notes", true);
  ask("privacy:report", "event", { name: "app_open" }); sharing.crashed({ kind: "main", error: new Error("x") });
  await sharing.quit(); await flush();
  assert.deepEqual(wire, []);
}, { packaged: false }));

test("an older version's opt-out starts it off, and Europe starts off with the notice still to come", async () => {
  await main(async ({ ask }) => { const { noticed, usage } = ask("privacy:state"); assert.deepEqual({ noticed, usage }, { noticed: true, usage: false }); }, { analytics: false });
  await main(async ({ ask }) => { const { noticed, usage } = ask("privacy:state"); assert.deepEqual({ noticed, usage }, { noticed: false, usage: false }); }, { region: "IE" });
});

test("the main process, a gone window and a server that ended are crashes; a close or a restart is not", () => main(async ({ sharing, ask, wire }) => {
  sharing.stage("started"); ask("privacy:act", "usage", true);
  sharing.crashed({ kind: "main", error: Object.assign(new TypeError("Maria is not a function"), { stack: "" }) });
  sharing.crashed({ kind: "renderer", surface: "main-window", reason: "oom" });
  sharing.crashed({ kind: "renderer", surface: "main-window", reason: "clean-exit" });
  sharing.crashed({ kind: "renderer", surface: "browser", reason: "crashed" });
  for (const code of [0, 75, 70]) sharing.serverExited(code);
  sharing.serverExited(139);
  await sharing.quit();
  assert.deepEqual(JSON.parse(wire[0].body).crashes.map(({ where, type, message }) => [where, type, message]),
    [["main", "TypeError", "… is not a function"], ["window", "ProcessGone", "window process oom"], ["server", "ServerExit", "server exited 139"]]);
}));

test("the server learns whether summaries are on when it asks, and on every change", () => main(async ({ sharing, ask }) => {
  const told = [];
  sharing.attachServer({ postMessage: message => told.push(message) });
  assert.deepEqual(told, []);
  sharing.receive({ type: "openmausbot:sharing-ready" });
  ask("privacy:act", "notes", true); ask("privacy:act", "notes", false);
  assert.deepEqual(told.map(message => message.on), [false, true, false]);
}));

test("no two handlers of the app answer the same channel as these", () => {
  const dir = new URL("./", import.meta.url);
  const own = [...readFileSync(new URL("sharing-main.mjs", dir), "utf8").matchAll(/ipcMain\.(?:handle|on)\("([^"]+)"/g)].map(match => match[1]);
  assert.equal(own.length, 4);
  for (const file of readdirSync(dir).filter(name => name.endsWith(".mjs") && !name.endsWith("test.mjs") && name !== "sharing-main.mjs")) {
    const text = readFileSync(new URL(file, dir), "utf8");
    for (const channel of own) assert.ok(!text.includes(`"${channel}"`), `${file} also uses ${channel}`);
  }
});
