// How Codex gets onto a computer: npm where there is one, else the build pinned in npm-builds.ts.
import type { EngineInstall } from "../contracts.ts";
import { CODEX_STANDALONE } from "./npm-builds.ts";

export const CODEX_INSTALL: EngineInstall = {
  command: {
    darwin: "npm install -g @openai/codex",
    linux: "npm install -g @openai/codex",
    win32: "npm install -g @openai/codex",
  },
  needsNode: true,
  docsUrl: "https://github.com/openai/codex",
  signInCommand: "codex login",
  standalone: CODEX_STANDALONE,
};
