import { z } from "zod";
import { parseSkillMd } from "../shared/skill-md.ts";
import { installSkill, readManifest, readSkillFile, removeSkill, setSkillEnabled, type SkillListing } from "./skills.ts";

/** Skills Corso ships with its Desks and ready bots are installed with this source and their name after it. */
export const CORSO_SKILL_SOURCE = "corso:";

export const corsoSkillUpdateSchema = z.object({
  text: z.string().refine((value) => Buffer.byteLength(value, "utf8") <= 262_144, "Skill exceeds 256 KiB"),
  from: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

export interface InstalledCorsoSkill {
  name: string;
  sha256: string;
}

/** The Corso skills a bot has, each with the fingerprint of the SKILL.md it was given. Corso skills can't be edited in
 * place, so that fingerprint is the shipped version the bot is on. */
export function installedCorsoSkills(botId: string): InstalledCorsoSkill[] {
  return Object.entries(readManifest(botId))
    .filter(([name, entry]) => entry.source === `${CORSO_SKILL_SOURCE}${name}`)
    .map(([name, entry]) => ({ name, sha256: entry.sha256 }));
}

/** Replaces a Corso skill with the version this build ships, keeping whether it was on. `from` is the fingerprint the
 * person reviewed the change against: a skill that changed since is left alone. If the new version can't be
 * installed, the old one goes back. */
export function replaceCorsoSkill(botId: string, name: string, text: string, from: string): SkillListing | { error: string } {
  const entry = readManifest(botId)[name];
  if (!entry || entry.source !== `${CORSO_SKILL_SOURCE}${name}`) return { error: `no Corso skill named "${name}"` };
  if (entry.sha256 !== from) return { error: `skill "${name}" changed since the update was offered` };
  const parsed = parseSkillMd(text);
  if ("error" in parsed) return parsed;
  if (parsed.name !== name) return { error: "Skill name does not match its contents" };
  const before = readSkillFile(botId, name);
  const removed = removeSkill(botId, name);
  if ("error" in removed) return removed;
  const installed = installSkill(botId, entry.source, [{ path: "SKILL.md", content: text }]);
  if ("error" in installed) {
    if (before !== null && !("error" in installSkill(botId, entry.source, [{ path: "SKILL.md", content: before }])) && entry.enabled) {
      setSkillEnabled(botId, name, true);
    }
    return installed;
  }
  return entry.enabled ? setSkillEnabled(botId, name, true) : installed;
}
