import { afterEach, describe, expect, it, vi } from "vitest";

import { AI_FAILURES, SHARED_APPS, SHARED_ENGINES, SHARED_EVENTS, sharedEngine, sharedEvent } from "../../electron/sharing-events.mjs";
import { CURATED_CONNECTOR_SLUGS } from "../../shared/connector-curated";
import { AI_TEST_REASONS } from "../../shared/ai-ranking";
import { TOOL_SCOPE_SUPPORT } from "../../shared/tool-scope-support";
import { track } from "./analytics";
import { ENGINE, engineForDriver } from "./analytics-allowlist";
import { BEAT_ORDER } from "./onboarding";

afterEach(() => { vi.unstubAllGlobals(); });

function page() {
  const report = vi.fn();
  vi.stubGlobal("window", { ogb: { sharing: { report } } });
  return { report, events: () => report.mock.calls.map(([, event]) => event) };
}

describe("track", () => {
  it("turns the app's events into the ones Corso shares", () => {
    const { events } = page();
    track("onboarding_step", { step: "firstJob", index: 4 });
    track("onboarding_completed", { seconds: 90 });
    track("engine_signed_in", { engine: "claude", method: "code" });
    track("message_sent", { driver: "claude", length: 412 });
    track("connector_connect", { app: "gmail", result: "connected", count: 3 });
    track("app_load", { stage: "slow", waiting: "server" });
    track("cloud_signin", { step: "signed_in", source: "app_card" });
    expect(events()).toEqual([
      { name: "setup_step", props: { step: "first_job" } }, { name: "setup_done", props: {} },
      { name: "ai_connected", props: { engine: "claude", result: "signed_in" } }, { name: "message_sent", props: { engine: "claude" } },
      { name: "app_connected", props: { app: "gmail", result: "connected" } }, { name: "page_failed", props: { reason: "slow" } },
      { name: "cloud_signed_in", props: {} },
    ]);
    for (const { name } of events()) expect(Object.keys(SHARED_EVENTS)).toContain(name);
  });

  it("drops the rest: other events, a replayed setup, a load that worked", () => {
    const { report } = page();
    for (const [name, props] of [["whats_new", { slide: "x" }], ["cloud_card_shown", {}], ["constructor", {}], ["onboarding_step", { step: "meet", replay: true }],
      ["onboarding_completed", { replay: true }], ["app_load", { stage: "ready" }], ["cloud_signin", { step: "opened" }]] as const) track(name, props);
    expect(report).not.toHaveBeenCalled();
  });

  it("shares nothing from a page without the desktop app's bridge", () => {
    vi.stubGlobal("window", {});
    expect(() => track("message_sent", { driver: "codex" })).not.toThrow();
    vi.stubGlobal("window", undefined);
    expect(() => track("message_sent", { driver: "codex" })).not.toThrow();
  });
});

describe("the main process's word lists", () => {
  it("are the app's own: a new engine, app, failure or setup step is added in both places", () => {
    expect([...SHARED_ENGINES].sort()).toEqual([...ENGINE].sort());
    for (const driver of Object.keys(TOOL_SCOPE_SUPPORT)) expect(sharedEngine(driver)).toBe(engineForDriver(driver));
    expect([...SHARED_APPS].sort()).toEqual([...CURATED_CONNECTOR_SLUGS].sort());
    expect([...AI_FAILURES, "other"].sort()).toEqual([...new Set([...AI_TEST_REASONS, "other"])].sort());
    const { events } = page();
    for (const step of BEAT_ORDER) track("onboarding_step", { step });
    for (const { name, props } of events()) expect(sharedEvent(name, props)?.props.step).not.toBe("other");
  });
});
