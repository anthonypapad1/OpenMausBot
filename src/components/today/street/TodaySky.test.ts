// @vitest-environment happy-dom
// The street over Today moves while someone is at the computer, and rests when nobody is.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TodaySky, type SkyBot } from "./TodaySky";

const scene = vi.hoisted(() => ({ frame: vi.fn(), resize: vi.fn(), pointer: vi.fn(() => null), leave: vi.fn(), click: vi.fn(), anchors: vi.fn(() => []), dispose: vi.fn() }));
vi.mock("./scene", () => ({ createStreet: () => scene }));

const BOTS: SkyBot[] = [{ id: "deal", name: "Deal Desk", color: "blue" }, { id: "inbox", name: "Inbox Desk", color: "teal" }];
let host: HTMLElement;
let root: Root;
let focused: boolean;

const show = async (bots = BOTS) => {
  await act(async () => { root.render(createElement(TodaySky<SkyBot>, { bots, waitingIds: new Set<string>(), onOpenBot: () => {}, children: null })); });
  await vi.dynamicImportSettled();
};
/** The frames drawn over the next `ms`. */
const frames = async (ms: number) => {
  scene.frame.mockClear();
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  return scene.frame.mock.calls.length;
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  focused = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the street over Today", () => {
  it("rests a minute after the last sign of anyone, and moves again at the next", async () => {
    await show();
    expect(await frames(10_000)).toBeGreaterThan(200);
    await frames(51_000);
    expect(await frames(50_000), "at rest, but for the sky's own minute").toBeLessThanOrEqual(1);
    for (const event of ["pointermove", "keydown", "wheel"]) {
      window.dispatchEvent(new Event(event));
      expect(await frames(10_000), event).toBeGreaterThan(200);
      await frames(51_000);
      expect(await frames(50_000), event).toBeLessThanOrEqual(1);
    }
  });

  it("shows a bot starting or finishing even so, for a moment", async () => {
    await show();
    await frames(61_000);
    await show([{ ...BOTS[0]!, busy: true }, BOTS[1]!]);
    expect(await frames(9_000)).toBeGreaterThan(200);
    await frames(2_000);
    expect(await frames(45_000)).toBeLessThanOrEqual(1);
  });

  it("draws nothing for a pointer over a window that isn't in front", async () => {
    await show();
    focused = false;
    await frames(1_000);
    scene.frame.mockClear();
    for (let i = 0; i < 20; i++) { window.dispatchEvent(new Event("pointermove")); await vi.advanceTimersByTimeAsync(50); }
    expect(scene.frame).not.toHaveBeenCalled();
  });
});
