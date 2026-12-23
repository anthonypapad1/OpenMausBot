import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createSendLimit, SENDS_FILE, sendsMoreFreely } from "./send-limit.ts";

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) { chmodSync(dir, 0o700); rmSync(dir, { recursive: true, force: true }); }
});

function fixture(at: string, zone = "America/Denver") {
  const dir = mkdtempSync(join(tmpdir(), "send-limit-"));
  dirs.push(dir);
  const clock = { now: Date.parse(at), zone };
  const open = () => createSendLimit(dir, { now: () => clock.now, timeZone: () => clock.zone });
  return { dir, clock, open, limit: open(), set: (next: string) => { clock.now = Date.parse(next); } };
}

describe("today's count", () => {
  it("starts again at the person's own midnight, not UTC's", () => {
    const { limit, set } = fixture("2026-12-22T23:00:00-07:00");
    limit.chosen("b");
    expect(limit.take("b", 2, 2)).toEqual({ ok: true, used: 2 });
    set("2026-12-22T23:59:59-07:00");
    expect(limit.take("b", 1, 2)).toEqual({ ok: false, why: "reached" });
    set("2026-12-23T00:00:00-07:00");
    expect(limit.today("b")).toEqual({ used: 0 });
    expect(limit.take("b", 1, 2)).toEqual({ ok: true, used: 1 });
  });

  it("never gives more by setting the clock back, nor by going forward and back again", () => {
    const { limit, set } = fixture("2026-12-22T12:00:00-07:00");
    limit.chosen("b");
    limit.take("b", 2, 2);
    set("2026-12-21T12:00:00-07:00");
    expect(limit.take("b", 1, 2)).toEqual({ ok: false, why: "reached" });
    expect(limit.today("b")).toEqual({ used: 2, clockBehind: true });
    set("2026-12-25T12:00:00-07:00");
    expect(limit.take("b", 2, 2).ok).toBe(true);
    set("2026-12-22T12:00:00-07:00");
    expect(limit.take("b", 1, 2).ok).toBe(false);
    set("2026-12-24T12:00:00-07:00");
    expect(limit.take("b", 1, 2).ok).toBe(false);
  });

  it("never gives more by flying west and back", () => {
    const { limit, clock } = fixture("2026-12-23T01:00:00-05:00", "America/New_York");
    limit.chosen("b");
    limit.take("b", 2, 2);
    clock.zone = "Pacific/Honolulu";
    expect(limit.take("b", 1, 2).ok).toBe(false);
    clock.zone = "America/New_York";
    expect(limit.take("b", 1, 2).ok).toBe(false);
  });

  it("lets the person bring a count left on a later date back to today, keeping what it has used", () => {
    const { limit, set } = fixture("2027-12-22T12:00:00-07:00");
    limit.chosen("b");
    limit.take("b", 2, 5);
    set("2026-12-22T12:00:00-07:00");
    limit.chosen("b");
    expect(limit.today("b")).toEqual({ used: 2 });
    set("2026-12-23T12:00:00-07:00");
    expect(limit.today("b")).toEqual({ used: 0 });
  });

  it("keeps what today used when the person changes the number", () => {
    const { limit } = fixture("2026-12-22T12:00:00-07:00");
    limit.chosen("b");
    limit.take("b", 3, 3);
    limit.chosen("b");
    expect(limit.take("b", 1, 5)).toEqual({ ok: true, used: 4 });
  });

  it("shares one count between two that are open at once, and across a restart", () => {
    const { limit, open } = fixture("2026-12-22T12:00:00-07:00");
    limit.chosen("b");
    const other = open();
    expect([limit, other, limit, other].map((one) => one.take("b", 1, 3).ok)).toEqual([true, true, true, false]);
    expect(open().today("b")).toEqual({ used: 3 });
  });

  it.each(["not json", "{}", JSON.stringify({ version: 1, bots: { b: { day: "2026-12-22", used: -5 } } })])("asks for the rest of the day when the file says %s", (text) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { dir, limit, set } = fixture("2026-12-22T12:00:00-07:00");
    writeFileSync(join(dir, SENDS_FILE), text);
    expect(limit.take("b", 1, 5)).toEqual({ ok: false, why: "unreadable" });
    expect(limit.take("b", 1, 5), "asking once doesn't start it").toEqual({ ok: false, why: "unreadable" });
    expect(limit.today("b")).toEqual({ used: null });
    set("2026-12-23T12:00:00-07:00");
    expect(limit.take("b", 1, 5)).toEqual({ ok: true, used: 1 });
  });

  // Windows has no folder permission bits: the count would still be saved there.
  it.skipIf(process.platform === "win32")("asks when the count can't be saved, and has counted nothing", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { dir, limit } = fixture("2026-12-22T12:00:00-07:00");
    limit.chosen("b");
    const before = readFileSync(join(dir, SENDS_FILE), "utf8");
    chmodSync(dir, 0o500);
    expect(limit.take("b", 1, 5)).toEqual({ ok: false, why: "unreadable" });
    expect(readFileSync(join(dir, SENDS_FILE), "utf8")).toBe(before);
  });
});

it("knows which change lets a bot send more", () => {
  const limit = (perDay: number) => ({ policy: "limit" as const, perDay });
  expect(sendsMoreFreely(undefined, limit(1))).toBe(true);
  expect(sendsMoreFreely(limit(5), limit(6))).toBe(true);
  expect(sendsMoreFreely(limit(5), { policy: "allow" })).toBe(true);
  expect(sendsMoreFreely({ policy: "allow" }, limit(500))).toBe(false);
  expect(sendsMoreFreely(limit(5), limit(4))).toBe(false);
  expect(sendsMoreFreely(limit(5), { policy: "ask" })).toBe(false);
});
