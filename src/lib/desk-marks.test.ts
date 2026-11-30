import { describe, expect, it } from "vitest";

import { deskMark } from "./desk-marks";

describe("a Desk's mark", () => {
  it("is fixed by the Desk's name, however it is typed", () => {
    expect(["Deal Desk", "listing desk", " Inbox Desk ", "Compliance Desk", "Marketing Desk"].map((name) => deskMark(name)?.color))
      .toEqual(["indigo", "sky", "graphite", "stone", "coral"]);
  });

  it("is nobody else's", () => {
    expect([deskMark("Scout"), deskMark("Corso"), deskMark(undefined)]).toEqual([null, null, null]);
  });
});
