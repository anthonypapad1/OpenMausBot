// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DealTodayView } from "../../shared/deals";
import { api } from "./api";
import { currentDealsToday, DEALS_TODAY_POLL_MS, noteDealsTurnEvent, refreshDealsToday, refreshTeamToday, setDealsToday, teamSince, useDealsTodayLoader, waitingVersion } from "./deals-today";

vi.mock("./api", () => ({ api: vi.fn() }));

const day = (today: string): DealTodayView => ({ today, timeZone: "America/Denver", needsYou: [], comingUp: [], recentActivity: [] });
const flush = async () => { for (let n = 0; n < 10; n++) await Promise.resolve(); };

let root: Root | null = null;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setDealsToday(null);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.mocked(api).mockReset();
});

it("reads the day as a background request, so a poll never wakes a sleeping Cloud home", async () => {
  vi.mocked(api).mockResolvedValue(day("2026-11-20"));
  await refreshDealsToday();
  expect(api).toHaveBeenCalledWith("/api/deals/today", { background: true });
  expect(currentDealsToday()).toEqual({ view: day("2026-11-20"), failed: false });
});

it("shares a read already on its way instead of sending a second", async () => {
  let answer!: (view: DealTodayView) => void;
  vi.mocked(api).mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
  const first = refreshDealsToday();
  const second = refreshDealsToday();
  answer(day("2026-11-20"));
  await Promise.all([first, second]);
  expect(api).toHaveBeenCalledTimes(1);
});

it("keeps the last day it showed when a read fails, and says so", async () => {
  setDealsToday(day("2026-11-19"));
  vi.mocked(api).mockRejectedValue(new Error("offline"));
  await refreshDealsToday();
  expect(currentDealsToday()).toEqual({ view: day("2026-11-19"), failed: true });
  vi.mocked(api).mockResolvedValue(day("2026-11-20"));
  await refreshDealsToday();
  expect(currentDealsToday()).toEqual({ view: day("2026-11-20"), failed: false });
});

it("ignores an answer that isn't a day", async () => {
  setDealsToday(day("2026-11-19"));
  vi.mocked(api).mockResolvedValue({ error: "nope" });
  await refreshDealsToday();
  expect(currentDealsToday().view).toEqual(day("2026-11-19"));
});

const report = { since: 0, until: 0, tiles: [], minutesSaved: 0, routines: { ok: 0, failed: 0 }, needsYou: [], lines: [], moreLines: 0, routineCount: 0 };
/** How many times the deals and the team's report were each read. */
const reads = () => {
  const paths = vi.mocked(api).mock.calls.map(([path]) => String(path));
  return [paths.filter((path) => path === "/api/deals/today").length, paths.filter((path) => path.startsWith("/api/today?since=")).length];
};

it("reads the team's work from the start of yesterday", async () => {
  const now = new Date(2026, 10, 20, 8, 15).getTime();
  expect(teamSince(now)).toBe(new Date(2026, 10, 19).getTime());
  vi.mocked(api).mockResolvedValue(report);
  await refreshTeamToday();
  expect(reads()).toEqual([0, 1]);
});

it("reads on mount, every minute and when the window gets focus, and stops when it unmounts", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  vi.mocked(api).mockResolvedValue(day("2026-11-20"));
  function Probe({ enabled }: { enabled: boolean }) {
    useDealsTodayLoader(enabled, false);
    return null;
  }
  const host = document.createElement("div");
  root = createRoot(host);
  await act(async () => root!.render(createElement(Probe, { enabled: false })));
  expect(api).not.toHaveBeenCalled();
  await act(async () => root!.render(createElement(Probe, { enabled: true })));
  await flush();
  expect(reads()).toEqual([1, 1]);
  await act(async () => { vi.advanceTimersByTime(DEALS_TODAY_POLL_MS); await flush(); });
  expect(reads()).toEqual([2, 2]);
  await act(async () => { window.dispatchEvent(new Event("focus")); await flush(); });
  expect(reads()).toEqual([3, 3]);
  await act(async () => root!.unmount());
  root = null;
  await act(async () => { vi.advanceTimersByTime(DEALS_TODAY_POLL_MS * 3); window.dispatchEvent(new Event("focus")); await flush(); });
  expect(reads()).toEqual([3, 3]);
  expect(DEALS_TODAY_POLL_MS).toBe(60_000);
});

