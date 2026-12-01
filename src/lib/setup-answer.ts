import { intlLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { api } from "@/state/api";
import { ANSWER_GROUPS, type AnswerDeal, type AnswerGroup, type AnswerItem, type AnswerRoutine, type AnswerSaved, type AnswerWatch, type OnlineAi } from "../../shared/setup-answer";

export interface SetupAnswerClient {
  save(input: { text: string; ai: OnlineAi | null; keep: string[] }): Promise<AnswerSaved>;
  watch(method: "POST" | "GET" | "DELETE"): Promise<AnswerWatch>;
}

export const setupAnswerApi: SetupAnswerClient = {
  save: (input) => api<AnswerSaved>("/api/setup-import/answer", { method: "POST", body: JSON.stringify(input), timeoutMs: 60_000 }),
  watch: (method) => api<AnswerWatch>("/api/setup-import/answer/watch", { method, timeoutMs: 10_000, ...(method === "POST" ? { body: "{}" } : {}) }),
};

const day = (date: string) => new Intl.DateTimeFormat(intlLocale(), { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(Date.parse(`${date}T00:00:00Z`));
const clock = (time: string) => new Intl.DateTimeFormat(intlLocale(), { timeZone: "UTC", hour: "numeric", minute: "2-digit" }).format(Date.parse(`2026-01-01T${time}:00Z`));
const list = (parts: string[]) => new Intl.ListFormat(intlLocale(), { style: "long", type: "conjunction" }).format(parts);
/** 2026-01-04 was a Sunday. */
const weekday = (index: number) => new Intl.DateTimeFormat(intlLocale(), { timeZone: "UTC", weekday: "long" }).format(Date.UTC(2026, 0, 4 + index));

export function dealLines(deal: AnswerDeal): string[] {
  const facts = [
    deal.side ? t(`moveIn.answer.deal.${deal.side}`) : null,
    t(deal.status === "under_contract" ? "moveIn.answer.deal.underContract" : "moveIn.answer.deal.preContract"),
    deal.price === undefined ? null : new Intl.NumberFormat(intlLocale(), { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(deal.price),
    deal.contractDate ? t("moveIn.answer.deal.contract", { date: day(deal.contractDate) }) : null,
    deal.closingDate ? t("moveIn.answer.deal.closing", { date: day(deal.closingDate) }) : null,
  ].filter((fact) => fact !== null);
  return [
    facts.join(" · "),
    ...deal.deadlines.map((one) => `${one.label} · ${day(one.date)}${one.time ? ` · ${clock(one.time)}` : ""}`),
    ...deal.notes,
    ...deal.unread.map((line) => t("moveIn.answer.deal.unread", { line })),
  ];
}

export function whenLine(routine: AnswerRoutine): string {
  const { when } = routine, time = clock(when.time);
  const line = "monthDay" in when ? t("moveIn.answer.when.monthly", { day: when.monthDay, time })
    : when.weekdays.length === 7 ? t("moveIn.answer.when.daily", { time })
      : t("moveIn.answer.when.days", { days: list(when.weekdays.map(weekday)), time });
  return routine.timeGuessed ? t("moveIn.answer.when.guessed", { when: line }) : line;
}

/** Every item as the preview shows it: one line, and what else there is to read before ticking it. */
export function itemLines(item: AnswerItem): { title: string; lines: string[] } {
  switch (item.group) {
    case "about": return { title: item.text, lines: [] };
    case "notes": return { title: item.text, lines: [] };
    case "templates": return { title: item.name, lines: item.text.split("\n") };
    case "deals": return { title: item.deal.address, lines: dealLines(item.deal) };
    case "routines": return { title: item.routine.name, lines: [whenLine(item.routine), item.routine.task] };
  }
}

const counted = (group: AnswerGroup, count: number) =>
  t((count === 1 ? `moveIn.answer.count.${group}One` : `moveIn.answer.count.${group}`) as LocaleKey, { count });

export function savedLines(saved: AnswerSaved): string[] {
  const parts = ANSWER_GROUPS.filter((group) => saved.saved[group] > 0).map((group) => counted(group, saved.saved[group]));
  const names = saved.failed.map((name) => ((ANSWER_GROUPS as readonly string[]).includes(name) ? t(`moveIn.answer.group.${name}` as LocaleKey) : name));
  return [
    parts.length ? t("moveIn.answer.savedList", { list: list(parts) }) : saved.already && !names.length ? t("moveIn.answer.savedNothing") : "",
    parts.length && saved.already ? t("moveIn.answer.savedAlready", { count: saved.already }) : "",
    names.length ? t("moveIn.answer.savedFailed", { names: list([...new Set(names)]) }) : "",
  ].filter(Boolean);
}
