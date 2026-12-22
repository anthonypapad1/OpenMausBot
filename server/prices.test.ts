import { describe, expect, it } from "vitest";

import { costAt } from "./prices.ts";

describe("costAt", () => {
  const turn = { driverKind: "codex", model: "gpt", input: 1_000_000, output: 100_000, cachedInput: 400_000 };

  it("charges fresh, cached and written tokens at their own rates", () => {
    expect(costAt({ inputPerMillion: 5, cachedInputPerMillion: 0.5, outputPerMillion: 30 }, turn)).toBeCloseTo(0.6 * 5 + 0.4 * 0.5 + 0.1 * 30, 9);
  });

  it("charges cached input at the input rate when no cached rate is known", () => {
    expect(costAt({ inputPerMillion: 5, outputPerMillion: 30 }, turn)).toBeCloseTo(5 + 3, 9);
  });

  it("treats unusable token counts as zero", () => {
    expect(costAt({ inputPerMillion: 5, outputPerMillion: 30 }, { ...turn, input: Number.NaN, output: -1, cachedInput: undefined })).toBe(0);
  });
});
