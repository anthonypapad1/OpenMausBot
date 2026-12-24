<div align="center">

<img src="build/icon-1024.png" alt="" width="104">

# Corso

**Your real estate business, fully staffed.**

[Website](https://runcorso.ai) &nbsp;·&nbsp; [Download](https://runcorso.ai/download) &nbsp;·&nbsp; [Help](https://runcorso.ai/docs)

<br>

<img src="docs/images/today.jpg" alt="Corso's Today page. Seven Desks, drawn as little houses, stand in a row above a list of what needs the agent: an overdue inspection objection, a title objection due today and a question from the Marketing Desk." width="900">

<sub>The deals in this picture are made up.</sub>

</div>

## What it is

Corso gives a real estate agent a team of Desks. Each Desk is an AI worker with its own job, its own memory and the
apps you connect to it. You talk to them in chat, watch them work, and decide what needs your OK first.

| Desk | What it does |
|---|---|
| **Deal Desk** | Keeps every file moving: dates, documents and who owes what |
| **Listing Desk** | Gets a property ready for market and keeps the seller up to date |
| **Marketing Desk** | Writes the posts, stories and captions for your listings |
| **Inbox Desk** | Reads the mail, drafts the replies and tells you what needs you |
| **Compliance Desk** | Checks the file before your broker does |

Need something else? Make your own Desk and tell it what the job is.

## A day with Corso

- **Start on Today.** One page shows what is overdue, what is due and what your Desks finished.
- **Ask in plain words.** "What's still missing on Larkspur?" goes to the Desk that knows.
- **Stay in charge.** You choose what a Desk may do alone and what it has to ask about first.
- **Use the AI you have.** Corso works with Claude, ChatGPT, Gemini and others.

## Get Corso

Download it free from **[runcorso.ai/download](https://runcorso.ai/download)**. You need a Mac with Apple silicon (M1 or
newer), macOS 12 or later, and an AI account such as Claude or ChatGPT. Setup takes about five minutes.
The [help center](https://runcorso.ai/docs) has a page for each Desk.

## Your data

- Your chats and files are kept on your own computer.
- A Desk sends the AI and the apps you chose only what a task needs.
- After a plain notice, Corso can share which parts of the app get used and short crash reports. It never shares messages,
  files, names or addresses. You can turn it off, or see everything that was sent, in **Settings → Privacy**.
  [The full list](docs/analytics.md) is public.

Found a security problem? [Tell us privately](SECURITY.md).

## Run it from source

You need macOS, Windows or Ubuntu 24.04 x64, **Node 24+**, **pnpm**, and one AI command-line tool that is signed in, such as
[`claude`](https://claude.com/claude-code) or [`codex`](https://github.com/openai/codex).

```sh
git clone https://github.com/runcorso/corso && cd corso
pnpm install

pnpm dev:server    # server → 127.0.0.1:8799
pnpm dev           # app → http://127.0.0.1:5199
pnpm dev:desktop   # desktop window; keep the two commands above running
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers the checks a change has to pass, and [docs/](docs/README.md) is the engineering
guide to each part.

## Credits and license

Corso is built on [OpenMausBot](https://github.com/milind-soni/OpenMausBot), © 2026 Milind Soni and OpenMausBot
contributors, which is used under the Apache License 2.0. Corso is a separate product and is not affiliated with or
endorsed by OpenMausBot. See [LICENSE](LICENSE), [NOTICE](NOTICE) and [LICENSING.md](LICENSING.md).

Packaged Cua Driver components keep their upstream MIT, SIL OFL 1.1, MPL-2.0 and other dependency terms. Their notices,
license texts, source locations and SBOM are in [`third_party/cua-driver/`](third_party/cua-driver/) and ship beside
the native runtime.
