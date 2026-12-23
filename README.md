<div align="center">

<img src="build/icon-1024.png" alt="" width="112">

# Corso

**Your real estate business, fully staffed.**

[runcorso.ai](https://runcorso.ai) &nbsp;·&nbsp; [Download](https://runcorso.ai/download)

</div>

Corso gives a real estate agent a team of Desks. Each Desk is an AI worker with its own job, its own memory and
the apps you connect to it. You talk to them in chat, watch what they do, and choose what needs your OK first.

- **Deal Desk** keeps every file moving: dates, documents and who owes what.
- **Listing Desk** gets a property to market.
- **Inbox Desk** reads the mail, drafts the replies and tells you what needs you.
- **Compliance Desk** checks the file before your broker does.

Corso works with Claude, ChatGPT, Gemini and other AIs. Your chats and files
are kept on your own computer; a Desk sends the AI and apps you chose only what a task needs.

## Get Corso

Download it from [runcorso.ai/download](https://runcorso.ai/download).

## Run it from source

```sh
git clone https://github.com/runcorso/corso && cd corso
pnpm install

pnpm dev:server    # server → 127.0.0.1:8799
pnpm dev           # app → http://127.0.0.1:5199
pnpm dev:desktop   # desktop window; keep the two commands above running
```

Requirements: **macOS, Windows, or Ubuntu 24.04 x64**, **Node 24+**, **pnpm**, and at least one agent CLI — [`claude`](https://claude.com/claude-code),
[`codex`](https://github.com/openai/codex), or [`grok`](https://x.ai/cli) — installed and logged in. They appear
in the model picker automatically.

Package the desktop application:

```sh
pnpm package:mac      # macOS: DMG + ZIP; requires Swift/Xcode tools
pnpm package:win      # Windows: installer + ZIP
pnpm package:linux    # Ubuntu x64: .deb + AppImage + verified CUA runtime
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers the checks a change has to pass, and [docs/](docs/) covers each part in depth.
Many of those pages, and some names inside the code, still say OpenMausBot, the project Corso is built on.

## Privacy

After a plain notice, Corso can share which parts of the app get used and short crash reports, never messages, files,
names or addresses. Turn it off, or see everything that was sent, in Settings → Privacy;
[`docs/analytics.md`](docs/analytics.md) lists all of it.

## Credits and license

Corso is built on [OpenMausBot](https://github.com/milind-soni/OpenMausBot), © 2026 Milind Soni and OpenMausBot
contributors, which is used under the Apache License 2.0. Corso is a separate product and is not affiliated with or
endorsed by OpenMausBot. See [LICENSE](LICENSE), [NOTICE](NOTICE) and [LICENSING.md](LICENSING.md).

Packaged Cua Driver components keep their upstream MIT, SIL OFL 1.1, MPL-2.0 and other dependency terms. Their notices,
license texts, source locations and SBOM are in [`third_party/cua-driver/`](third_party/cua-driver/) and ship beside
the native runtime.
