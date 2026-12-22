import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { askToSend, parseSendsMount, SERVICE_SEND_WAIT_MS } from "./mcp-send-hold.ts";
import { OUTBOUND_HOLD_MS } from "./outbound-hold.ts";
import { startFakeSendApproval, type FakeSendApproval } from "./testing/fake-send-approval.ts";

const mount = { server: "agentmail", harnessUrl: "http://127.0.0.1:8799", token: "tok" };

describe("the settings a pass-through asks with", () => {
  it("waits longer than the card does, so the person's answer always comes first", () => {
    expect(SERVICE_SEND_WAIT_MS).toBeGreaterThan(OUTBOUND_HOLD_MS);
  });

  it("reads a mount, and none where nothing asks", () => {
    expect(parseSendsMount(undefined)).toBeUndefined();
    expect(parseSendsMount(JSON.stringify(mount))).toEqual(mount);
    expect(parseSendsMount(JSON.stringify({ ...mount, callMs: 300_000, extra: "x" }))).toEqual({ ...mount, callMs: 300_000 });
  });

  it.each([
    ["nothing", ""], ["no object", "[]"], ["a broken record", "{"], ["no name", JSON.stringify({ ...mount, server: "" })],
    ["no token", JSON.stringify({ ...mount, token: "" })], ["no address", JSON.stringify({ ...mount, harnessUrl: "corso" })],
    ["another scheme", JSON.stringify({ ...mount, harnessUrl: "file:///tmp/x" })], ["no time", JSON.stringify({ ...mount, callMs: 0 })],
    ["endless time", JSON.stringify({ ...mount, callMs: 1e12 })],
  ])("refuses %s instead of silently asking nobody", (_what, raw) => {
    expect(() => parseSendsMount(raw)).toThrow("invalid send approval configuration");
  });
});

describe("asking about a send", () => {
  let app: FakeSendApproval;
  beforeEach(async () => { app = await startFakeSendApproval(); });
  afterEach(() => app.close());
  const call = { tool: "send_message", arguments: { to: ["ana@example.com"], text: "Hello" } };
  const ask = (given: { tool: string; arguments: unknown } = call, signal = new AbortController().signal, waitMs?: number) => askToSend(app.mount("agentmail"), given, signal, waitMs);

  it("asks with the turn's own token, and lets the call go on the app's yes alone", async () => {
    const answer = ask();
    const asked = await app.next();
    expect(asked.token).toBe("Bearer sends-fixture-token");
    expect(asked.body).toEqual({ server: "agentmail", tool: "send_message", arguments: call.arguments });
    asked.answer({ ok: true });
    await expect(answer).resolves.toBeNull();
  });

  it("hands the bot the app's words when the person says no, and whether asking again could change it", async () => {
    const answer = ask();
    (await app.next()).answer({ ok: false, text: "Corso did not send this: the user declined.", settled: true });
    await expect(answer).resolves.toEqual({ text: "Corso did not send this: the user declined.", settled: true });
    const another = ask();
    (await app.next()).answer({ ok: false, text: "Corso did not send this: ask again." });
    await expect(another).resolves.toEqual({ text: "Corso did not send this: ask again." });
  });

  it.each([
    ["an error", { ok: true }, 401], ["no answer in it", {}, 200], ["a yes it can't read", "yes", 200], ["a yes of another kind", { ok: "true" }, 200],
  ])("takes %s for a no", async (_what, body, status) => {
    const answer = ask();
    (await app.next()).answer(body, status);
    await expect(answer).resolves.toEqual({ text: expect.stringContaining("Corso did not send this, because it could not ask the person first."), settled: true });
  });

  it("takes an app that is gone, slow or never reached for a no", async () => {
    await expect(askToSend({ ...mount, harnessUrl: "http://127.0.0.1:9" }, call, new AbortController().signal)).resolves.toMatchObject({ text: expect.stringContaining("could not ask the person") });
    const late = ask(call, undefined, 50);
    await app.next();
    await expect(late).resolves.toMatchObject({ text: expect.stringContaining("could not ask the person") });
  });

  it("stops asking when the call is stopped", async () => {
    const stopped = new AbortController();
    const answer = ask(call, stopped.signal);
    const asked = await app.next();
    stopped.abort();
    await expect(answer).resolves.toMatchObject({ text: expect.stringContaining("Corso did not send this") });
    await asked.hungUp;
  });

  it("names a file or a picture in the call instead of posting it, and keeps every word", async () => {
    const picture = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200_000, 7)]).toString("base64");
    const words = "Offer terms. ".repeat(4_000);
    const answer = ask({ tool: "send_message", arguments: { text: words, attachments: [{ filename: "photo.png", content: picture }], html: `<img src="data:image/png;base64,${picture}">` } });
    const { body, answer: reply } = await app.next();
    expect(body.arguments.text).toBe(words);
    expect(JSON.stringify(body)).not.toContain(picture.slice(0, 200));
    expect(JSON.stringify(body)).toContain("photo.png");
    reply({ ok: true });
    await expect(answer).resolves.toBeNull();
  });

  it("refuses a call too long to show without asking, since a shorter one could still go", async () => {
    await expect(ask({ tool: "send_message", arguments: { parts: Array.from({ length: 20 }, () => "word ".repeat(15_000)) } })).resolves.toEqual({ text: expect.stringContaining("too long to show the person in full") });
    expect(app.count()).toBe(0);
  });
});
