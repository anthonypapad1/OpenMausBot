import assert from "node:assert/strict";
import test from "node:test";

import { askLatestRelease, createReleaseCheck, DOWNLOAD_PAGE_URL, LATEST_RELEASE_URL, readRelease } from "./release-check.mjs";

/** `answers`: what each question gets, in order: a version, a whole release, or an Error. */
function harness(...answers) {
  let state = { status: "idle", installMode: "download" };
  const seen = [], opened = [], logged = [];
  const check = createReleaseCheck({
    current: "1.0.2",
    ask: async () => {
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return typeof answer === "string" ? { version: answer, releaseNotes: undefined } : answer;
    },
    open: (url) => opened.push(url),
    setState: (patch) => { state = { ...state, ...patch }; seen.push(patch.status); },
    log: (error) => logged.push(error.message),
  });
  return { check, seen, opened, logged, getState: () => state };
}

test("the question carries nothing about the person, and a slow or failing site is an error", async () => {
  const asked = [];
  const site = (response) => async (...args) => { asked.push(args); return response; };
  const release = await askLatestRelease(site({ ok: true, json: async () => ({ version: "1.0.3", notes: ["Faster start.", "Fixes."] }) }));
  assert.deepEqual(release, { version: "1.0.3", releaseNotes: "- Faster start.\n- Fixes." });
  const [url, init] = asked[0];
  assert.equal(url, "https://runcorso.ai/api/app/latest");
  assert.equal(url, LATEST_RELEASE_URL);
  assert.deepEqual(Object.keys(init).sort(), ["cache", "credentials", "signal"]);
  assert.equal(init.credentials, "omit");
  assert.ok(init.signal instanceof AbortSignal);
  await assert.rejects(askLatestRelease(site({ ok: false, status: 503 })), /HTTP 503/);
});

test("only a plain version is taken, and a note can't pass for two", () => {
  for (const version of [undefined, null, 103, "", "1.0", "latest", "v1.0.3", "1.0.3-beta", "1.0.3 ", "1.0.3\nhttps://example.com", "999999.0.0"]) {
    assert.throws(() => readRelease({ version }), /names no version/, String(version));
  }
  assert.throws(() => readRelease(null), /names no version/);
  assert.deepEqual(readRelease({ version: "1.0.3" }), { version: "1.0.3", releaseNotes: undefined });
  assert.deepEqual(readRelease({ version: "1.0.3", notes: ["One\n- two", "  ", 7, { note: "x" }, "Three"] }).releaseNotes, "- One - two\n- Three");
  assert.equal(readRelease({ version: "1.0.3", notes: ["x".repeat(20_000)] }).releaseNotes.length, 8_000);
});

test("a newer version is offered with its notes, once, until a newer one still", async () => {
  const h = harness({ version: "1.0.3", releaseNotes: "- Faster start." }, { version: "1.0.3", releaseNotes: "- Faster start." }, "1.1.0");
  await h.check.check();
  assert.deepEqual(h.getState(), { status: "available", installMode: "download", version: "1.0.3", releaseNotes: "- Faster start.", message: undefined });
  await h.check.check();
  assert.deepEqual(h.seen, ["available"], "the same version is not told again");
  await h.check.check();
  assert.deepEqual([h.getState().version, h.getState().releaseNotes], ["1.1.0", undefined]);
});

test("this version, an older one, or one taken back is no news", async () => {
  const h = harness("1.0.2", "1.0.1", "1.0.3", "1.0.2");
  await h.check.check();
  await h.check.check();
  assert.equal(h.getState().status, "idle");
  await h.check.check();
  assert.equal(h.getState().status, "available");
  await h.check.check();
  assert.deepEqual([h.getState().status, h.getState().version], ["idle", undefined]);
});

test("a check nobody asked for never shows a failure, and keeps the version on offer", async () => {
  const h = harness(new Error("net::ERR_INTERNET_DISCONNECTED"), "1.0.3", new Error("net::ERR_INTERNET_DISCONNECTED"));
  await h.check.check();
  assert.deepEqual(h.seen, []);
  await h.check.check();
  await h.check.check();
  assert.deepEqual(h.seen, ["available"]);
  assert.deepEqual(h.logged, ["net::ERR_INTERNET_DISCONNECTED", "net::ERR_INTERNET_DISCONNECTED"]);
});

test("the person's own check says it is looking and how it went; a later quiet one clears its failure", async () => {
  const h = harness("1.0.2", new Error("net::ERR_INTERNET_DISCONNECTED"), "1.0.2", "1.0.3");
  await h.check.check(true);
  assert.deepEqual(h.seen, ["checking", "idle"]);
  await h.check.check(true);
  assert.equal(h.getState().status, "error");
  assert.equal(h.getState().messageKey, "native.update.checkOffline");
  assert.equal(h.getState().message, "Couldn't check for updates. Check your connection and try again.");
  await h.check.check();
  assert.deepEqual([h.getState().status, h.getState().message], ["idle", undefined]);
  await h.check.check(true);
  assert.equal(h.getState().status, "available");
});

test("the person's check joins a quiet one under way: one question, and its answer is theirs", async () => {
  let answer;
  let questions = 0;
  const states = [];
  const check = createReleaseCheck({ current: "1.0.2", ask: () => { questions += 1; return new Promise((_resolve, reject) => { answer = reject; }); }, open() {}, setState: (patch) => states.push(patch.status) });
  const quiet = check.check();
  const asked = check.check(true);
  void check.check(true);
  assert.equal(quiet, asked);
  assert.deepEqual(states, ["checking"]);
  answer(new Error("HTTP 503"));
  await asked;
  assert.equal(questions, 1);
  assert.deepEqual(states, ["checking", "error"]);
});

test("Download opens the download page, wherever an answer points", async () => {
  const h = harness({ version: "1.0.3", releaseNotes: undefined, url: "https://example.com/not-corso" });
  await h.check.check();
  h.check.install();
  assert.deepEqual(h.opened, ["https://runcorso.ai/download"]);
  assert.equal(DOWNLOAD_PAGE_URL, "https://runcorso.ai/download");
});
