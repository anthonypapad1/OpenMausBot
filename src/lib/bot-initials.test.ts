import { describe, expect, it } from "vitest";

import { botInitials, botInitialsColor } from "./bot-initials";

describe("a bot's initials", () => {
  it("takes the first letters of the first two words, or a one-word name's first two letters", () => {
    expect(["Deal Desk", "Listing Desk", "Inbox Desk", "Compliance Desk", "Corso", "  ", "écrivain public", "a b c"].map(botInitials))
      .toEqual(["DD", "LD", "ID", "CD", "CO", "?", "ÉP", "AB"]);
    expect(botInitials(undefined)).toBe("?");
  });

  it("wear the bot's own colour, and blue for a grey too pale to read", () => {
    expect(botInitialsColor("teal")).toBe("teal");
    expect(botInitialsColor("chrome")).toBe("blue");
  });
});
