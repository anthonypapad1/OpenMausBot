// @vitest-environment happy-dom
// On a team, a click on a Desk leaves its shared chat on screen until the person's own arrives. What they type and send in
// that moment must not reach the team.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { restoreComposerDraft } from "@/lib/drafts";
import { setTeamChats } from "@/state/team-chats";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn() }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, bots: [scout()] }, dispatch: fixture.dispatch }) };
});
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("./CallView", () => ({ CallButton: () => null }));

import { Composer } from "./Composer";

function scout(patch: Partial<Bot> = {}): Bot {
  return {
    id: "scout", threadId: "scout-main", name: "Scout", title: "", description: "", color: "purple", notifications: false,
    unread: false, busy: false, messages: [], approvalMode: "ask", modelSelection: { instanceId: "claude", model: "fake" }, ...patch,
  };
}

let root: Root;
let container: HTMLDivElement;
const render = (bot: Bot) => flushSync(() => root.render(createElement(Composer, { bot })));
const box = () => container.querySelector("textarea")!;
const enter = () => flushSync(() => { box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
const sent = () => fixture.dispatch.mock.calls.map(([action]) => action).filter((action) => action.type === "send");

beforeEach(() => {
  fixture.dispatch.mockReset();
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  setTeamChats({ teamId: "team-acme", member: true, opened: ["ada-own"], person: "ada@acme.test" });
  restoreComposerDraft("bot:scout:scout-main", { text: "Meet me at noon", attachments: [] });
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); setTeamChats(null); });

it("holds what is typed while the person's own chat is on its way, and sends again once a chat has settled", () => {
  render(scout({ switchingTo: "ada-own" }));
  expect(box().value).toBe("Meet me at noon");
  expect(box().readOnly).toBe(true);
  enter();
  expect(sent()).toEqual([]);

  render(scout());
  expect(box().readOnly).toBe(false);
  enter();
  expect(sent()).toMatchObject([{ botId: "scout", threadId: "scout-main", text: "Meet me at noon" }]);
});
