// What the Today page shows, read from the server: GET /api/deals/today, shared by the page and the sidebar's Today row so
// the row's count is always the page's, and GET /api/today, what every bot finished and needs. The server pushes no event
// when a deal changes, so both are read again every minute, when the window comes back, each time the Today page is
// opened, and whenever a bot's turn ends, since a turn is how deals and work change. Turn ends arrive through
// noteDealsTurnEvent, subscribed below to every live runtime frame (src/lib/runtime-event-listeners.ts). A bot that starts
// or stops waiting on the person changes only what the bots need, so only that is read again.
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { DealTodayView } from "../../shared/deals";
import type { RuntimeEvent } from "../../shared/runtime-events";
import type { TodayReport } from "../../shared/today";
import { unlessRefused } from "@/lib/admin-scope";
import { localDay } from "@/lib/notices";
import { api } from "./api";
import { onRuntimeEvent } from "@/lib/runtime-event-listeners";

export const DEALS_TODAY_POLL_MS = 60_000;

export interface TodayRead<T> {
  view: T | null;
  /** The last read failed; `view` is still the last one that arrived. */
  failed: boolean;
}

export type DealsToday = TodayRead<DealTodayView>;

function createRead<T extends { needsYou: unknown[] }>(path: () => string, read: (request: () => Promise<T>) => Promise<T> = (request) => request()) {
  let value: TodayRead<T> = { view: null, failed: false };
  const listeners = new Set<() => void>();
  const set = (next: TodayRead<T>) => { value = next; for (const listener of listeners) listener(); };
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  const get = () => value;
  // Each read takes the next number; an answer lands only if no later one has, so a slow read never shows an older day.
  let sent = 0, shown = 0;
  let reading: Promise<void> | null = null;
  let queued: Promise<void> | null = null;
  /** Reads now; a read already on its way is shared rather than sent twice. `fresh` is for a moment something may just
   * have changed: a read sent before it can't show the change, so one more goes out after it, shared by every fresh ask. */
  function refresh({ fresh = false }: { fresh?: boolean } = {}): Promise<void> {
    if (reading && fresh) return (queued ??= reading.then(() => { queued = null; return refresh(); }));
    if (reading) return reading;
    const seq = ++sent;
    reading = read(() => api<T>(path(), { background: true }))
      .then((view) => {
        if (seq < shown || !Array.isArray(view?.needsYou)) return;
        shown = seq;
        set({ view, failed: false });
      })
      .catch(() => { if (seq >= shown) set({ ...value, failed: true }); })
      .finally(() => { reading = null; });
    return reading;
  }
  return { get, set, refresh, use: () => useSyncExternalStore(subscribe, get, get) };
}

/** A team's Member is not given the deal list. Their Today still shows their Desks, on a day without deals. */
const noDeals = (): DealTodayView => ({ today: localDay(Date.now()), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, needsYou: [], comingUp: [], recentActivity: [] });

const deals = createRead<DealTodayView>(() => "/api/deals/today", (request) => unlessRefused("deals-today", request, noDeals()));

/** The start of yesterday on this computer's clock: an agent opening Today in the morning sees last evening's work too. */
export function teamSince(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1).getTime();
}

const team = createRead<TodayReport>(() => `/api/today?since=${teamSince(Date.now())}`);

export const currentDealsToday = deals.get;
export const useDealsToday = deals.use;
export const refreshDealsToday = deals.refresh;
/** Tests and previews show a day of their own. */
export const setDealsToday = (view: DealTodayView | null, failed = false): void => deals.set({ view, failed });

export const useTeamToday = team.use;
export const refreshTeamToday = team.refresh;
export const setTeamToday = (view: TodayReport | null, failed = false): void => team.set({ view, failed });

function refreshBoth(options?: { fresh?: boolean }): void {
  void deals.refresh(options);
  void team.refresh(options);
}

// Loaders keeping the day current; a turn's end reads the day only while one is.
let loaders = 0;

/** A live runtime frame from any thread. A bot's turn that has ended may have saved deals, so the day is read again. */
export function noteDealsTurnEvent(event: Pick<RuntimeEvent, "type">): void {
  if (loaders === 0) return;
  if (event.type === "turn.completed" || event.type === "cap.exhausted" || event.type === "session.exited") refreshBoth({ fresh: true });
}

onRuntimeEvent(noteDealsTurnEvent);

/** Changes when a bot starts or stops waiting on the person in one of its conversations. */
export function waitingVersion(bots: ReadonlyArray<{ id: string; activity?: string; tasks?: ReadonlyArray<{ activity?: string }> }>): string {
  const waits = (one: { activity?: string }) => one.activity === "waiting-on-you";
  return bots.map((bot) => `${bot.id}:${Number(waits(bot))}:${(bot.tasks ?? []).filter(waits).length}`).join();
}

/** Keeps the day current while the app is open: on mount, every DEALS_TODAY_POLL_MS, when the window gets focus, when
 * the Today page comes into view (`todayShown` turning true), when a bot's turn ends, and when one starts or stops
 * waiting on the person (`waiting`, from waitingVersion). */
export function useDealsTodayLoader(enabled: boolean, todayShown: boolean, waiting = ""): void {
  useEffect(() => {
    if (!enabled) return;
    loaders++;
    refreshBoth();
    const timer = setInterval(() => refreshBoth(), DEALS_TODAY_POLL_MS);
    const again = () => refreshBoth();
    window.addEventListener("focus", again);
    return () => {
      loaders--;
      clearInterval(timer);
      window.removeEventListener("focus", again);
    };
  }, [enabled]);
  // Only the Today page coming into view reads here; a page showing from the start is the mount read's.
  const wasShown = useRef(todayShown);
  useEffect(() => {
    const opened = todayShown && !wasShown.current;
    wasShown.current = todayShown;
    if (enabled && opened) refreshBoth({ fresh: true });
  }, [enabled, todayShown]);
  const lastWaiting = useRef(waiting);
  useEffect(() => {
    const changed = waiting !== lastWaiting.current;
    lastWaiting.current = waiting;
    if (enabled && changed) void team.refresh({ fresh: true });
  }, [enabled, waiting]);
}
