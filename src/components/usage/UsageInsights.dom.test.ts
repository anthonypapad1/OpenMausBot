// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setAdvancedMode } from "@/lib/interface-mode";
import type { InsightTotals, UsageInsights } from "../../../shared/usage-insights";

const fixture = vi.hoisted(() => ({ turns: 0 }));
const totals = (turns: number): InsightTotals => ({
  input: turns * 100, cachedInput: 0, output: turns * 10, reasoning: 0, turns, costUsd: turns ? turns * 0.1 : null, unpriced: 0, errors: 0, tools: 0,
  durationMs: 0, timedTurns: 0, activeDays: turns ? 1 : 0, days: 1,
});
const insights = (turns: number): UsageInsights => ({
  from: "2026-12-22", to: "2026-12-22", timeZone: "UTC", totals: totals(turns), previous: totals(0), unit: "day",
  buckets: [{ start: "2026-12-22", input: 0, cachedInput: 0, output: 0, reasoning: 0, turns, costUsd: 0, unpriced: 0, errors: 0, durationMs: 0, timedTurns: 0, models: {}, modelCosts: {} }],
  hours: Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0)),
  models: [], bots: [], engines: [], people: [], routines: [], departments: [],
});
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  api: async () => insights(fixture.turns),
  useStore: () => ({ state: { bots: [], instances: [], config: {} } }),
}));
const { UsageInsightsPanel } = await import("./UsageInsights");

describe("Spending's charts", () => {
  let root: Root;
  let host: HTMLElement;
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    setAdvancedMode(false);
    vi.unstubAllGlobals();
  });
  const show = async (turns: number, advanced: boolean) => {
    fixture.turns = turns;
    setAdvancedMode(advanced);
    await act(async () => root.render(createElement(UsageInsightsPanel, {
      range: { from: "2026-12-22", to: "2026-12-22" }, version: 1, metric: "cost", groupLabel: (_group, entry) => entry.label, card: "card",
    })));
    return { hero: host.querySelector("[data-testid=insight-hero]") !== null, details: host.querySelector("[data-testid=usage-totals]") !== null };
  };

  it("show one card until something has run", async () => {
    expect(await show(0, false)).toEqual({ hero: true, details: false });
  });

  it("show the details once something has run, and always in Advanced mode", async () => {
    expect(await show(2, false)).toEqual({ hero: true, details: true });
    expect(await show(0, true)).toEqual({ hero: true, details: true });
  });
});
