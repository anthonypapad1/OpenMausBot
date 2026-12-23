import type { DealActivityItem, DealComingUp, DealTimelineStop, DealToday, DealTodayDeal, DealTodayView } from "../../shared/deals";
import type { NeedsYouItem, TodayLine, TodayReport } from "../../shared/today";
import type { LocaleKey } from "@/locales";

export const DESKS = ["Deal Desk", "Listing Desk", "Inbox Desk", "Compliance Desk", "Marketing Desk"] as const;
export type Desk = (typeof DESKS)[number];

export type Greeting = "today.greeting.morning" | "today.greeting.afternoon" | "today.greeting.evening";

/** Morning from 5 to noon, afternoon until 5 pm, evening through the night. */
export function greetingFor(hour: number): Greeting {
  if (hour >= 5 && hour < 12) return "today.greeting.morning";
  if (hour >= 12 && hour < 17) return "today.greeting.afternoon";
  return "today.greeting.evening";
}

/** The hour (0–23) it is at `now` in `timeZone`, or on this computer's clock when the zone is unknown here. */
export function hourIn(timeZone: string | undefined, now: number): number {
  try {
    const hour = new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone }).format(now);
    return Number(hour) % 24;
  } catch {
    return new Date(now).getHours();
  }
}

export function headlineKey(count: number): LocaleKey {
  return count === 0 ? "today.headline.none" : count === 1 ? "today.headline.one" : "today.headline.other";
}

/** DD for Deal Desk; a name of one word gives its first two letters. */
export function deskInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const letters = words.length === 1 ? [...words[0]!].slice(0, 2) : words.slice(0, 2).map((word) => [...word][0]!);
  return letters.join("").toUpperCase();
}

export function deskOf(name: string): Desk | null {
  const wanted = name.trim().toLowerCase();
  return DESKS.find((desk) => desk.toLowerCase() === wanted) ?? null;
}

/** The bot whose name is the desk's, so a card can open its chat. Hidden bots don't answer. */
export function botForDesk<B extends { name: string; hidden?: boolean }>(bots: readonly B[], desk: string): B | undefined {
  const wanted = desk.trim().toLowerCase();
  return bots.find((bot) => !bot.hidden && bot.name.trim().toLowerCase() === wanted);
}

/** Whose a deadline is. A seller's deal before it goes under contract is a listing still being prepped, shown and
 * marketed, which is Listing Desk's work; once there's a contract, and on every buyer-side or both-sides deal, the
 * deadlines are the contract's and Deal Desk's. The deal list records no owner bot, so this is read from the deal. */
export function deskForDeadline(deal: Pick<DealTodayDeal, "side" | "dealStatus">): Desk {
  return deal.side === "seller" && deal.dealStatus === "pre_contract" ? "Listing Desk" : "Deal Desk";
}

export interface TodayCard {
  key: string;
  dealId: string;
  address: string;
  /** Who looks after it: deskForDeadline's desk for a deadline, Compliance Desk for a document waiting on a signature. */
  desk: Desk;
  /** Overdue or due today: drawn on the warning tint, with the one primary button. */
  urgent: boolean;
  title: string;
  state: "overdue" | "today" | "sign";
  /** The day a deadline falls on; null for a document. */
  date: string | null;
  tag: { key: LocaleKey; when: string };
}

const isDeadline = (item: DealToday): item is Extract<DealToday, { type: "deadline" }> => item.type === "deadline";

const rank = (item: DealToday) => (item.type === "deadline" ? (item.overdue ? 0 : 1) : 2);

