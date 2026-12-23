import { describe, expect, it } from "vitest";

import { plainAiName } from "./ai-names";

describe("plainAiName", () => {
  it("calls ChatGPT and Gemini what a person calls them", () => {
    expect(plainAiName({ driverKind: "codex", displayName: "Codex" })).toBe("ChatGPT");
    expect(plainAiName({ driverKind: "antigravityAgent", displayName: "Google Gemini (Antigravity)" })).toBe("Google Gemini");
  });

  it("keeps a name a person gave, and every other AI's own", () => {
    expect(plainAiName({ driverKind: "codex", displayName: "Work ChatGPT" })).toBe("Work ChatGPT");
    expect(plainAiName({ driverKind: "claudeAgent", displayName: "Claude" })).toBe("Claude");
  });
});
