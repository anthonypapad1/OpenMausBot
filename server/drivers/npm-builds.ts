// Written by scripts/pin-ai-builds.mjs before each release; don't edit by hand.
import type { StandaloneRelease } from "../contracts.ts";

export const CLAUDE_STANDALONE: StandaloneRelease = {
  "name": "Claude",
  "engine": "claude",
  "version": "2.1.356",
  "hosts": [
    "registry.npmjs.org"
  ],
  "macTeamId": "Q6L2SF6YDW",
  "withoutNpm": true,
  "runEnv": {
    "DISABLE_AUTOUPDATER": "1"
  },
  "previousPrograms": {
    "darwin-arm64": [],
    "darwin-x64": []
  },
  "assets": {
    "darwin-arm64": {
      "url": "https://registry.npmjs.org/@anthropic-ai/claude-code-darwin-arm64/-/claude-code-darwin-arm64-2.1.356.tgz",
      "archive": "tar.gz",
      "executable": "package/claude",
      "approxBytes": 160539571,
      "sha256": "017bae4bffa3fb91a6161e9001b8cecf285f736bc2430224249cdaac7bf9fee5",
      "executableSha256": "6e3536ff43e92a74117c7cd83fabdcbc48e9cabdc95eec742eb73c231e262f7d"
    },
    "darwin-x64": {
      "url": "https://registry.npmjs.org/@anthropic-ai/claude-code-darwin-x64/-/claude-code-darwin-x64-2.1.356.tgz",
      "archive": "tar.gz",
      "executable": "package/claude",
      "approxBytes": 159631727,
      "sha256": "bc5a4980387361fcae0f76f3303455f11d647cab241e5ac5dbe78fd31506faeb",
      "executableSha256": "7ea2cced258ba38229d4dc640c134ab3b3b31e93bb848445cc8509f7544873a6"
    }
  }
};

export const CODEX_STANDALONE: StandaloneRelease = {
  "name": "ChatGPT",
  "engine": "codex",
  "version": "0.167.0",
  "hosts": [
    "registry.npmjs.org"
  ],
  "macTeamId": "2DC432GLL2",
  "withoutNpm": true,
  "launcher": true,
  "previousPrograms": {
    "darwin-arm64": [],
    "darwin-x64": []
  },
  "assets": {
    "darwin-arm64": {
      "url": "https://registry.npmjs.org/@openai/codex/-/codex-0.167.0-darwin-arm64.tgz",
      "archive": "tar.gz",
      "executable": "package/vendor/aarch64-apple-darwin/bin/codex",
      "approxBytes": 148361216,
      "sha256": "6989512a93d5fc74cb221dd348c972bf3cd83592e471bfd9557bccb45eb6fffc",
      "executableSha256": "030316ecfbb41f4e7946e584b0063ef333b7a36cd312ba349f2f6869e39b62cc"
    },
    "darwin-x64": {
      "url": "https://registry.npmjs.org/@openai/codex/-/codex-0.167.0-darwin-x64.tgz",
      "archive": "tar.gz",
      "executable": "package/vendor/x86_64-apple-darwin/bin/codex",
      "approxBytes": 158115646,
      "sha256": "5b950f992ec8a2340c4c4c853d665639b27f618b64eede87ddf94b9ab7979360",
      "executableSha256": "a3b4df639ed5808100fe9d3dacdb324c9fb50b2804d72d5ab59def67bb2d6ab6"
    }
  }
};
