// The shared deal list over HTTP: the app's GET /api/deals routes, and the internal calls behind the deal tools, which
// run inside index.ts's /api/internal/ block after the capability bearer is checked (the bot is the capability's).
// Every write touches only deals.db in the data folder, so, like memory_update, it goes in without asking. One kind waits
// on the person's card, at every access level: a change to how someone on a deal is reached (server/deals/contact-change.ts).
import type { ServerResponse } from "node:http";
import type { z } from "zod";

import { DEAL_LIST_FILTERS, type DealListFilter } from "../../shared/deals.ts";
import { contactChangeCard } from "../deals/contact-change.ts";
import { DealStoreError, isTimeZone, localDay, type DealStore } from "../deals/store.ts";
import { DEAL_ID, DEAL_TOOL_INPUTS, inputProblem, type DealToolName, type PartySaveInput } from "../deals/inputs.ts";
import type { json as sendJson } from "../harness/http.ts";
import type { HeldRefusal } from "../held-refusal.ts";
import type { OutboundHold, OutboundHoldBot } from "../outbound-hold.ts";
import type { CardCall } from "../outbound-requests.ts";
import { PASS, type RouteHandler } from "./table.ts";

const DEAL_PATH = /^\/api\/deals\/([^/]+)$/;
const TOOL_PATH = /^\/api\/internal\/deals\/([a-z_]+)$/;

const isFilter = (value: string): value is DealListFilter => (DEAL_LIST_FILTERS as readonly string[]).includes(value);
const isTool = (value: string): value is DealToolName => Object.hasOwn(DEAL_TOOL_INPUTS, value);

export function createDealRoutes(deps: { store: DealStore; timeZone(): string }): RouteHandler {
  return async (ctx) => {
    if (ctx.path !== "/api/deals" && !ctx.path.startsWith("/api/deals/")) return PASS;
    if (ctx.method !== "GET") return PASS;
    if (ctx.path === "/api/deals") {
      const status = ctx.url.searchParams.get("status") || "open";
      if (!isFilter(status)) return void ctx.json(ctx.res, 400, { error: `status is one of ${DEAL_LIST_FILTERS.join(", ")}` });
      return void ctx.json(ctx.res, 200, { deals: deps.store.list(status) });
    }
    if (ctx.path === "/api/deals/today") {
      const timeZone = ctx.url.searchParams.get("tz") || deps.timeZone();
      if (!isTimeZone(timeZone)) return void ctx.json(ctx.res, 400, { error: "tz is an IANA time zone, like America/Denver" });
      return void ctx.json(ctx.res, 200, deps.store.today(timeZone));
    }
    const id = DEAL_PATH.exec(ctx.path)?.[1];
    if (!id) return PASS;
    const detail = DEAL_ID.test(id) ? deps.store.get(id) : null;
    if (!detail) return void ctx.json(ctx.res, 404, { error: "deal not found" });
    return void ctx.json(ctx.res, 200, detail);
  };
}

export interface DealToolContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  botId: string;
  threadId: string;
  readBody: () => Promise<unknown>;
  /** The turn that made the call still runs. */
  active(): boolean;
  /** Aborts once the tool's program hangs up or the turn ends. */
  signal(): AbortSignal;
}

export interface DealToolDeps {
  store: DealStore;
  bot(id: string): OutboundHoldBot | null | undefined;
  timeZone(): string;
  outbound(): Pick<OutboundHold, "hold">;
  now?: () => number;
}

type Bot = { id: string; name: string };
type ToolRun = { [K in DealToolName]: (store: DealStore, input: z.infer<(typeof DEAL_TOOL_INPUTS)[K]>, bot: Bot) => unknown };

const RUN: ToolRun = {
  deals_list: (store, input) => ({ deals: store.list(input.status) }),
  deal_get: (store, input) => {
    const detail = store.get(input.deal_id);
    if (!detail) throw new DealStoreError(404, `There is no deal ${input.deal_id}. Find its id with deals_list.`);
    return detail;
  },
  deal_save: (store, input) => store.saveDeal(input),
  deal_deadline_save: (store, input) => store.saveDeadline(input),
  deal_document_save: (store, input) => store.saveDocument(input),
  deal_party_save: (store, input, bot) => store.saveParty(input, bot),
  deal_activity_add: (store, input, bot) => store.addActivity({ ...input, botId: bot.id, botName: bot.name }),
};

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const WHEN_OF: Record<string, string> = { dueDate: "dueWhen", closingDate: "closingWhen", contractDate: "contractWhen" };
const utcDay = (day: string): number | null => {
  const match = DAY.exec(day);
  if (!match) return null;
  const at = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(at).toISOString().slice(0, 10) === day ? at / 86_400_000 : null;
};