function Loader({ enabled = true, todayShown = false, waiting }: { enabled?: boolean; todayShown?: boolean; waiting?: string }) {
  useDealsTodayLoader(enabled, todayShown, waiting);
  return null;
}
async function mount(props: { enabled?: boolean; todayShown?: boolean; waiting?: string }) {
  root ??= createRoot(document.createElement("div"));
  await act(async () => root!.render(createElement(Loader, props)));
  await flush();
}

it("reads the day again each time the Today page comes into view, not while it stays in view", async () => {
  vi.mocked(api).mockResolvedValue(day("2026-11-20"));
  await mount({ todayShown: false });
  expect(reads()).toEqual([1, 1]);
  await mount({ todayShown: true });
  expect(reads()).toEqual([2, 2]);
  await mount({ todayShown: true });
  expect(reads()).toEqual([2, 2]);
  await mount({ todayShown: false });
  await mount({ todayShown: true });
  expect(reads()).toEqual([3, 3]);
});

it("reads what the team needs again when a bot starts or stops waiting on the person, and leaves the deals alone", async () => {
  const bots = (activity: string, taskActivity: string) => [{ id: "a", activity: "idle" }, { id: "b", activity, tasks: [{ activity: taskActivity }, { activity: "idle" }] }];
  const quiet = waitingVersion(bots("working", "working"));
  expect(waitingVersion(bots("idle", "idle")), "only waiting on the person counts").toBe(quiet);
  const versions = [quiet, waitingVersion(bots("waiting-on-you", "idle")), waitingVersion(bots("working", "waiting-on-you"))];
  expect(new Set(versions).size).toBe(3);

  vi.mocked(api).mockResolvedValue(day("2026-11-20"));
  await mount({ waiting: quiet });
  expect(reads()).toEqual([1, 1]);
  await mount({ waiting: quiet });
  expect(reads()).toEqual([1, 1]);
  await mount({ waiting: versions[2] });
  expect(reads()).toEqual([1, 2]);
  await mount({ waiting: quiet });
  expect(reads()).toEqual([1, 3]);
});

it("reads once when the app opens on the Today page, and not again as it gets ready", async () => {
  vi.mocked(api).mockResolvedValue(day("2026-11-20"));
  await mount({ enabled: false, todayShown: true });
  expect(api).not.toHaveBeenCalled();
  await mount({ enabled: true, todayShown: true });
  expect(reads()).toEqual([1, 1]);
});

it("reads the day again when a bot's turn ends, and only while the app keeps the day", async () => {
  vi.mocked(api).mockResolvedValue(day("2026-11-20"));
  noteDealsTurnEvent({ type: "turn.completed" });
  await flush();
  expect(api).not.toHaveBeenCalled();
  await mount({});
  expect(reads()).toEqual([1, 1]);
  noteDealsTurnEvent({ type: "turn.progress" });
  noteDealsTurnEvent({ type: "content.delta" });
  await flush();
  expect(reads()).toEqual([1, 1]);
  for (const type of ["turn.completed", "cap.exhausted", "session.exited"] as const) {
    noteDealsTurnEvent({ type });
    await flush();
  }
  expect(reads()).toEqual([4, 4]);
});

it("sends one more read after one already on its way when a turn ends, so the count shows what the turn saved", async () => {
  const answers: ((view: DealTodayView) => void)[] = [];
  vi.mocked(api).mockImplementation((path) => new Promise((resolve) => { if (path === "/api/deals/today") answers.push(resolve as (view: DealTodayView) => void); else resolve(report as never); }));
  await mount({});
  expect(reads()[0]).toBe(1);
  noteDealsTurnEvent({ type: "turn.completed" });
  noteDealsTurnEvent({ type: "turn.completed" });
  await flush();
  expect(reads()[0]).toBe(1);
  answers[0]!(day("2026-11-19"));
  await flush();
  expect(reads()[0]).toBe(2);
  const fresh = { ...day("2026-11-20"), needsYou: [{ type: "document", dealId: "d1", address: "622 W Pine St", document: { id: "doc", dealId: "d1", name: "Disclosure", status: "needs_signature", required: true, updatedAt: 0 } }] } as DealTodayView;
  answers[1]!(fresh);
  await flush();
  expect(currentDealsToday().view?.needsYou).toHaveLength(1);
});

it("gives a team's Member, who isn't given the deal list, a day without deals instead of a page that failed to load", async () => {
  vi.mocked(api).mockRejectedValue(Object.assign(new Error("forbidden: this session lacks the admin scope"), { status: 403 }));
  await refreshDealsToday();
  expect(currentDealsToday()).toMatchObject({ failed: false, view: { needsYou: [], comingUp: [], recentActivity: [] } });
  expect(currentDealsToday().view?.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});
