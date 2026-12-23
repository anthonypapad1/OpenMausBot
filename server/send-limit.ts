// How many people and changes each bot has reached today without asking, under "Up to a number a day"
// (server/outbound-hold.ts). Security: every step reads the file, adds and writes it back with nothing in between, so turns
// running at once can never share the last one; and whatever can't be read, trusted or saved asks the person instead.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { OutboundPolicy, SendsToday } from "../shared/outbound.ts";
import { writeFileAtomic } from "./atomic.ts";
import { localDay } from "./deals/store.ts";
import { zoneNow } from "./time-zone.ts";

export const SENDS_FILE = "sends-today.json";

/** `used` null: the count for this day was lost, so the bot asks until the next one. */
interface DayCount { day: string; used: number | null }
type Counts = Record<string, DayCount>;

const isCount = (value: unknown): value is DayCount => {
  const row = value as DayCount | null;
  return typeof row === "object" && row !== null && typeof row.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.day)
    && (row.used === null || (Number.isSafeInteger(row.used) && row.used >= 0));
};

const freely = (rule: OutboundPolicy | undefined) => rule?.policy === "allow" ? Infinity : rule?.policy === "limit" ? rule.perDay : 0;
/** Would this change let a bot send more without asking than it may now? */
export const sendsMoreFreely = (before: OutboundPolicy | undefined, after: OutboundPolicy | undefined): boolean => freely(after) > freely(before);

export type SendTaken = { ok: true; used: number } | { ok: false; why: "reached" | "short" | "unreadable" };

export function createSendLimit(dataDir: string, options: { now?: () => number; timeZone?: () => string } = {}) {
  const now = options.now ?? Date.now;
  const timeZone = options.timeZone ?? zoneNow;
  const file = join(dataDir, SENDS_FILE);
  const today = () => localDay(now(), timeZone());

  /** Throws when the file is there and can't be read. One that is no longer a list of counts reads as empty: each bot in
   * it has then lost its count (see `counted`). */
  function read(): Counts {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
    try {
      const saved = JSON.parse(text) as { bots?: unknown } | null;
      if (saved?.bots && typeof saved.bots === "object") return Object.fromEntries(Object.entries(saved.bots).filter(([, row]) => isCount(row)));
    } catch {}
    console.warn(`daily sending limit: ${file} could not be read, so every bot with a limit asks for the rest of the day`);
    return {};
  }

  function save(counts: Counts): void {
    mkdirSync(dataDir, { recursive: true });
    writeFileAtomic(file, `${JSON.stringify({ version: 1, bots: counts })}\n`, { mode: 0o600 });
  }

  /** Days only move forward: a clock or a time zone set back carries on with the later day's count. A bot with a limit and
   * no count has lost it. */
  function counted(counts: Counts, botId: string, day: string): DayCount {
    const row = Object.hasOwn(counts, botId) ? counts[botId]! : undefined;
    if (!row) return { day, used: null };
    return row.day < day ? { day, used: 0 } : row;
  }

  return {
    /** The person chose or changed the limit. Only they can start a count that was lost, or bring one from a later date
     * back to today; what today already counts stays. */
    chosen(botId: string): void {
      const counts = read();
      const day = today();
      const row = Object.hasOwn(counts, botId) ? counts[botId]! : undefined;
      counts[botId] = !row || row.day < day ? { day, used: 0 } : { day, used: row.used ?? 0 };
      save(counts);
    },
    /** Counts `count` before the send goes out, or leaves the count alone and says why it can't. */
    take(botId: string, count: number, perDay: number): SendTaken {
      if (!Number.isSafeInteger(count) || count < 1) return { ok: false, why: "unreadable" };
      try {
        const counts = read();
        const row = counted(counts, botId, today());
        const used = row.used;
        const fits = used !== null && used + count <= perDay;
        if (fits || counts[botId] !== row) {
          counts[botId] = fits ? { day: row.day, used: used + count } : row;
          save(counts);
        }
        if (fits) return { ok: true, used: used + count };
        return { ok: false, why: used === null ? "unreadable" : used >= perDay ? "reached" : "short" };
      } catch (error) {
        console.warn(`daily sending limit: today's count could not be read or saved: ${error instanceof Error ? error.message : String(error)}`);
        return { ok: false, why: "unreadable" };
      }
    },
    today(botId: string): SendsToday {
      try {
        const day = today();
        const row = counted(read(), botId, day);
        return { used: row.used, ...(row.day > day ? { clockBehind: true as const } : {}) };
      } catch {
        return { used: null };
      }
    },
  };
}

export type SendLimit = ReturnType<typeof createSendLimit>;
