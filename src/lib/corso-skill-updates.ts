import { parseSkillMd } from "../../shared/skill-md";
import { COMMERCIAL_DESKS, MY_MOVE_DESK, officeComplianceDesk, PROPERTY_DESKS } from "@/lib/desks/path-desks";
import { READY_BOTS, type ReadyBot } from "@/lib/ready-bots";
import type { api } from "@/state/store";

/** One skill this build ships newer than the copy a bot has: `from` and `to` are the fingerprints of the bot's copy and
 * of this build's. */
export interface SkillUpdate {
  botId: string;
  botName: string;
  name: string;
  from: string;
  to: string;
  text: string;
}

/** Every skill this build ships with a Desk or ready bot, by name. */
export function bundledCorsoSkills(bots: readonly ReadyBot[] = [...READY_BOTS, ...COMMERCIAL_DESKS, ...PROPERTY_DESKS, MY_MOVE_DESK, officeComplianceDesk()]): Map<string, string> {
  const skills = new Map<string, string>();
  for (const text of bots.flatMap((bot) => bot.skills ?? [])) {
    const parsed = parseSkillMd(text);
    if (!("error" in parsed) && !skills.has(parsed.name)) skills.set(parsed.name, text);
  }
  return skills;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The Corso skills on these bots that this build ships a different version of. A bot that can't be read is skipped:
 * the next look finds it. */
export async function findSkillUpdates(bots: ReadonlyArray<{ id: string; name: string }>, request: typeof api,
  bundled: ReadonlyMap<string, string> = bundledCorsoSkills()): Promise<SkillUpdate[]> {
  const shipped = new Map(await Promise.all([...bundled].map(async ([name, text]) => [name, { text, sha256: await sha256Hex(text) }] as const)));
  const perBot = await Promise.all(bots.map(async (bot) => {
    try {
      const { skills } = await request<{ skills: Array<{ name: string; sha256: string }> }>(`/api/bots/${encodeURIComponent(bot.id)}/corso-skills`);
      return skills.flatMap(({ name, sha256 }) => {
        const now = shipped.get(name);
        return now && now.sha256 !== sha256 ? [{ botId: bot.id, botName: bot.name, name, from: sha256, to: now.sha256, text: now.text }] : [];
      });
    } catch {
      return [];
    }
  }));
  return perBot.flat();
}

/** Names the set of updates offered, so "Not now" holds until a later build ships something else. */
export const updatesKey = (updates: readonly SkillUpdate[]) => updates.map((update) => `${update.botId}:${update.name}:${update.from}:${update.to}`).sort().join("|");

export async function applySkillUpdate(update: SkillUpdate, request: typeof api): Promise<void> {
  await request(`/api/bots/${encodeURIComponent(update.botId)}/corso-skills/${encodeURIComponent(update.name)}`, {
    method: "POST",
    body: JSON.stringify({ text: update.text, from: update.from }),
  });
}