/** Overdue deadlines (oldest first), then today's, then documents to sign: the server's order, kept if it ever drifts. */
export function todayCards(view: Pick<DealTodayView, "needsYou">, locale: string): TodayCard[] {
  const items = view.needsYou.map((item, index) => ({ item, index }));
  items.sort((a, b) => rank(a.item) - rank(b.item) || dueOrder(a.item, b.item) || a.index - b.index);
  return items.map(({ item }) => {
    if (isDeadline(item)) {
      const { deadline } = item;
      const time = deadline.dueTime ? clockTime(deadline.dueTime, locale) : "";
      const tag = item.overdue
        ? { key: "today.card.overdue" as const, when: [shortDate(deadline.dueDate, locale), time].filter(Boolean).join(", ") }
        : time ? { key: "today.card.dueTodayAt" as const, when: time } : { key: "today.card.dueToday" as const, when: "" };
      return { key: `deadline:${deadline.id}`, dealId: item.dealId, address: item.address, desk: deskForDeadline(item), urgent: true, state: item.overdue ? "overdue" : "today", date: deadline.dueDate, title: deadline.label, tag };
    }
    return { key: `document:${item.document.id}`, dealId: item.dealId, address: item.address, desk: "Compliance Desk", urgent: false, state: "sign", date: null, title: item.document.name, tag: { key: "today.card.needsSignature", when: "" } };
  });
}

function dueOrder(a: DealToday, b: DealToday): number {
  if (!isDeadline(a) || !isDeadline(b)) return 0;
  return a.deadline.dueDate.localeCompare(b.deadline.dueDate) || (a.deadline.dueTime ?? "99").localeCompare(b.deadline.dueTime ?? "99");
}

/** A deal's calendar day, "YYYY-MM-DD", as midnight UTC: formatting it in UTC shows that very day wherever the computer is. */
const dayInstant = (day: string) => {
  const [year, month, date] = day.split("-").map(Number);
  return Date.UTC(year!, month! - 1, date!);
};

export function longDate(day: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(dayInstant(day));
}

export function shortDate(day: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(dayInstant(day));
}

/** The weekday and day number a Coming up row shows in its date block. */
export function dayBlock(day: string, locale: string): { weekday: string; date: string } {
  const at = dayInstant(day);
  return {
    weekday: new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(at),
    date: new Intl.DateTimeFormat(locale, { day: "numeric", timeZone: "UTC" }).format(at),
  };
}

/** "17:00" as the person's locale says it: 5:00 PM, 17:00. */
export function clockTime(time: string, locale: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(Date.UTC(2000, 0, 1, hours, minutes));
}

export function comingUpTitle(row: DealComingUp, locale: string): string {
  return row.deadline.dueTime ? `${row.deadline.label} · ${clockTime(row.deadline.dueTime, locale)}` : row.deadline.label;
}

/** "1847 Larkspur Ln" of "1847 Larkspur Ln, Boulder, CO 80304": what a row narrower than the whole address shows. */
export const streetOf = (address: string): string => address.split(",")[0]!.trim() || address;

/** The activity panel shows whichever bot did the work. */
export const activityBot = (item: DealActivityItem): string => item.activity.botName || item.activity.botId;

/** The views the app opens on: Today, and a bot's chat. First-run screens show over either. */
export const isHomeView = (view: string): boolean => view === "today" || view === "chat";

const LINE_STOPS = 6;

/** The stops a line has room for: both ends, and the run of dates around where the deal stands now. */
export function lineStops(stops: readonly DealTimelineStop[], room = LINE_STOPS): DealTimelineStop[] {
  if (stops.length <= room) return [...stops];
  const inner = stops.slice(1, -1);
  const pressing = inner.findIndex((stop) => stop.state === "overdue" || stop.state === "today");
  const next = inner.findIndex((stop) => stop.state === "ahead");
  const at = pressing >= 0 ? pressing : next >= 0 ? next : inner.length;
  const from = Math.max(0, Math.min(at, inner.length - (room - 2)));
  return [stops[0]!, ...inner.slice(from, from + room - 2), stops[stops.length - 1]!];
}

/** "Nov 22", as a stop on a deal's line says its day. */
export function monthDay(day: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" }).format(dayInstant(day));
}

export type TeamNeed = Exclude<NeedsYouItem, { kind: "message" }>;

export const needBot = (item: TeamNeed): string => ("botId" in item ? item.botId : item.botIds[0] ?? "");

/** What the bots need from the person beyond their deals. A teammate's message is the Inbox's to show. */
export const teamNeeds = (report: Pick<TodayReport, "needsYou"> | null, bots: readonly { id: string }[]): TeamNeed[] =>
  (report?.needsYou ?? []).filter((item): item is TeamNeed => item.kind !== "message" && bots.some((bot) => bot.id === needBot(item)));

