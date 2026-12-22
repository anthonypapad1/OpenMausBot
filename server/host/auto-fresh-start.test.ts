import { afterEach, describe, expect, it, vi } from "vitest";

import type { FreshStart } from "../../shared/fresh-start.ts";
import { isFreshStart, sinceFreshStart } from "../fresh-start.ts";
import { Store, type Message } from "../store.ts";
import { createAutoFreshStart, freshStartAfter, waitsOnPerson, type AutoFreshStartDeps } from "./auto-fresh-start.ts";

const DENVER = "America/Denver";
const at = (time: string) => Date.parse(time);
let next = 0;
const said = (time: string, extra: Partial<Message> = {}): Message => ({ id: `m${++next}`, at: at(time), parentId: null, role: "user", kind: "text", text: "hello", ...extra });
const bot = { role: "bot" } as const;
const due = (choice: FreshStart, messages: Message[], now: string, zone = DENVER) => freshStartAfter(choice, messages, at(now), zone)?.id ?? null;

afterEach(() => vi.useRealTimers());

describe("when a fresh start is due", () => {
  it.each([["idle6", "2026-12-22T17:59:00-07:00", "2026-12-22T18:00:00-07:00"], ["idle24", "2026-12-23T11:59:00-07:00", "2026-12-23T12:00:00-07:00"]] as const)("%s counts from the newest message, whoever wrote it", (choice, early, late) => {
    const chat = [said("2026-12-22T11:00:00-07:00"), said("2026-12-22T12:00:00-07:00", bot)];
    expect(due(choice, chat, early)).toBeNull();
    expect(due(choice, chat, late)).toBe(chat[1]!.id);
  });

  it("is due at 4 am in the person's own zone, once, and not at midnight", () => {
    const chat = [said("2026-12-22T22:00:00-07:00"), said("2026-12-22T22:01:00-07:00", bot)];
    expect(due("morning", chat, "2026-12-23T00:30:00-07:00")).toBeNull();
    expect(due("morning", chat, "2026-12-23T03:59:59-07:00")).toBeNull();
    expect(due("morning", chat, "2026-12-23T04:00:00-07:00")).toBe(chat[1]!.id);
    expect(due("morning", chat, "2026-12-23T04:00:00-07:00", "Pacific/Honolulu")).toBeNull();
    expect(due("morning", [said("2026-12-23T08:00:00-07:00")], "2026-12-23T20:00:00-07:00"), "today's own chat").toBeNull();
  });

  it("is due just once after several mornings asleep", () => {
    const chat = [said("2026-12-18T17:00:00-07:00")];
    expect(due("morning", chat, "2026-12-22T09:30:00-07:00")).toBe(chat[0]!.id);
  });

  it.each([["the clocks go forward", "2026-03-07T22:00:00-07:00", "2026-03-08T03:59:00-06:00", "2026-03-08T04:00:00-06:00"],
    ["the clocks go back", "2026-10-31T22:00:00-06:00", "2026-11-01T03:59:00-07:00", "2026-11-01T04:00:00-07:00"]])("keeps to 4 am on the wall the night %s", (_what, last, early, late) => {
    const chat = [said(last)];
    expect(due("morning", chat, early)).toBeNull();
    expect(due("morning", chat, late)).toBe(chat[0]!.id);
  });

  it("leaves a chat the person is still in at 4 am until the next morning", () => {
    const chat = [said("2026-12-23T03:50:00-07:00"), said("2026-12-23T04:05:00-07:00")];
    expect(due("morning", chat, "2026-12-23T04:20:00-07:00")).toBeNull();
    expect(due("morning", chat, "2026-12-23T12:00:00-07:00")).toBeNull();
    expect(due("morning", chat, "2026-12-24T04:00:00-07:00")).toBe(chat[1]!.id);
  });

  it("goes before what only the bot said since 4 am, once it has gone quiet, so the morning report can be answered", () => {
    const night = said("2026-12-22T21:00:00-07:00");
    const report = said("2026-12-23T08:00:00-07:00", bot);
    expect(due("morning", [night, report], "2026-12-23T08:10:00-07:00")).toBeNull();
    expect(due("morning", [night, report], "2026-12-23T08:30:00-07:00")).toBe(night.id);
    expect(due("morning", [report], "2026-12-23T09:00:00-07:00"), "nothing older to leave behind").toBeNull();
  });

  it("has nothing to do in an empty chat, or on a clock that is behind the newest message", () => {
    expect(due("idle6", [], "2026-12-22T12:00:00-07:00")).toBeNull();
    expect(due("idle6", [said("2026-12-01T12:00:00-07:00", { kind: "activity", text: undefined, tool: { name: "x", ok: true } })], "2026-12-22T12:00:00-07:00")).toBeNull();
    for (const choice of ["morning", "idle6", "idle24"] as const) expect(due(choice, [said("2026-12-22T12:00:00-07:00")], "2026-12-20T12:00:00-07:00")).toBeNull();
  });
});

