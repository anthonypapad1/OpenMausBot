import assert from "node:assert/strict";
import test from "node:test";
import { createFeedback, FEEDBACK_ENDPOINT, feedbackRequest, installFeedback, LIMITS, systemName } from "./feedback.mjs";

const app = { version: "1.0.4", os: "macOS 15.2", arch: "arm64" };
function sender(answer, options = {}) {
  const calls = [];
  const feedback = createFeedback({ allowed: true, app, fetch: async (url, init) => { calls.push({ url, init }); return typeof answer === "function" ? answer(init) : { status: answer }; }, ...options });
  return { feedback, calls };
}

test("sends the listed fields to Corso once, without cookies, and nothing else the page handed over", async () => {
  const { feedback, calls } = sender(204);
  assert.equal(await feedback.send({ message: "  It broke. ", email: "dana@example.com", image: new Uint8Array([1, 2, 3]), install: "x", logs: "y" }), "sent");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, FEEDBACK_ENDPOINT);
  assert.equal(calls[0].init.credentials, "omit");
  assert.equal(calls[0].init.redirect, "error");
  assert.deepEqual(JSON.parse(calls[0].init.body), { message: "It broke.", email: "dana@example.com", app, image: "AQID" });
});

test("leaves out an email and a picture that weren't added", () => {
  assert.deepEqual(feedbackRequest({ message: "Hi" }, app), { message: "Hi", app });
});

test("says what went wrong, and never tries again by itself", async () => {
  for (const [status, outcome] of [[400, "refused"], [413, "too_big"], [429, "too_often"], [503, "unavailable"], [500, "unavailable"], [404, "unavailable"]]) {
    const { feedback, calls } = sender(status);
    assert.equal(await feedback.send({ message: "Hi" }), outcome);
    assert.equal(calls.length, 1);
  }
  const offline = sender(() => { throw new TypeError("offline"); });
  assert.equal(await offline.feedback.send({ message: "Hi" }), "no_answer");
  assert.equal(offline.calls.length, 1);
  const silent = sender(({ signal }) => new Promise((_, fail) => signal.addEventListener("abort", () => fail(signal.reason))), { timeoutMs: 10 });
  const alive = setTimeout(() => {}, 1000);
  assert.equal(await silent.feedback.send({ message: "Hi" }), "no_answer");
  clearTimeout(alive);
});

test("what can't be sent stays on this computer", async () => {
  const { feedback, calls } = sender(204);
  for (const written of [undefined, {}, { message: "  " }, { message: "x".repeat(LIMITS.message + 1) }, { message: 5 }, { message: "Hi", email: "" }, { message: "Hi", image: "data:image/png" }]) assert.equal(await feedback.send(written), "refused");
  assert.equal(await feedback.send({ message: "Hi", image: new Uint8Array(LIMITS.image + 1) }), "too_big");
  assert.equal(await sender(204, { allowed: false, fetch: () => assert.fail("a test copy sent") }).feedback.send({ message: "Hi" }), "test_copy");
  assert.equal(calls.length, 0);
});

test("names the system as people know it", () => {
  assert.equal(systemName("darwin", "15.2"), "macOS 15.2");
  assert.equal(systemName("win32", "10.0.26100"), "Windows 10.0.26100");
  assert.equal(systemName("linux", undefined), "Linux");
});

test("every channel goes through the guard, and the picture is the asking page's own", async () => {
  const handlers = new Map(), guarded = [];
  installFeedback({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    guard: (channel, handler) => { guarded.push(channel); return handler; },
    app: { isPackaged: false, getVersion: () => "1.0.4" }, env: {}, fetch: () => assert.fail("a development copy sent"),
    system: { platform: "darwin", arch: "arm64", getSystemVersion: () => "15.2" },
  });
  assert.deepEqual(guarded.sort(), [...handlers.keys()].sort());
  assert.deepEqual(handlers.get("feedback:about")(), app);
  assert.equal(await handlers.get("feedback:send")({}, { message: "Hi" }), "test_copy");
  const page = empty => ({ sender: { capturePage: async () => ({ isEmpty: () => empty, toPNG: () => "png" }) } });
  assert.equal(await handlers.get("feedback:picture")(page(false)), "png");
  await assert.rejects(handlers.get("feedback:picture")(page(true)));
});
