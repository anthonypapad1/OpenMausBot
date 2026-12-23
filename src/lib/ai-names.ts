import type { InstanceInfo } from "@/state/store";

/** What a person calls the account they sign in with, where the AI's own row goes by its tool's name. */
const ACCOUNT_NAMES: Readonly<Record<string, string>> = { codex: "ChatGPT", antigravityAgent: "Google Gemini" };
/** The names those rows come with (server/drivers/codex.ts and antigravity.ts); one a person typed is theirs to keep. */
const BUILT_IN_NAMES: ReadonlySet<string> = new Set(["Codex", "Google Gemini (Antigravity)"]);

export function accountName(driverKind: string): string | undefined {
  return ACCOUNT_NAMES[driverKind];
}

/** An AI's name in Simple Settings: "ChatGPT" where its row is still called Codex. */
export function plainAiName(instance: Pick<InstanceInfo, "driverKind" | "displayName">): string {
  return BUILT_IN_NAMES.has(instance.displayName) ? accountName(instance.driverKind) ?? instance.displayName : instance.displayName;
}