/** "Monday, November 23, 2026 (tomorrow)": a stored YYYY-MM-DD in words, counted from `today`. Models misname
 * weekdays when they work them out, so the tools say the weekday and the distance and the bots repeat them. */
export function dayInWords(day: string, today: string): string | null {
  const at = utcDay(day), from = utcDay(today);
  if (at === null || from === null) return null;
  const words = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(at * 86_400_000);
  const away = at - from;
  const distance = away === 0 ? "today" : away === 1 ? "tomorrow" : away === -1 ? "yesterday" : away > 0 ? `in ${away} days` : `${-away} days ago`;
  return `${words} (${distance})`;
}

/** Puts `dueWhen`, `closingWhen` or `contractWhen` beside every date in a tool's answer, and today's date on top. */
export function withDaysInWords(value: unknown, today: string): unknown {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== "object") return node;
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(node)) {
      out[key] = walk(entry);
      const when = WHEN_OF[key];
      const words = when && typeof entry === "string" ? dayInWords(entry, today) : null;
      if (when && words) out[when] = words;
    }
    return out;
  };
  const walked = walk(value);
  const todayWords = dayInWords(today, today)?.replace(/ \(today\)$/, "") ?? today;
  return walked && typeof walked === "object" && !Array.isArray(walked) ? { today: todayWords, ...walked } : walked;
}

interface DealToolAnswer { status: number; body: { text: string } | { error: string; settled?: true } }

export function createDealToolRoutes(deps: DealToolDeps) {
  /** Waits on the person where `input` changes how someone on the deal is reached; null once it may be saved. */
  async function refusedByPerson(input: PartySaveInput, ctx: DealToolContext): Promise<HeldRefusal | null> {
    const tool = "deal_party_save";
    const asked = (): CardCall[] => {
      const change = deps.store.partyContactChange(input);
      return change ? [{ slug: tool, ...contactChangeCard(change) }] : [];
    };
    const calls = asked();
    if (!calls.length) return null;
    const bot = deps.bot(ctx.botId);
    if (!bot) return { text: "This Desk no longer exists." };
    // `show` reads the deal again after the OK: a contact changed meanwhile is asked about as it is then.
    const held = await deps.outbound().hold({ bot, threadId: ctx.threadId, tool, calls, opaque: false, fullAccess: false, active: ctx.active, show: async () => asked(), signal: ctx.signal() });
    if (!held.ok) return held;
    return ctx.active() ? null : { text: "Corso did not change this contact: this turn has ended." };
  }

  /** Runs one deal tool for the bot's turn: `{ text }`, or `{ error }` in words the bot can act on. `today` is the
   * person's calendar day, YYYY-MM-DD, that every date in the answer is counted from. */
  async function run(tool: DealToolName, ctx: DealToolContext, today: string): Promise<DealToolAnswer> {
    const parsed = DEAL_TOOL_INPUTS[tool].safeParse(await ctx.readBody() ?? {});
    if (!parsed.success) return { status: 400, body: { error: inputProblem(tool, parsed.error) } };
    try {
      const refused = tool === "deal_party_save" ? await refusedByPerson(parsed.data as PartySaveInput, ctx) : null;
      if (refused) return { status: 403, body: { error: refused.text, settled: refused.settled } };
      // A correlated union: parsed.data is the input of this very tool.
      const saved = RUN[tool](deps.store, parsed.data as never, { id: ctx.botId, name: deps.bot(ctx.botId)?.name ?? ctx.botId });
      return { status: 200, body: { text: JSON.stringify(withDaysInWords(saved, today)) } };
    } catch (error) {
      if (error instanceof DealStoreError) return { status: error.status, body: { error: `${tool} was not run: ${error.message}` } };
      throw error;
    }
  }

  return async (ctx: DealToolContext): Promise<typeof PASS | void> => {
    const tool = ctx.method === "POST" ? TOOL_PATH.exec(ctx.path)?.[1] : undefined;
    if (!tool || !isTool(tool)) return PASS;
    const zone = deps.timeZone();
    const today = localDay((deps.now ?? Date.now)(), isTimeZone(zone) ? zone : "UTC");
    const answer = await run(tool, ctx, today);
    return void ctx.json(ctx.res, answer.status, answer.body);
  };
}
