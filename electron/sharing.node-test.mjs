// What leaves this computer, read off the wire: a stand-in for Corso's website records every request byte for byte.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createSharing, LIMITS, LOG_DAYS, RETRY_MS, SHARING_URL, sharesByDefault, USAGE_EVERY_MS } from "./sharing.mjs";

const MINUTE = 60_000, DAY = 86_400_000;
const APP = { version: "1.0.3", platform: "desktop", os: "darwin", arch: "arm64" };
const PRIVATE = /maria|lopez|hernandez|oak st|example\.com|450,?000|303-555|offer|smith|\/users\//i;
const sha = text => createHash("sha256").update(text).digest("hex");
const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

function rig({ files = {}, region = "US", allowed = true, answer = () => 204, start = true, ...rest } = {}) {
  let clock = Date.parse("2027-01-11T15:00:00.000Z");
  const wire = [], timers = new Set(), kept = [], told = [];
  const file = name => ({
    read: () => (files[name] ? JSON.parse(files[name]) : null),
    write: value => { if (files[`${name}Broken`]) throw new Error("disk full"); files[name] = JSON.stringify(value); },
  });
  const fixture = {
    files, wire, kept, told, answer,
    bodies: path => wire.filter(request => request.path === path).map(request => request.json),
    async pass(ms) {
      const until = clock + ms;
      for (;;) {
        const next = [...timers].filter(timer => timer.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers.delete(next); clock = Math.max(clock, next.at); next.run();
        await settle();
      }
      clock = until;
      await settle();
    },
    now: () => clock,
  };
  fixture.sharing = createSharing({
    state: file("state"), log: file("log"), app: APP, region: () => region, allowed,
    fetch: async (url, init) => {
      assert.ok(url.startsWith(SHARING_URL), url);
      const status = fixture.answer(url.slice(SHARING_URL.length), wire.length);
      wire.push({ path: url.slice(SHARING_URL.length), body: init.body, json: JSON.parse(init.body), init });
      if (status === "offline") throw new TypeError("fetch failed");
      if (status === "hang") return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
      return { status };
    },
    now: () => clock, setTimer: (run, ms) => { const timer = { run, at: clock + ms }; timers.add(timer); return timer; }, clearTimer: timer => timers.delete(timer),
    keepChoice: on => kept.push(on), onNotes: on => told.push(on), ...rest,
  });
  if (start) fixture.sharing.start();
  return fixture;
}
const agreed = async options => { const fixture = rig(options); fixture.sharing.chooseUsage(true); await settle(); return fixture; };
const busy = sharing => {
  sharing.record("message_sent", { engine: "claude" });
  sharing.crash("window", { type: "TypeError", message: "Couldn't email Maria Lopez at 12 Oak St", stack: "" });
  sharing.replyDone({ engine: "claudeAgent", result: "ok", seconds: 4 });
};
const GOOD_NOTE = { engine: "claudeAgent", outcome: "partly", job: "listing", text: "wrote a listing description, then made it shorter and warmer. the person was happy with the result." };

test("nothing leaves, and nothing is kept for later, before the person has answered the notice", async () => {
  const fixture = rig({ newInstall: true });
  busy(fixture.sharing);
  fixture.sharing.active(); fixture.sharing.updateSeen("1.0.4");
  await fixture.pass(3 * DAY);
  await fixture.sharing.quit();
  assert.deepEqual(fixture.wire, []);
  assert.deepEqual(fixture.sharing.view(), { sends: true, noticed: false, usage: true, notes: false, askNotes: false, deleting: false });
  assert.deepEqual(JSON.parse(fixture.files.state).waiting, { events: [], crashes: [], notes: [] });
});

test("once they go on with the switch on, usage goes in batches at most every 15 minutes, in the contract's shape", async () => {
  const fixture = await agreed({ newInstall: true });
  for (let i = 0; i < 70; i++) fixture.sharing.record("message_sent", { engine: "claude", text: "Dear Maria Lopez, your offer of $450,000", to: "maria@example.com" });
  await fixture.pass(2 * MINUTE);
  assert.equal(fixture.wire.length, 1);
  await fixture.pass(USAGE_EVERY_MS - 3 * MINUTE);
  assert.equal(fixture.wire.length, 1, "not before 15 minutes have passed");
  await fixture.pass(2 * MINUTE);
  const [first, second] = fixture.bodies("usage");
  assert.deepEqual(Object.keys(first), ["install", "deleteHash", "app", "events"]);
  assert.deepEqual(first.app, APP);
  assert.equal(first.events.length, LIMITS.batch);
  assert.equal(first.events.length + second.events.length, 73);
  assert.deepEqual(first.events.slice(0, 4).map(({ name, props }) => [name, props]), [["install_first_open", {}], ["app_open", {}], ["app_active_day", {}], ["message_sent", { engine: "claude" }]]);
  assert.match(first.install, /^[0-9a-f-]{36}$/);
  const { deleteKey } = JSON.parse(fixture.files.state).install;
  assert.equal(first.deleteHash, sha(deleteKey));
  for (const { body, init } of fixture.wire) {
    assert.ok(!body.includes(deleteKey), "the key never leaves with what it can delete");
    assert.doesNotMatch(body, PRIVATE);
    assert.ok(Buffer.byteLength(body) <= 64 * 1024);
    assert.equal(init.credentials, "omit"); assert.equal(init.redirect, "error"); assert.equal(init.method, "POST");
    assert.deepEqual(init.headers, { "content-type": "application/json" });
  }
  for (const { props } of first.events) for (const value of Object.values(props)) assert.match(String(value), /^[a-z0-9_.-]{1,40}$/);
});

test("with the switch off nothing leaves but the deletion", async () => {
  const fixture = rig();
  fixture.sharing.chooseUsage(false);
  busy(fixture.sharing);
  await fixture.pass(2 * DAY); await fixture.sharing.quit();
  assert.deepEqual(fixture.wire, []);
  assert.deepEqual(fixture.kept, [false]);
});

test("a development build or a test keeps the choices and sends nothing", async () => {
  const fixture = await agreed({ allowed: false });
  fixture.sharing.chooseNotes(true);
  busy(fixture.sharing);
  assert.equal(fixture.sharing.note(GOOD_NOTE), false);
  await fixture.pass(DAY); fixture.sharing.deleteAll(); await fixture.sharing.quit(); await settle();
  assert.deepEqual(fixture.wire, []);
  assert.equal(fixture.sharing.view().sends, false);
});

test("it starts on only where the region is known and doesn't ask first", () => {
  for (const region of ["US", "CA", "AU", "MX"]) assert.equal(sharesByDefault(region), true, region);
  for (const region of ["DE", "FR", "IE", "GB", "CH", "NO", "IS", "LI", "HR", "RE", "", "us", null, undefined, "419"]) assert.equal(sharesByDefault(region), false, String(region));
  assert.equal(rig({ region: "DE" }).sharing.view().usage, false);
});

test("an older version's opt-out holds without another question, from its record or from the page's storage", async () => {
  const fixture = rig({ optedOut: true });
  assert.deepEqual([fixture.sharing.view().noticed, fixture.sharing.view().usage], [true, false]);
  busy(fixture.sharing);
  const page = rig();
  page.sharing.keepOptOut();
  assert.deepEqual([page.sharing.view().noticed, page.sharing.view().usage], [true, false]);
  for (const each of [fixture, page]) { await each.pass(DAY); assert.deepEqual(each.wire, []); }
  fixture.sharing.chooseUsage(true); fixture.sharing.keepOptOut();
  assert.equal(fixture.sharing.view().usage, true, "a choice made here since is newer than the old record");
});

test("a crash goes within a minute, or on the next start when the app went down with it, cleaned either way", async () => {
  const files = {};
  const fixture = await agreed({ files });
  fixture.sharing.crash("server", { type: "TypeError", message: "Cannot read properties of undefined (reading 'maria')",
    stack: "TypeError: x\n    at send (/Applications/Corso.app/Contents/Resources/server/index.js:9:1)\n    at run (/Users/maria/Smith offer.js:1:1)" });
  await fixture.pass(MINUTE);
  const [{ crashes, ...rest }] = fixture.bodies("crash");
  assert.deepEqual(Object.keys(rest), ["install", "deleteHash", "app"]);
  assert.deepEqual(crashes.map(({ id: _id, at: _at, ...crash }) => crash), [{ where: "server", type: "TypeError", message: "Cannot read properties of undefined reading …", frames: ["send server/index.js:9:1", "outside"] }]);
  fixture.sharing.crash("server", { type: "TypeError", message: "Cannot read properties of undefined (reading 'maria')", stack: "TypeError: x\n    at send (/Applications/Corso.app/Contents/Resources/server/index.js:9:1)" });
  await fixture.pass(10 * MINUTE);
  assert.equal(fixture.bodies("crash").length, 1, "the same crash again in this run is not sent twice");
  fixture.sharing.crash("main", { type: "RangeError", message: "Maximum call stack size exceeded", stack: "" });
  const next = rig({ files });
  await next.pass(MINUTE);
  assert.equal(next.bodies("crash")[0].crashes[0].where, "main");
  for (const { body } of [...fixture.wire, ...next.wire]) assert.doesNotMatch(body, PRIVATE);
});

test("the list here is exactly what was sent, for 30 days", async () => {
  const fixture = await agreed();
  busy(fixture.sharing);
  await fixture.pass(2 * MINUTE);
  const shared = fixture.sharing.shared();
  assert.deepEqual(shared.map(entry => entry.body).sort(), fixture.wire.map(request => request.body).sort());
  assert.ok(shared.every(entry => entry.arrived)); assert.deepEqual(shared.map(entry => entry.kind).sort(), ["crash", "usage"]);
  await fixture.pass(LOG_DAYS * DAY + MINUTE);
  assert.deepEqual(fixture.sharing.shared(), []);
});

test("when the list can't be written, nothing is sent", async () => {
  const files = {};
  const fixture = await agreed({ files });
  busy(fixture.sharing);
  files.logBroken = true;
  await fixture.pass(5 * MINUTE);
  assert.deepEqual(fixture.wire, []);
  files.logBroken = false;
  await fixture.pass(RETRY_MS);
  assert.equal(fixture.wire.length, 2);
});

test("offline, busy and missing answers are quiet, and the same batch goes again word for word", async () => {
  for (const failure of ["offline", 404, 429, 503, 307]) {
    const files = {};
    const fixture = await agreed({ files, answer: () => failure });
    fixture.sharing.record("message_sent", { engine: "codex" });
    await fixture.pass(2 * MINUTE);
    assert.equal(fixture.sharing.shared()[0].arrived, false);
    const next = rig({ files, answer: () => 204 });
    await next.pass(20 * MINUTE);
    assert.equal(next.wire[0].body, fixture.wire[0].body, String(failure));
    assert.equal(next.sharing.shared().filter(entry => entry.body === next.wire[0].body).length, 1);
    assert.ok(next.sharing.shared().find(entry => entry.body === next.wire[0].body).arrived);
  }
});

test("a batch Corso can't take is dropped, not sent forever", async () => {
  for (const refusal of [400, 413]) {
    const fixture = await agreed({ answer: () => refusal });
    await fixture.pass(DAY - 6 * 60 * MINUTE);
    assert.equal(fixture.wire.length, 1, String(refusal));
  }
});

test("what waits is bounded: offline for days, it keeps the newest and never grows", async () => {
  const fixture = await agreed({ answer: () => "offline" });
  for (let day = 0; day < 3; day++) {
    for (let i = 0; i < 1_000; i++) fixture.sharing.record("message_sent", { engine: "claude" });
    for (let i = 0; i < 100; i++) fixture.sharing.crash("window", { type: "Error", message: `request failed with status ${i}`, stack: "" });
    await fixture.pass(DAY);
  }
  const { waiting } = JSON.parse(fixture.files.state);
  assert.equal(waiting.events.length, LIMITS.events); assert.equal(waiting.crashes.length, LIMITS.crashes);
});

test("turning it off deletes what was shared, here at once and at Corso, and asks again until it is done", async () => {
  const files = {};
  const fixture = await agreed({ files });
  busy(fixture.sharing);
  await fixture.pass(2 * MINUTE);
  const { install } = fixture.bodies("usage")[0];
  const { deleteKey } = JSON.parse(files.state).install;
  fixture.answer = () => "offline";
  fixture.sharing.record("app_open");
  fixture.sharing.chooseUsage(false);
  await settle();
  assert.deepEqual(fixture.sharing.shared(), []);
  assert.equal(fixture.sharing.view().deleting, true);
  assert.deepEqual(fixture.bodies("forget"), [{ install, deleteKey }]);
  await fixture.pass(RETRY_MS + MINUTE);
  assert.equal(fixture.bodies("forget").length, 2);
  const next = rig({ files, answer: () => 503 });
  await next.pass(MINUTE);
  assert.equal(next.sharing.view().deleting, true, "still owed after a restart");
  next.answer = () => 204;
  await next.pass(RETRY_MS + MINUTE);
  assert.equal(next.sharing.view().deleting, false);
  assert.ok(next.bodies("forget").every(body => body.install === install && body.deleteKey === deleteKey && Object.keys(body).length === 2));
  await next.pass(2 * DAY);
  assert.ok(next.wire.every(request => request.path === "forget"), "nothing else left while it was off");
  assert.equal(next.bodies("forget").length, 2);
  next.sharing.chooseUsage(true); await next.pass(2 * MINUTE);
  assert.notEqual(next.bodies("usage")[0].install, install, "sharing again starts under a new id");
});

test("a request under way when the switch goes off is stopped, and deleted after it", async () => {
  const fixture = await agreed({ answer: path => (path === "forget" ? 204 : "hang") });
  await fixture.pass(MINUTE);
  fixture.sharing.chooseUsage(false);
  await settle();
  assert.deepEqual(fixture.wire.map(request => request.path), ["usage", "forget"]);
  assert.ok(fixture.wire[0].init.signal.aborted);
  await fixture.pass(DAY);
  assert.equal(fixture.wire.length, 2);
});

test("a session summary goes alone, with ids of its own that nothing else carries", async () => {
  const fixture = await agreed();
  fixture.sharing.chooseNotes(true);
  assert.deepEqual(fixture.told, [true]);
  assert.equal(fixture.sharing.note({ ...GOOD_NOTE, text: "helped maria lopez with her offer on the house" }), false, "unsure means dropped");
  assert.equal(fixture.sharing.note(GOOD_NOTE), true);
  assert.equal(fixture.sharing.note({ ...GOOD_NOTE, outcome: "worked", engine: "Ada's engine" }), true);
  await fixture.pass(2 * 60 * MINUTE);
  const sent = fixture.bodies("note");
  assert.equal(sent.length, 2);
  for (const body of sent) {
    assert.deepEqual(Object.keys(body), ["app", "notes"]);
    assert.equal(body.notes.length, 1);
    assert.deepEqual(Object.keys(body.notes[0]).sort(), ["at", "deleteHash", "engine", "id", "job", "outcome", "text"]);
    assert.match(body.notes[0].at, /T00:00:00\.000Z$/, "its day only");
  }
  assert.deepEqual(sent.map(body => body.notes[0].engine), ["claude", "other"]);
  const { install, deleteHash } = fixture.bodies("usage")[0];
  for (const { body } of fixture.wire.filter(request => request.path === "note")) assert.ok(!body.includes(install) && !body.includes(deleteHash));
  fixture.sharing.chooseNotes(false); await settle();
  const [forget] = fixture.bodies("forget");
  assert.deepEqual(Object.keys(forget), ["notes"], "the deletion names no install either");
  assert.deepEqual(forget.notes.map(note => sha(note.deleteKey)).sort(), sent.map(body => body.notes[0].deleteHash).sort());
  assert.ok(fixture.sharing.shared().every(entry => entry.kind !== "note"));
  assert.ok(fixture.sharing.shared().length, "usage keeps its own switch and its list");
});

test("no summary is taken while they are off, and at most three a day", async () => {
  const fixture = await agreed();
  assert.equal(fixture.sharing.note(GOOD_NOTE), false);
  fixture.sharing.chooseNotes(true);
  assert.deepEqual([1, 2, 3, 4].map(() => fixture.sharing.note(GOOD_NOTE)), [true, true, true, false]);
});

test("Delete all empties the list and asks Corso for both, and leaves the switches", async () => {
  const fixture = await agreed();
  fixture.sharing.chooseNotes(true); fixture.sharing.note(GOOD_NOTE);
  await fixture.pass(30 * MINUTE);
  fixture.sharing.deleteAll(); await settle();
  assert.deepEqual(fixture.sharing.shared(), []);
  assert.deepEqual(fixture.bodies("forget").map(body => Object.keys(body)), [["install", "deleteKey"], ["notes"]]);
  const { usage, notes, deleting } = fixture.sharing.view();
  assert.deepEqual({ usage, notes, deleting }, { usage: true, notes: true, deleting: false });
});

test("summaries are asked about once, after ten finished replies over two days, and only while usage is shared", async () => {
  const reply = { engine: "claudeAgent", result: "ok", seconds: 3 };
  const fixture = await agreed();
  for (let i = 0; i < 12; i++) fixture.sharing.replyDone(reply);
  assert.equal(fixture.sharing.view().askNotes, false, "one day is not enough");
  await fixture.pass(DAY);
  fixture.sharing.replyDone({ ...reply, result: "failed", reason: "timeout" });
  assert.equal(fixture.sharing.view().askNotes, false, "a failed reply doesn't count");
  fixture.sharing.replyDone(reply);
  assert.equal(fixture.sharing.view().askNotes, true);
  fixture.sharing.notesAsked();
  assert.deepEqual([fixture.sharing.view().askNotes, fixture.sharing.view().notes], [false, false], "no answer means no");
  assert.equal(rig({ files: fixture.files }).sharing.view().askNotes, false, "never again");
});

test("quitting sends what waits and never holds the app", async () => {
  const fixture = await agreed();
  fixture.sharing.record("message_sent", { engine: "claude" });
  await fixture.sharing.quit();
  assert.equal(fixture.bodies("usage").length, 1);
  const hung = await agreed({ answer: () => "hang" });
  let left = false;
  void hung.sharing.quit().then(() => { left = true; });
  await hung.pass(1_600);
  assert.equal(left, true);
});

test("a broken or hostile saved state is read as a fresh one, never as consent", async () => {
  for (const state of ["null", "[]", '"x"', '{"usage":true}', '{"noticed":true}', '{"noticed":"yes","usage":true}', '{"noticed":true,"usage":"on"}']) {
    const fixture = rig({ files: { state } });
    busy(fixture.sharing);
    await fixture.pass(DAY);
    assert.deepEqual(fixture.wire, [], state);
  }
});
