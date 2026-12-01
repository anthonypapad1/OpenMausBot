import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createMacPermissions, installMacPermissions } from "./mac-permissions.mjs";

function fixture(platform = "darwin") {
  const f = { accessibility: false, screen: "denied", ready: false, prompts: [], opened: [], starts: 0, fail: false };
  f.permissions = createMacPermissions({
    platform,
    systemPreferences: {
      isTrustedAccessibilityClient: (prompt) => { if (prompt) f.prompts.push("accessibility"); return f.accessibility; },
      getMediaAccessStatus: () => f.screen,
    },
    controlReady: () => f.ready,
    requestControl: async () => { f.starts += 1; if (f.fail) throw new Error("no driver"); },
    openSettings: (pane) => f.opened.push(pane),
  });
  return f;
}
const settle = () => new Promise((done) => setImmediate(done));

test("reading the status asks for nothing", async () => {
  const f = fixture();
  assert.deepEqual(f.permissions.status(), { accessibility: "off", screen: "off" });
  await settle();
  assert.deepEqual([f.prompts, f.opened, f.starts], [[], [], 0]);
});

test("asking lists the app with macOS and opens that permission's pane", async () => {
  const f = fixture();
  f.permissions.request("accessibility");
  assert.deepEqual([f.prompts, f.opened, f.starts], [["accessibility"], ["accessibility"], 0]);
  assert.deepEqual(f.permissions.request("screen"), { accessibility: "off", screen: "restart" });
  await settle();
  assert.deepEqual([f.opened, f.starts], [["accessibility", "screen"], 1]);
  for (const pane of ["mic", "__proto__", undefined]) f.permissions.request(pane);
  assert.deepEqual(f.opened, ["accessibility", "screen"]);
});

test("a grant shows at once when macOS says so, and starts computer control a single time", async () => {
  const f = fixture();
  f.fail = true;
  f.accessibility = true;
  assert.deepEqual(f.permissions.status(), { accessibility: "on", screen: "off" });
  f.screen = "granted";
  for (let i = 0; i < 3; i += 1) {
    assert.deepEqual(f.permissions.status(), { accessibility: "on", screen: "on" });
    await settle();
  }
  assert.equal(f.starts, 1);
  f.permissions.request("accessibility");
  assert.deepEqual(f.prompts, [], "already on, so macOS is not asked again");
});

test("running computer control means the screen permission is on", () => {
  const f = fixture();
  f.ready = true;
  assert.equal(f.permissions.status().screen, "on");
});

test("only a Mac has them", () => {
  const f = fixture("linux");
  assert.equal(f.permissions.status(), null);
  assert.equal(f.permissions.request("screen"), null);
});

test("the app answers only its own page", async () => {
  const handlers = new Map();
  const localOnly = (_channel, handler) => (event, ...args) => { if (!event.local) throw new Error("local only"); return handler(event, ...args); };
  installMacPermissions({ handle: (channel, handler) => handlers.set(channel, handler) }, localOnly, {
    platform: "darwin", systemPreferences: { isTrustedAccessibilityClient: () => true, getMediaAccessStatus: () => "granted" },
    controlReady: () => true, requestControl: async () => {}, openSettings: () => {},
  });
  assert.deepEqual([...handlers.keys()], ["perm:computer", "perm:computer-request"]);
  for (const handler of handlers.values()) {
    assert.throws(() => handler({ local: false }, "screen"), /local only/);
    assert.deepEqual(handler({ local: true }, "screen"), { accessibility: "on", screen: "on" });
  }
  const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
  assert.match(main, /installMacPermissions\(ipcMain, localOnly, /);
  const preload = readFileSync(new URL("./preload.cjs", import.meta.url), "utf8");
  const [, remoteSafe] = /REMOTE_SAFE = new Set\(\[([^\]]*)\]/.exec(preload);
  assert.doesNotMatch(remoteSafe, /permComputer/);
});
