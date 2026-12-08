import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { installedCorsoSkills, replaceCorsoSkill } from "./corso-skills.ts";
import { installSkill, listSkills, readSkillFile, setSkillEnabled } from "./skills.ts";

const SKILL = (name: string, body: string) => `---\nname: ${name}\ndescription: Works deals in CTM.\n---\n\n# ${name}\n\n${body}\n`;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const newBot = () => `corso-bot-${Math.random().toString(36).slice(2, 10)}`;

function withCorsoSkill(name: string, text: string, enabled: boolean) {
  const bot = newBot();
  expect("error" in installSkill(bot, `corso:${name}`, [{ path: "SKILL.md", content: text }])).toBe(false);
  if (enabled) setSkillEnabled(bot, name, true);
  return bot;
}

describe("Corso skill updates", () => {
  it("lists only the skills Corso shipped, with the fingerprint of the version installed", () => {
    const old = SKILL("ctm-econtracts", "Old steps.");
    const bot = withCorsoSkill("ctm-econtracts", old, true);
    installSkill(bot, "github:someone/skills", [{ path: "SKILL.md", content: SKILL("other-skill", "Theirs.") }]);
    expect(installedCorsoSkills(bot)).toEqual([{ name: "ctm-econtracts", sha256: sha(old) }]);
  });

  it("replaces the skill with the new version and keeps it on", () => {
    const old = SKILL("ctm-econtracts", "Old steps.");
    const next = SKILL("ctm-econtracts", "New steps.");
    const bot = withCorsoSkill("ctm-econtracts", old, true);
    const result = replaceCorsoSkill(bot, "ctm-econtracts", next, sha(old));
    expect("error" in result).toBe(false);
    expect(readSkillFile(bot, "ctm-econtracts")).toBe(next);
    expect(listSkills(bot).find((skill) => skill.name === "ctm-econtracts")).toMatchObject({ enabled: true, source: "corso:ctm-econtracts", sha256: sha(next) });
  });

  it("keeps a skill that was off, off", () => {
    const old = SKILL("deal-emails", "Old.");
    const bot = withCorsoSkill("deal-emails", old, false);
    replaceCorsoSkill(bot, "deal-emails", SKILL("deal-emails", "New."), sha(old));
    expect(listSkills(bot).find((skill) => skill.name === "deal-emails")?.enabled).toBe(false);
  });

  it("leaves a skill alone when it changed since the update was offered", () => {
    const old = SKILL("deal-emails", "Old.");
    const bot = withCorsoSkill("deal-emails", old, true);
    const result = replaceCorsoSkill(bot, "deal-emails", SKILL("deal-emails", "New."), sha("something else"));
    expect(result).toEqual({ error: expect.stringContaining("changed since") });
    expect(readSkillFile(bot, "deal-emails")).toBe(old);
  });

  it("refuses skills that didn't come from Corso, and text naming another skill", () => {
    const bot = newBot();
    const theirs = SKILL("their-skill", "Theirs.");
    installSkill(bot, "github:someone/skills", [{ path: "SKILL.md", content: theirs }]);
    expect(replaceCorsoSkill(bot, "their-skill", SKILL("their-skill", "Mine now."), sha(theirs))).toEqual({ error: expect.stringContaining("no Corso skill") });

    const old = SKILL("deal-emails", "Old.");
    const corso = withCorsoSkill("deal-emails", old, true);
    expect(replaceCorsoSkill(corso, "deal-emails", SKILL("another-name", "New."), sha(old))).toEqual({ error: expect.stringContaining("does not match") });
    expect(readSkillFile(corso, "deal-emails")).toBe(old);
  });
});
