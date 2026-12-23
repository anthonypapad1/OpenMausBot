// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Bot } from "@/state/store";

const f = vi.hoisted(() => ({ noAi: true }));
vi.mock("./today/no-ai", () => ({ useNoAi: () => f.noAi }));
vi.mock("./Composer", () => ({ Composer: ({ onNeedsAi }: { onNeedsAi?: () => void }) => createElement("button", { "data-send": onNeedsAi ? "asks" : "sends", onClick: onNeedsAi }) }));
vi.mock("./onboarding/ConnectAi", () => ({ ConnectAiDialog: ({ onClose }: { onClose: () => void }) => createElement("button", { "data-dialog": "", onClick: onClose }) }));
const { DeskComposer } = await import("./DeskComposer");

const desk = (instanceId: string) => ({ id: "deal", name: "Deal Desk", threadId: "main", modelSelection: { instanceId, model: "" }, messages: [] }) as unknown as Bot;
let root: Root, host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  f.noAi = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const draw = (instanceId = "") => act(async () => root.render(createElement(DeskComposer, { bot: desk(instanceId) })));
const click = (selector: string) => act(async () => host.querySelector<HTMLElement>(selector)!.click());

it("says a Desk with no AI needs one, and opens the way to connect it from the line and from Send", async () => {
  await draw();
  expect(host.querySelector("[data-needs-ai]")?.textContent).toBe("Deal Desk needs an AI before it can answer.Connect an AI");
  for (const from of ["[data-needs-ai] button", "[data-send]"]) {
    await click(from);
    expect(host.querySelector("[data-dialog]")).not.toBeNull();
    await click("[data-dialog]");
    expect(host.querySelector("[data-dialog]")).toBeNull();
  }
});

it("leaves the message box alone once an AI works, or while the Desk's own AI only needs its sign-in", async () => {
  await draw("claude");
  expect(host.querySelector("[data-needs-ai]")).toBeNull();
  expect(host.querySelector("[data-send]")?.getAttribute("data-send")).toBe("sends");
  f.noAi = false;
  await draw();
  expect(host.querySelector("[data-needs-ai]")).toBeNull();
});
