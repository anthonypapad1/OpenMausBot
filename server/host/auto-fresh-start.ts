// A bot's main chat starting fresh by itself (shared/fresh-start.ts), on the same divider as the Start fresh button
// (server/fresh-start.ts). It is looked at every minute, which also catches a computer that slept through the time, and
// again as the person's message arrives, before that message is added, so their first words are always on the new side.
// Only the main chat: a room is one conversation several bots and people share, so no one bot's setting may cut it.
import type { FreshStart } from "../../shared/fresh-start.ts";
import { addDays, localClock, localDay } from "../deals/store.ts";
import { isContextMessage } from "../delta-context.ts";
import { sinceFreshStart, startFresh } from "../fresh-start.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import { zoneNow } from "../time-zone.ts";

const HOUR_MS = 3_600_000;
const IDLE_MS = { idle6: 6 * HOUR_MS, idle24: 24 * HOUR_MS } as const;
const MORNING = "04:00";
/** A chat still going at the morning's time is left to finish: this long with nothing new. */
const SETTLED_MS = 30 * 60_000;
const SWEEP_MS = 60_000;

/** The day whose morning a moment belongs to: until 4 am it is still the day before. By the wall clock, so a day the
 * clocks change on has its 4 am too. */
function morningOf(at: number, timeZone: string): string {
  const day = localDay(at, timeZone);
  return localClock(at, timeZone) < MORNING ? addDays(day, -1) : day;
}

const saidAt = (message: Message) => message.turnCompletedAt ?? message.at;
const writtenByPerson = (message: Message) => message.role === "user" && message.kind === "text" && !message.peerAsk;

/** The message a fresh start goes after now, or null when none is due. `messages`: what a provider would still read, so
 * everything since the last fresh start. Nothing to carry is nothing to clear, and a clock behind the newest message says
 * nothing about time. */
export function freshStartAfter(choice: FreshStart, messages: readonly Message[], now: number, timeZone: string): Message | null {
  const context = messages.filter(isContextMessage);
  if (!context.length) return null;
  const quiet = now - Math.max(...context.map(saidAt));
  if (quiet < 0) return null;
  const newest = messages.at(-1)!;
  if (choice !== "morning") return quiet >= IDLE_MS[choice] ? newest : null;
  const today = morningOf(now, timeZone);
  const before = (message: Message) => morningOf(saidAt(message), timeZone) < today;
  if (context.every(before)) return newest;
  // Something was said since 4 am. Once the person has said it, their day has begun with the old chat in it. What only
  // the bot said, a morning report on a computer that woke late, stays on the new side.
  if (quiet < SETTLED_MS || !context.some(before) || context.some((message) => writtenByPerson(message) && !before(message))) return null;
  return messages.findLast((message) => before(message)) ?? null;
}

/** A card still waiting for the person: what it asks about is on the old side of a fresh start. */
export function waitsOnPerson(messages: readonly Message[]): boolean {
  return messages.some(({ card }) => card?.requestId !== undefined && !card.answered && !card.dismissed && !card.expired && !card.stopped);
}

export interface AutoFreshStartDeps {
  store: Pick<Store, "bots" | "bot" | "activePath" | "insertMessageAfter" | "patchTask" | "taskByThread">;
  mainThread(botId: string): string | undefined;
  /** This bot can't be changed here now: it moved or stands in for one elsewhere, or a move or a backup holds the data. */
  held(bot: BotRecord): boolean;
  /** A turn runs or is starting for this bot, here or in a room, or one of its routines is running. */
  working(botId: string, threadId: string): boolean;
  /** Something will carry this conversation on by itself: a queued message, a teammate's answer, a wait, a goal, a sign-in. */
  carriesOn(botId: string, threadId: string): boolean;
  now?(): number;
  timeZone?(): string;
}

export function createAutoFreshStart(deps: AutoFreshStartDeps) {
  const { store } = deps;
  /** Nothing in here waits, so no turn can begin between the look and the divider. */
  function check(botId: string, threadId = deps.mainThread(botId)): Message | null {
    const bot = store.bot(botId);
    if (!bot?.freshStart || !threadId || threadId !== deps.mainThread(botId)) return null;
    if (deps.held(bot) || deps.working(botId, threadId) || deps.carriesOn(botId, threadId)) return null;
    const messages = sinceFreshStart(store.activePath(threadId));
    const after = freshStartAfter(bot.freshStart, messages, (deps.now ?? Date.now)(), (deps.timeZone ?? zoneNow)());
    return after && !waitsOnPerson(messages) ? startFresh(store, botId, threadId, { by: "harness", after: after.id }) : null;
  }
  return {
    check,
    start(): void {
      setInterval(() => {
        for (const bot of store.bots) {
          try {
            check(bot.id);
          } catch (error) {
            console.warn(`fresh start for ${bot.id}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }, SWEEP_MS).unref();
    },
  };
}
