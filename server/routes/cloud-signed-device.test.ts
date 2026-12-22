import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { expect, it } from "vitest";

import { createCloudHealth } from "../cloud-health.ts";
import { CLOUD_PAIRING_PATH, cloudRequestSignature } from "../cloud-home.ts";
import { DATA_DIR } from "../config.ts";
import { SessionRegistry } from "../sessions.ts";
import { CLOUD_DEVICE_ENDED_PATH, createCloudSignedRoutes } from "./cloud-signed.ts";

const secret = "S".repeat(43);
const MAC = "0f8fad5b-d9cb-469f-a165-70867728950e", OTHER = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

function home() {
  let counter = 0;
  const now = () => 1_800_000_000_000, file = join(DATA_DIR, "sessions-device.json");
  const sessions = new SessionRegistry({ file, now });
  const health = createCloudHealth({
    store: { onChange: () => () => {}, botByThread: () => null, bots: [] }, bus: { subscribe: () => () => {} },
    engines: () => [], dataDir: DATA_DIR, eventsDir: DATA_DIR, version: "0.1.0", image: undefined, connectors: () => null,
    browser: () => ({ available: true, installing: false, interrupted: 0 }), now,
  });
  const handle = createCloudSignedRoutes({ secret, sessions, health, now });
  const post = async (path: string, value: unknown, key = secret) => {
    const body = JSON.stringify(value), timestamp = String(Math.floor(now() / 1000)), nonce = `nonce-${String(++counter).padStart(12, "0")}`;
    const headers = { "content-type": "application/json", "x-omb-cloud-timestamp": timestamp, "x-omb-cloud-nonce": nonce,
      "x-omb-cloud-signature": `v1=${cloudRequestSignature(key, timestamp, nonce, "POST", path, body)}` };
    const req = Object.assign(new PassThrough(), { method: "POST", url: path, headers, socket: { remoteAddress: "127.0.0.1" } }) as unknown as IncomingMessage;
    let status = 0, text = "";
    const res = { setHeader() {}, writeHead(code: number) { status = code; }, end(data: string) { text = data; } } as unknown as ServerResponse;
    const answered = handle({ req, res, url: new URL(path, "http://localhost"), path, method: "POST" });
    (req as unknown as PassThrough).end(body);
    expect(await answered).toBe(true);
    return { status, body: JSON.parse(text) };
  };
  const open = async (device?: string) => (await post(CLOUD_PAIRING_PATH, { label: "Corso app", ...(device ? { device } : {}) })).body.code as string;
  const use = (code: string) => sessions.exchange({ code, label: "Mac", source: "203.0.113.9" });
  const signIn = async (device?: string) => { const got = use(await open(device)); if (!got.ok) throw new Error(got.error); return got.token; };
  return { sessions, file, now, post, open, use, signIn };
}

it("ends the sessions and open codes of the Mac that was signed out, and nobody else's", async () => {
  const { sessions, file, now, post, open, use, signIn } = home();
  const mine = [await signIn(MAC), await signIn(MAC)], other = await signIn(OTHER), older = await signIn();
  const waiting = await open(MAC);
  expect(await post(CLOUD_DEVICE_ENDED_PATH, { device: MAC })).toEqual({ status: 200, body: { ok: true, sessions: 2 } });
  for (const token of mine) expect(sessions.authenticate(token)).toBeNull();
  for (const token of [other, older]) expect(sessions.authenticate(token)).not.toBeNull();
  expect(use(waiting)).toMatchObject({ ok: false, status: 401 });
  expect(await post(CLOUD_DEVICE_ENDED_PATH, { device: MAC })).toMatchObject({ status: 200, body: { sessions: 0 } });

  const restarted = new SessionRegistry({ file, now });
  expect(restarted.authenticate(mine[0])).toBeNull();
  expect(restarted.revokeCloudDevice(OTHER)).toBe(1);
});

it("takes only the Admin's word, and only a device id", async () => {
  const { sessions, post, signIn } = home();
  const token = await signIn(MAC);
  expect(await post(CLOUD_DEVICE_ENDED_PATH, { device: MAC }, "F".repeat(43))).toMatchObject({ status: 401 });
  for (const device of [undefined, "", "short", 7, ["x"], "a b c d e f g h", "x".repeat(65)]) {
    expect(await post(CLOUD_DEVICE_ENDED_PATH, { device })).toMatchObject({ status: 400, body: { error: "invalid_device" } });
  }
  expect(await post(CLOUD_PAIRING_PATH, { device: "../x" })).toMatchObject({ status: 400, body: { error: "invalid_device" } });
  expect(sessions.authenticate(token)).not.toBeNull();
});