/** The report while no AI is connected: the page asks for one itself, so no bot asks for a sign-in as well. */
export const withoutSignIns = (report: TodayReport | null): TodayReport | null =>
  report && { ...report, needsYou: report.needsYou.filter((item) => item.kind !== "signed-out") };

/** The Today row's count and the page's headline: deadlines and documents, and what the bots need. */
export const todayCount = (deals: Pick<DealTodayView, "needsYou"> | null, report: Pick<TodayReport, "needsYou"> | null, bots: readonly { id: string }[]): number =>
  (deals?.needsYou.length ?? 0) + teamNeeds(report, bots).length;

/** A finished piece of work, not a reply in a chat: a routine, work nobody typed for, or work that left something made. */
const isWork = (line: TodayLine): boolean =>
  line.ok && Boolean(line.title) && (Boolean(line.routineId) || Object.keys(line.outcomes).length > 0 || (line.startedBy !== undefined && line.startedBy !== "person"));

export interface TeamRow<B> {
  bot: B;
  state: "waiting" | "working" | "idle";
  last: DoneItem | null;
  next: { name: string; at: number } | null;
}

interface TeamBot { id: string; name: string; hidden?: boolean; busy?: boolean; activity?: string }
interface TeamRoutine { botId?: string; name: string; enabled: boolean; nextRunAt?: number | null }

/** Every bot on the person's team in their own order: what it is doing, the last work it finished (`done`, newest first)
 * and its next routine. */
export function teamRows<B extends TeamBot>(bots: readonly B[], report: TodayReport | null, done: readonly DoneItem[], routines: readonly TeamRoutine[], now: number): TeamRow<B>[] {
  const asking = new Set(teamNeeds(report, bots).map(needBot));
  return bots.filter((bot) => !bot.hidden).map((bot) => {
    const next = routines
      .filter((routine) => routine.botId === bot.id && routine.enabled && (routine.nextRunAt ?? 0) > now)
      .sort((a, b) => a.nextRunAt! - b.nextRunAt!)[0];
    return {
      bot,
      state: asking.has(bot.id) || bot.activity === "waiting-on-you" ? "waiting" : bot.busy || bot.activity === "working" ? "working" : "idle",
      last: done.find((item) => item.botId === bot.id || item.botName.trim().toLowerCase() === bot.name.trim().toLowerCase()) ?? null,
      next: next ? { name: next.name, at: next.nextRunAt! } : null,
    };
  });
}

export interface DoneItem { id: string; at: number; botId: string; botName: string; text: string; place: string }

/** A deal note is written during the turn that did the work, so that turn's own line says the same thing. */
const SAME_WORK_MS = 5 * 60_000;

/** What the bots finished, newest first: notes on deals, and every other piece of work from the team's report. */
export function doneItems(activity: readonly DealActivityItem[], report: TodayReport | null, nameOf: (botId: string) => string | undefined): DoneItem[] {
  const notes = activity.map((item): DoneItem => ({ id: item.activity.id, at: item.activity.at, botId: item.activity.botId, botName: activityBot(item), text: item.activity.summary, place: streetOf(item.address) }));
  const work = (report?.lines ?? []).flatMap((line): DoneItem[] => {
    const botName = nameOf(line.botId);
    const noted = notes.some((note) => note.botId === line.botId && note.at <= line.at && line.at - note.at <= SAME_WORK_MS);
    return botName && isWork(line) && !noted ? [{ id: line.id, at: line.at, botId: line.botId, botName, text: line.title, place: "" }] : [];
  });
  return [...notes, ...work].sort((a, b) => b.at - a.at);
}

/** When a routine runs next: the time today, the weekday and time within a week, else the date. */
export function nextWhen(at: number, now: number, locale: string): string {
  const then = new Date(at), today = new Date(now);
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(then);
  if (then.toDateString() === today.toDateString()) return time;
  if (at - now < 6 * 24 * 60 * 60_000) return `${new Intl.DateTimeFormat(locale, { weekday: "short" }).format(then)} ${time}`;
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(then);
}
