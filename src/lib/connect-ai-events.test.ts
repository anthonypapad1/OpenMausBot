import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { connectAiStep } from "./connect-ai-events";
import { loadWaitingFor } from "./app-load";

const report = vi.fn();
const events = (name: string) => report.mock.calls.filter(([kind, event]) => kind === "event" && event.name === name).map(([, event]) => event.props);

beforeEach(() => {
  report.mockClear();
  vi.stubGlobal("window", { ogb: { environments: {}, sharing: { report } } });
});
afterEach(() => { vi.unstubAllGlobals(); });

const HOSTILE = "Claude isn't signed in for ada@example.com with sk-ant-api03-SECRET0123456789";

describe("Connect an AI steps", () => {
  it("shares how a test ended, by the engine's kind and a word from the list, and none of the steps before it", () => {
    connectAiStep("test_failed", "meet", { driverKind: "claudeAgent", reason: "signed_out", seconds: 12.4 });
    connectAiStep("test_failed", "chat", { driverKind: "Ada's own engine", reason: HOSTILE });
    connectAiStep("test_ok", "meet", { driverKind: "codex" });
    connectAiStep("chosen", "cloud_welcome", { driverKind: "codex", reason: HOSTILE });
    connectAiStep("opened", "meet", { aiReady: false });
    expect(events("ai_connected")).toEqual([
      { engine: "claude", result: "signed_out" }, { engine: "other", result: "other" }, { engine: "codex", result: "ok" },
    ]);
    expect(report).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(report.mock.calls)).not.toMatch(/ada@|sk-ant|Ada's/);
  });
});

describe("the app's load", () => {
  it("says what it still waits for", () => {
    expect(loadWaitingFor({ connected: false, config: null })).toBe("server");
    expect(loadWaitingFor({ connected: true, config: null })).toBe("data");
    expect(loadWaitingFor({ connected: true, hydrated: true, config: null })).toBe("settings");
    expect(loadWaitingFor({ connected: true, hydrated: true, config: {} })).toBeNull();
  });
});
