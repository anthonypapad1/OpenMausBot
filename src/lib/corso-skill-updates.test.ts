import { describe, expect, it } from "vitest";

import { changedLines } from "@/components/today/SkillUpdates";
import { applySkillUpdate, bundledCorsoSkills, findSkillUpdates, sha256Hex, updatesKey, type SkillUpdate } from "./corso-skill-updates";

const SKILL = (name: string, body: string) => `---\nname: ${name}\ndescription: Works deals.\n---\n\n# ${name}\n\n${body}\n`;

describe("bundled Corso skills", () => {
  it("includes every Desk's skills once, by name", () => {
    const bundled = bundledCorsoSkills();
    for (const name of ["ctm-econtracts", "deal-emails", "compliance-checklist", "read-purchase-contract", "office-audit"]) expect(bundled.has(name), name).toBe(true);
    expect(bundled.get("ctm-econtracts")).toContain("name: ctm-econtracts");
  });
});

describe("finding skill updates", () => {
  const bundled = new Map([["ctm-econtracts", SKILL("ctm-econtracts", "New steps.")], ["deal-emails", SKILL("deal-emails", "Same.")]]);

  it("offers a skill whose installed copy differs from this build's, and nothing else", async () => {
    const old = SKILL("ctm-econtracts", "Old steps.");
    const answers: Record<string, unknown> = {
      "/api/bots/deal/corso-skills": { skills: [{ name: "ctm-econtracts", sha256: await sha256Hex(old) }, { name: "deal-emails", sha256: await sha256Hex(bundled.get("deal-emails")!) }] },
      "/api/bots/inbox/corso-skills": { skills: [{ name: "retired-skill", sha256: "a".repeat(64) }] },
    };
    const request = (async (path: string) => { if (path in answers) return answers[path]; throw new Error("404"); }) as never;
    const updates = await findSkillUpdates([{ id: "deal", name: "Deal Desk" }, { id: "inbox", name: "Inbox Desk" }, { id: "gone", name: "Gone" }], request, bundled);
    expect(updates).toEqual([{
      botId: "deal", botName: "Deal Desk", name: "ctm-econtracts", from: await sha256Hex(old), to: await sha256Hex(bundled.get("ctm-econtracts")!), text: bundled.get("ctm-econtracts"),
    }]);
  });

  it("asks again once a later build ships a different version", () => {
    const update: SkillUpdate = { botId: "deal", botName: "Deal Desk", name: "deal-emails", from: "a".repeat(64), to: "b".repeat(64), text: "" };
    expect(updatesKey([update])).not.toBe(updatesKey([{ ...update, to: "c".repeat(64) }]));
    expect(updatesKey([update, { ...update, botId: "listing" }])).toBe(updatesKey([{ ...update, botId: "listing" }, update]));
  });

  it("sends the new text with the fingerprint it replaces", async () => {
    const sent: Array<{ path: string; body: unknown }> = [];
    const request = (async (path: string, init: { body: string }) => { sent.push({ path, body: JSON.parse(init.body) }); return {}; }) as never;
    await applySkillUpdate({ botId: "deal", botName: "Deal Desk", name: "deal-emails", from: "a".repeat(64), to: "b".repeat(64), text: "new" }, request);
    expect(sent).toEqual([{ path: "/api/bots/deal/corso-skills/deal-emails", body: { text: "new", from: "a".repeat(64) } }]);
  });
});

describe("what changed", () => {
  it("shows changed lines with a little context and folds the rest", () => {
    const before = ["a", "b", "c", "d", "e", "f", "g", "h", "i"].join("\n");
    const after = ["a", "b", "c", "d", "e", "f", "g", "h", "I"].join("\n");
    expect(changedLines(before, after)).toEqual(["…", " g", " h", "-i", "+I"]);
  });
});
