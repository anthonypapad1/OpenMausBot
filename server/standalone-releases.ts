// Every AI build the app can install itself. Only these are put on PATH at start-up: a folder under tools/standalone
// that no release here names is never trusted.
import type { StandaloneRelease } from "./contracts.ts";
import { CURSOR_STANDALONE } from "./drivers/acp/cursor-release.ts";
import { MISTRAL_VIBE_STANDALONE } from "./drivers/acp/mistral-vibe-release.ts";
import { OPENCODE_STANDALONE } from "./drivers/acp/opencode-release.ts";
import { CLAUDE_STANDALONE, CODEX_STANDALONE } from "./drivers/npm-builds.ts";

export const STANDALONE_RELEASES: readonly StandaloneRelease[] = [OPENCODE_STANDALONE, CURSOR_STANDALONE, MISTRAL_VIBE_STANDALONE, CLAUDE_STANDALONE, CODEX_STANDALONE];
