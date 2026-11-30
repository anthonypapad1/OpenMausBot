import { describe, expect, it } from "vitest";

import { deskColor, houseColor, houseMood } from "./desk-marks";

describe("a bot's house", () => {
  it("has its Desk's one colour, however the name is typed, or the bot's own", () => {
    expect(["Deal Desk", "listing desk", " Inbox Desk ", "Compliance Desk", "Marketing Desk", "Corso"].map(deskColor))
      .toEqual(["indigo", "sky", "graphite", "stone", "coral", "plum"]);
    expect([deskColor("Scout"), deskColor(undefined)]).toEqual([null, null]);
    expect(houseColor("Deal Desk", "red")).toBe("var(--desk-indigo)");
    expect(houseColor("Scout", "red")).toBe("var(--identity-red)");
  });

  it("has its light on while the bot works, looks up when it waits, and sleeps only at night with nothing to do", () => {
    expect(houseMood({ busy: true }, 2)).toBe("working");
    expect(houseMood({ activity: "working" }, 12)).toBe("working");
    expect(houseMood({ busy: true, activity: "waiting-on-you" }, 12)).toBe("waiting");
    expect([5, 6, 19, 20].map((hour) => houseMood({}, hour))).toEqual(["asleep", "awake", "awake", "asleep"]);
  });
});
