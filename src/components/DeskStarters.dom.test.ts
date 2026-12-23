// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { COMMERCIAL_DESKS } from "@/lib/desks/path-desks";
import { DESK_BOTS } from "@/lib/desks/desks";

const f = vi.hoisted(() => ({ bots: [] as unknown[], draft: vi.fn() }));
vi.mock("@/state/store", async (original) => ({ ...(await original<typeof import("@/state/store")>()), useStore: () => ({ state: { bots: f.bots }, dispatch: vi.fn() }) }));
vi.mock("@/lib/drafts", async (original) => ({ ...(await original<typeof import("@/lib/drafts")>()), appendComposerDraft: f.draft }));
const { DeskStarters } = await import("./DeskStarters");

it("says what a Desk does and puts a picked request in the message box, never sending it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const show = async (bot: { name: string; description: string }) => {
    f.bots = [{ name: bot.name, description: bot.description, id: "b", threadId: "t" }];
    await act(async () => root.render(createElement(DeskStarters, { botId: "b", threadId: "t", key: bot.name + bot.description })));
  };
  const listing = DESK_BOTS.find((desk) => desk.name === "Listing Desk")!;
  await show(listing);
  expect(host.textContent).toContain(listing.description);
  const asks = [...host.querySelectorAll<HTMLButtonElement>("[data-desk-starter]")];
  expect(asks.map((ask) => ask.textContent)).toEqual(listing.tryAsking);
  await act(async () => asks[1]!.click());
  expect(f.draft).toHaveBeenCalledExactlyOnceWith("bot:b:t", listing.tryAsking[1]);

  await show(COMMERCIAL_DESKS[0]!);
  expect(host.textContent, "a commercial Deal Desk is not the residential one").toContain(COMMERCIAL_DESKS[0]!.tryAsking[0]!);
  await show({ name: "Listing Desk", description: "My own words" });
  expect(host.querySelector("[data-desk-starters]"), "given another job by its person").toBeNull();
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
