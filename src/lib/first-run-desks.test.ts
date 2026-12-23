import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BotCreationDraft } from "./bot-creation-draft";
import { EMPTY_INTAKE, type IntakeAnswers } from "./corso-intake";
import { COMMERCIAL_DESKS } from "./desks/path-desks";

const f = vi.hoisted(() => ({
  drafts: [] as BotCreationDraft[], bots: [] as string[], announced: [] as Array<{ id: string; options: unknown }>,
  /** What making this bot meets: an error, NEVER for no answer at all, or null to be made. */
  refuse: (_name: string): unknown => null,
  NEVER: Symbol("never"),
}));
vi.mock("./create-configured-bot", () => ({
  createConfiguredBot: vi.fn(async (draft: BotCreationDraft) => {
    const refusal = f.refuse(draft.bot.name);
    if (refusal === f.NEVER) return new Promise(() => {});
    if (refusal) throw refusal;
    f.drafts.push(draft);
    f.bots.push(draft.bot.name);
    return { bot: { id: `bot-${f.drafts.length}`, name: draft.bot.name }, warnings: [] };
  }),
}));
vi.mock("./new-bot", async (original) => ({
  ...(await original<typeof import("./new-bot")>()),
  announceNewBot: (_dispatch: unknown, bot: { id: string }, _warnings: unknown, options: unknown) => { f.announced.push({ id: bot.id, options }); },
}));
const { createFirstRunDesks, finishFirstRunDesks } = await import("./first-run-desks");
const { readDesksOwed } = await import("./welcome-draft");

const COMMERCIAL: IntakeAnswers = { ...EMPTY_INTAKE, path: "commercial" };
const defaults = {
  defaults: { profile: { modelSelection: { instanceId: "", model: "" }, approvalMode: "auto", computer: "local" }, memory: { "MEMORY.md": "- Mine" }, skills: [], routines: [] },
  modelSelection: { instanceId: "claude", model: "opus" },
  suggestedName: "Bot",
};
const request = vi.fn(async (path: string) => (path === "/api/bot-defaults" ? structuredClone(defaults) : { bots: f.bots.map((name) => ({ name })) })) as never;
const waits: number[] = [];
const wait = async (ms: number) => { waits.push(ms); };
const settling = new Error("this provider account is being updated");
const names = () => f.drafts.map((draft) => draft.bot.name);

