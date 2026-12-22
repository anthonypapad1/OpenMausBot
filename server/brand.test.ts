import { describe, expect, it } from "vitest";

import { BRAND_STATUS, productName } from "./brand.ts";

describe("the brand", () => {
  it("is Corso", () => {
    expect(BRAND_STATUS).toEqual({ brand: { name: "Corso" }, source: "default" });
    expect(productName()).toBe("Corso");
  });
});
