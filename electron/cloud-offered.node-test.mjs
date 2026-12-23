import assert from "node:assert/strict";
import test from "node:test";
import { createCloudOffered } from "./cloud-offered.mjs";

const ON_SALE = { cloudContractVersion: 1, plans: [{ tier: "pro", label: "Corso Cloud", price: { currency: "USD", amount: 39, interval: "month" }, trialDays: 7 }] };
const answer = (status, body = {}) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
function saved(value) {
  const writes = [];
  return { writes, read: () => { if (value === undefined) throw new Error("ENOENT"); return value; }, write: next => { writes.push(next); } };
}
async function asked(options) {
  const store = saved(options.last), offer = createCloudOffered({ origin: "https://cloud.example.com", saved: store, waitMs: 50, ...options });
  await offer.ready();
  return { offered: offer.offered(), writes: store.writes };
}

test("Cloud turns on by itself once the service sells a plan, and off when it says it is closed", async () => {
  assert.deepEqual(await asked({ fetch: answer(200, ON_SALE) }), { offered: true, writes: [{ offered: true }] });
  assert.deepEqual(await asked({ last: { offered: true }, fetch: answer(404) }), { offered: false, writes: [{ offered: false }] });
  assert.deepEqual(await asked({ last: { offered: true }, fetch: answer(200, { ...ON_SALE, plans: [] }) }), { offered: false, writes: [{ offered: false }] });
});

test("offline, an outage or a service too slow to wait for keeps the last answer, which is no on a new install", async () => {
  const offline = async () => { throw new TypeError("fetch failed"); };
  assert.deepEqual(await asked({ fetch: offline }), { offered: false, writes: [] });
  assert.deepEqual(await asked({ last: { offered: true }, fetch: offline }), { offered: true, writes: [] });
  assert.deepEqual(await asked({ last: { offered: true }, fetch: answer(503) }), { offered: true, writes: [] });
  assert.deepEqual(await asked({ last: { offered: true }, fetch: async () => new Response("<html>") }), { offered: true, writes: [] });
  assert.deepEqual(await asked({ fetch: () => new Promise(() => {}) }), { offered: false, writes: [] });
});

test("a signed-in customer keeps their Cloud while nothing is on sale", async () => {
  assert.equal((await asked({ fetch: answer(404), signedIn: () => true })).offered, true);
});

test("it asks once, says nothing of who asks, and an answer after the first look waits for the next launch", async () => {
  const requests = [];
  let reply;
  const store = saved({ offered: false });
  const offer = createCloudOffered({ origin: "https://cloud.example.com", saved: store, waitMs: 5, fetch: (url, init) => { requests.push([url, init]); return new Promise(resolve => { reply = resolve; }); } });
  await offer.ready(); await offer.ready();
  assert.equal(offer.offered(), false);
  reply(new Response(JSON.stringify(ON_SALE)));
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(offer.offered(), false);
  assert.deepEqual(store.writes, [{ offered: true }]);
  assert.equal(requests.length, 1);
  const [url, { signal, ...init }] = requests[0];
  assert.ok(signal);
  assert.equal(url, "https://cloud.example.com/api/public/config");
  assert.deepEqual(init, { headers: { accept: "application/json" }, credentials: "omit", cache: "no-store", redirect: "error" });
});