beforeEach(() => {
  Object.assign(f, { drafts: [], bots: ["Corso"], announced: [], refuse: () => null });
  waits.length = 0;
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value), removeItem: (key: string) => void saved.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("the first run's Desks", () => {
  it("makes each Desk from the New Desk defaults, on Ask, without leaving the chat", async () => {
    const dispatch = vi.fn();
    expect(await createFirstRunDesks(COMMERCIAL, dispatch, request, wait)).toEqual(["bot-1", "bot-2", "bot-3", "bot-4"]);
    expect(names()).toEqual(["Deal Desk", "Lease Desk", "Marketing Desk", "Inbox Desk"]);
    const lease = f.drafts[1]!;
    expect(lease.bot.soul).toBe(COMMERCIAL_DESKS[1]!.soul);
    expect(lease.bot.approvalMode, "auto here needs the person's own OK").toBe("ask");
    expect(lease.bot.modelSelection).toEqual({ instanceId: "claude", model: "opus" });
    expect(lease.template.skills.map((skill) => skill.name)).toEqual(["lease-abstract", "deal-emails"]);
    expect(lease.template.memory["MEMORY.md"]).toContain("- Mine");
    expect(f.announced[0]!.options).toMatchObject({ preserveSelection: true, source: "template", role: "commercial-deal-desk" });
    expect(dispatch).not.toHaveBeenCalled();
    expect(waits, "all came at once").toEqual([]);
    expect(readDesksOwed()).toBeNull();
  });

  it("holds Corso's count of the person's bots until each Desk has been tried once", async () => {
    const { botCountSettled } = await import("./default-bot");
    let settled: number | null = null;
    f.refuse = (name) => (name === "Lease Desk" ? settling : null);
    const making = createFirstRunDesks(COMMERCIAL, vi.fn(), request, wait);
    void botCountSettled().then(() => { settled = f.drafts.length; });
    await Promise.resolve();
    expect(settled).toBeNull();
    await making;
    expect(settled, "the three that came, without waiting on the fourth").toBe(3);
  });

  it("lists the new Desks in the path's order, though each joins at the top", async () => {
    const ordered = vi.fn(async (path: string, init?: { body?: string }) => path === "/api/bots/order" ? init : (request as (path: string) => unknown)(path)) as never;
    await createFirstRunDesks(COMMERCIAL, vi.fn(), ordered, wait);
    const put = (ordered as ReturnType<typeof vi.fn>).mock.calls.find(([path]) => path === "/api/bots/order");
    expect(JSON.parse(put![1].body)).toEqual({ botIds: ["bot-1", "bot-2", "bot-3", "bot-4"] });
  });

  it("leaves a Desk the person already has", async () => {
    f.bots = ["deal desk", "Inbox Desk"];
    await createFirstRunDesks(COMMERCIAL, vi.fn(), request, wait);
    expect(names()).toEqual(["Lease Desk", "Marketing Desk"]);
    f.bots = ["My Move Desk"];
    expect(await createFirstRunDesks({ ...EMPTY_INTAKE, path: "consumer" }, vi.fn(), request, wait)).toEqual([]);
  });

  it("makes the other Desks when one fails, and tries that one again shortly", async () => {
    const dispatch = vi.fn();
    let refusals = 2;
    f.refuse = (name) => (name === "Deal Desk" && refusals-- > 0 ? settling : null);
    expect(await createFirstRunDesks(COMMERCIAL, dispatch, request, wait)).toHaveLength(4);
    expect(names()).toEqual(["Lease Desk", "Marketing Desk", "Inbox Desk", "Deal Desk"]);
    expect(waits).toEqual([3_000, 12_000]);
    expect(dispatch, "nothing to tell the person").not.toHaveBeenCalled();
    expect(readDesksOwed()).toBeNull();
  });

  it("never makes a second one of a Desk whose answer was lost on its way", async () => {
    f.refuse = (name) => { if (name !== "Deal Desk" || f.bots.includes(name)) return null; f.bots.push(name); return new Error("network"); };
    await createFirstRunDesks(COMMERCIAL, vi.fn(), request, wait);
    expect(f.bots.filter((name) => name === "Deal Desk")).toHaveLength(1);
    expect(names()).not.toContain("Deal Desk");
  });

  it("says which Desks are still to come, and makes just those the next time the app opens", async () => {
    const dispatch = vi.fn();
    f.refuse = (name) => (["Lease Desk", "Inbox Desk"].includes(name) ? settling : null);
    await createFirstRunDesks(COMMERCIAL, dispatch, request, wait);
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: "error", message: "Couldn't add Lease Desk and Inbox Desk yet (this provider account is being updated). Corso tries again the next time you open it." });
    expect(readDesksOwed()).toMatchObject({ answers: { path: "commercial" }, ids: ["lease-desk", "inbox-desk"].map((id) => expect.stringContaining(id)), runs: 1 });

    f.refuse = () => null;
    f.bots = f.bots.filter((name) => name !== "Marketing Desk"); // deleted since: theirs to leave out
    expect(await finishFirstRunDesks(dispatch, request, wait)).toHaveLength(2);
    expect(names()).toEqual(["Deal Desk", "Marketing Desk", "Lease Desk", "Inbox Desk"]);
    expect(await finishFirstRunDesks(dispatch, request, wait), "none left").toEqual([]);
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it("picks up where the app was closed halfway", async () => {
    const closed = new Promise<void>((resolve) => { f.refuse = (name) => { if (name !== "Marketing Desk") return null; resolve(); return f.NEVER; }; });
    void createFirstRunDesks(COMMERCIAL, vi.fn(), request, wait);
    await closed;
    // Opened again.
    f.refuse = () => null;
    vi.resetModules();
    const fresh = await import("./first-run-desks");
    expect(await fresh.finishFirstRunDesks(vi.fn(), request, wait)).toHaveLength(2);
    expect(names()).toEqual(["Deal Desk", "Lease Desk", "Marketing Desk", "Inbox Desk"]);
  });

  it("gives up after the third time, and says so", async () => {
    const dispatch = vi.fn();
    f.refuse = (name) => (name === "Lease Desk" ? new Error("no AI") : null);
    vi.resetModules();
    const fresh = await import("./first-run-desks");
    await fresh.createFirstRunDesks(COMMERCIAL, dispatch, request, wait);
    await fresh.finishFirstRunDesks(dispatch, request, wait);
    await fresh.finishFirstRunDesks(dispatch, request, wait);
    expect(dispatch.mock.calls.map(([action]) => action.message)).toEqual([
      expect.stringContaining("tries again the next time"), expect.stringContaining("tries again the next time"), "Couldn't add Lease Desk: no AI",
    ]);
    expect(readDesksOwed()).toBeNull();
    expect(await fresh.finishFirstRunDesks(dispatch, request, wait)).toEqual([]);
  });

  it("stops quietly at the plan's bot limit", async () => {
    const dispatch = vi.fn();
    const { BOT_LIMIT_CODE } = await import("../../shared/bot-limit");
    f.refuse = (name) => (name === "Deal Desk" ? null : { body: { code: BOT_LIMIT_CODE } });
    vi.resetModules();
    const fresh = await import("./first-run-desks");
    expect(await fresh.createFirstRunDesks(COMMERCIAL, dispatch, request, wait)).toEqual(["bot-1"]);
    expect(dispatch).not.toHaveBeenCalled();
    expect(readDesksOwed()).toBeNull();
  });

  it("still makes them where this browser keeps nothing", async () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } });
    vi.resetModules();
    const fresh = await import("./first-run-desks");
    expect(await fresh.createFirstRunDesks(COMMERCIAL, vi.fn(), request, wait)).toHaveLength(4);
    expect(await fresh.finishFirstRunDesks(vi.fn(), request, wait)).toEqual([]);
  });
});