it("knows a card that still waits from one that is settled", () => {
  const card = (extra: object) => [said("2026-12-22T12:00:00-07:00", { ...bot, kind: "options", card: { title: "Send?", subtitle: "", options: ["Allow", "Deny"], requestId: "r1", ...extra } as Message["card"] })];
  expect(waitsOnPerson(card({}))).toBe(true);
  for (const settled of [{ answered: "allow" }, { dismissed: true }, { expired: true }, { stopped: true }, { requestId: undefined }]) expect(waitsOnPerson(card(settled))).toBe(false);
});

describe("the main chat", () => {
  const setup = (over: Partial<AutoFreshStartDeps> = {}) => {
    const store = new Store(() => ({ instanceId: "fixture", model: "fixture-model" }));
    const desk = store.createBot({ name: "Ava" }, { seedMessages: false });
    store.patchBot(desk.id, { freshStart: "idle6" });
    store.appendMessage(desk.threadId, { role: "user", kind: "text", text: "first", at: at("2026-12-22T08:00:00-07:00") });
    store.appendMessage(desk.threadId, { role: "bot", kind: "text", text: "second", at: at("2026-12-22T08:01:00-07:00") });
    store.patchTask(desk.id, desk.threadId, { resumeCursors: { claude: "old-session" } });
    const clock = { now: at("2026-12-22T18:00:00-07:00") };
    const auto = createAutoFreshStart({ store, mainThread: () => desk.threadId, held: () => false, working: () => false, carriesOn: () => false, now: () => clock.now, timeZone: () => DENVER, ...over });
    const dividers = () => store.activePath(desk.threadId).filter(isFreshStart);
    return { store, desk, auto, clock, dividers };
  };

  it("starts fresh once, keeps every message, and says the setting did it", () => {
    const { store, desk, auto, dividers } = setup();
    expect(auto.check(desk.id)?.compaction).toMatchObject({ by: "harness", fresh: true });
    expect(auto.check(desk.id), "nothing said since").toBeNull();
    expect(dividers()).toHaveLength(1);
    expect(store.messagesFor(desk.threadId).map((message) => message.text).filter(Boolean)).toEqual(["first", "second"]);
    expect(store.taskByThread(desk.id, desk.threadId)).toMatchObject({ rewound: true, resumeCursors: {} });
  });

  it("never does with no setting, which is how every bot starts, nor in another chat", () => {
    const { store, desk, auto, dividers } = setup();
    expect(auto.check(desk.id, "another-chat")).toBeNull();
    store.patchBot(desk.id, { freshStart: undefined });
    expect(auto.check(desk.id)).toBeNull();
    expect(dividers()).toHaveLength(0);
  });

  it.each(["held", "working", "carriesOn"] as const)("waits while it is %s, and goes once that is over", (blocker) => {
    const state = { on: true };
    const { desk, auto, dividers } = setup({ [blocker]: () => state.on });
    expect(auto.check(desk.id)).toBeNull();
    expect(dividers()).toHaveLength(0);
    state.on = false;
    expect(auto.check(desk.id)).not.toBeNull();
  });

  it("waits for an approval still open", () => {
    const { store, desk, auto } = setup();
    const card = store.appendMessage(desk.threadId, { role: "bot", kind: "options", at: at("2026-12-22T08:02:00-07:00"), card: { title: "Send?", subtitle: "", options: ["Allow", "Deny"], requestId: "r1" } });
    expect(auto.check(desk.id)).toBeNull();
    store.patchMessage(desk.threadId, card.id, { card: { ...card.card!, answered: "allow" } });
    expect(auto.check(desk.id)).not.toBeNull();
  });

  it("keeps the bot's morning report on the new side, after a restart too", () => {
    const { store, desk, auto, clock } = setup();
    store.patchBot(desk.id, { freshStart: "morning" });
    store.appendMessage(desk.threadId, { role: "bot", kind: "text", text: "Good morning", at: at("2026-12-23T08:00:00-07:00") });
    clock.now = at("2026-12-23T09:00:00-07:00");
    expect(auto.check(desk.id)).not.toBeNull();
    expect(sinceFreshStart(store.activePath(desk.threadId)).map((message) => message.text)).toEqual(["Good morning"]);
    const restarted = new Store(() => ({ instanceId: "fixture", model: "fixture-model" }));
    expect(sinceFreshStart(restarted.activePath(desk.threadId)).map((message) => message.text)).toEqual(["Good morning"]);
    expect(restarted.bot(desk.id)?.freshStart).toBe("morning");
  });

  it("looks every minute, and one bot's trouble doesn't stop the next", () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { store, desk, auto, dividers } = setup({ held: (one) => { if (one.name === "Broken") throw new Error("no"); return false; } });
    const broken = store.createBot({ name: "Broken" }, { seedMessages: false });
    store.patchBot(broken.id, { freshStart: "idle6" });
    auto.start();
    vi.advanceTimersByTime(59_000);
    expect(dividers()).toHaveLength(0);
    vi.advanceTimersByTime(1_000);
    expect(dividers()).toHaveLength(1);
    expect(store.bot(desk.id)).toBeTruthy();
    warn.mockRestore();
  });
});
