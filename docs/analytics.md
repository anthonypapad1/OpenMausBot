# What Corso shares

The Corso app on your computer can tell us which parts of it get used and when something breaks, so we can fix it. This
page lists everything it can share, and what goes to us when you press **Send** in [Send feedback](#send-feedback).
Nothing else is shared, and it goes to one place: Corso's own website, `runcorso.ai`. No analytics company is involved.

The switches are in **Settings → Privacy**:

- **Help improve Corso** shares usage and crash reports.
- **Session summaries** shares a sentence or two on how a piece of work went. It is off until you turn it on.
- **See what's been shared** shows everything this computer sent in the last 30 days, exactly as it was sent, with
  **Delete all**.

## When it starts

Nothing is recorded or sent until Corso has shown you a plain notice with the switch in it: on the first screen when you
set Corso up, or once in a small card if you already had it. What happens before you go on from that notice is not kept.

The switch starts on, except where this computer's region is in the EU, the EEA, the UK or Switzerland, or can't be told.
There it starts off. If you turned off **Usage analytics** in an older version, it stays off and you are not asked.

Session summaries are asked about once, after ten finished replies over at least two days. No answer means no.

## Turning it off

Turning a switch off stops it at once, throws away anything waiting to be sent, and asks Corso to delete what this
computer already shared with it. If Corso can't be reached, the app remembers and asks again, every 15 minutes and each
time it starts, until the deletion is confirmed. Settings says so while it is waiting.

**Delete all** does the same for everything shared, and leaves the switches as they are. What is shared after that goes
under a new random id.

A Desk can turn **Help improve Corso** off if you ask it to. It can turn it on only after you have answered the notice.

## Never sent

The app never shares these. Feedback carries what you put in it yourself: your words, your email if you add it, and what
can be seen in a screenshot.

- Your messages, your instructions, and what your Desks answer.
- Files: their contents, their names and their folders.
- Contacts, clients, addresses, prices and deal details.
- Names of Desks, people, rooms, teams, routines, accounts and devices.
- Passwords, keys and tokens, or anything made from them.
- Your email address, your name and your Corso account.

Like any website, `runcorso.ai` sees the internet address a request comes from. Corso does not store it with what you
share.

## Two requests that are not sharing

When it starts, the app asks `runcorso.ai` whether Corso Cloud is on sale (`/api/public/config`), so it knows whether to
show it. It also checks for a new version. Neither carries your name, a Corso id or anything you do in Corso, and the
switches above don't change them.

## Who shares

Only the installed Corso app on your computer. These share nothing by themselves:

- a page in a browser, including a Corso Cloud computer opened in one,
- a Corso Cloud computer or a server you run yourself, even when the Corso app is showing it,
- a copy built for development or testing.

## Usage

A batch goes at most every 15 minutes and once more when you quit: at most 50 events, and at most 400 a day. Each batch
carries:

| Field | What it is |
| --- | --- |
| `install` | A random id made on this computer. It is not made from anything about you or the computer. |
| `deleteHash` | The fingerprint (SHA-256) of a random key that stays on this computer. Only someone holding the key can delete this install's data. |
| `app` | Corso's `version`, `platform` (`desktop`), `os` (such as `darwin`) and `arch` (such as `arm64`). |
| `events` | The events below, each with a random `id`, its `name`, the time (`at`) and its `props`. |

Corso keeps usage for 400 days.

## Events

Every property is a whole number or a word from a fixed list in the app's code (`electron/sharing-events.mjs`). Anything
that is not on its list is sent as `other`.

| Event | When | Properties |
| --- | --- | --- |
| `install_first_open` | Sharing starts on a computer that never ran Corso before | none |
| `app_open` | Corso starts | none |
| `app_active_day` | The first time you use Corso on a day | none |
| `setup_step` | You reach a step of setup | `step`: `meet`, `ai`, `here`, `away`, `access`, `about`, `voice`, `first_job`, `done`, `chief` |
| `setup_done` | You finish setup | none |
| `ai_connected` | You sign in to an AI, or test one | `engine`; `result`: `ok`, `signed_in` or why it failed |
| `desk_created` | You add a Desk | `source`: `blank`, `template`, `preset` |
| `message_sent` | You send a message | `engine` (a room's is `other`) |
| `reply_done` | A reply ends | `engine`; `result`: `ok`, `failed`, `stopped`; `reason` when it wasn't `ok`; `seconds` it took |
| `app_connected` | You connect an app | `app`: one of 24 well-known apps, or `other`; `result`: `connected`, `failed`, `expired`, `timed_out` |
| `routine_ran` | A routine's run ends | `result`: `completed`, `failed`, `missed` |
| `update_seen` | Corso finds a new version | `to`: the version |
| `update_installed` | The first start on a new version | `from`: the version before |
| `server_failed` | Corso could not start its own server | `reason` |
| `page_failed` | Corso's window did not load, or closed by itself | `reason` |
| `cloud_signed_in` | You sign in to Corso Cloud | none |

`engine` is the kind of AI, such as `claude` or `codex`, never the account. `app` is `slack`, `github`, `gmail`,
`googlecalendar`, `googlesheets`, `googledocs`, `googledrive`, `notion`, `linear`, `sentry`, `posthog`, `discord`,
`twitter`, `reddit`, `zapier`, `hubspot`, `salesforce`, `jira`, `asana`, `trello`, `dropbox`, `airtable`, `figma` or
`stripe`.

## Crash reports

When something in Corso breaks, a report goes within a minute or the next time Corso starts: at most 5 in one request and
20 a day. It carries the same `install`, `deleteHash` and `app` as usage, and for each crash:

| Field | What it is |
| --- | --- |
| `id`, `at` | A random id, and the time |
| `where` | `main`, `window` or `server`: the part of Corso it happened in |
| `type` | The kind of error, such as `TypeError` |
| `message` | The error's words, cleaned |
| `frames` | Where in Corso's own code it happened: function, file and line, at most 20 |

An error's words can quote anything, so they are cleaned on this computer before they are kept. Only words from a fixed
list of technical words stay. Everything else, names and numbers included, becomes `…`. A line that is not in Corso's own
files is sent as `outside`, without its path.

Corso keeps a crash for 30 days after it last happened.

## Session summaries

Only while **Session summaries** is on. When a chat with a Desk has had at least two replies and then been quiet for 20
minutes, Corso asks the same AI that answered in it for a short report: whether it worked, what got stuck and what kind of
job it was. The question is always the same, and that AI gets no tools and none of the Desk's memory for it. It reads the
end of the chat, as it already did when it answered, and uses a little of your AI plan. The chat itself is never sent to
Corso.

Then the report is checked on this computer:

1. Names Corso knows (your Desks, people, rooms, files and deals), emails, phone numbers, links, prices, street addresses,
   file names, and MLS and file numbers are taken out.
2. Every word left has to be on a list of plain everyday words. If one isn't, the whole report is dropped.
3. If more than three things had to be taken out, it is dropped too.

What is left is sent on its own, at most three a day:

| Field | What it is |
| --- | --- |
| `app` | As in usage |
| `id`, `deleteHash` | A random id and key fingerprint for this summary only. They are never sent with the install's id, so a summary can't be matched to your usage. |
| `at` | The day, without the time |
| `engine` | The kind of AI |
| `outcome` | `worked`, `partly` or `stuck` |
| `job` | `email`, `calendar`, `listing`, `contract`, `deadlines`, `marketing`, `research`, `documents`, `spreadsheet`, `browser`, `setup`, `planning` or `other` |
| `text` | The checked report, at most 600 characters |

Corso keeps a summary for 30 days.

## Send feedback

**Send feedback** is in the menu under your name. It has nothing to do with the switches: nothing goes until you press
**Send**, and pressing it sends that one message even when everything above is off. The panel shows this list too, filled
in:

| Field | What it is |
| --- | --- |
| `message` | What you wrote, at most 4,000 characters |
| `email` | Only if you want a reply. The app offers the one you signed in with, and leaves the field empty until you press it. |
| `app` | Corso's `version`, your `os` (such as `macOS 15.2`) and `arch` (such as `arm64`) |
| `image` | Only if you add a screenshot: a picture of the Corso window as it was before the panel opened, and of nothing else on your screen |

No logs, chats, files or Desks go with it, and no `install` id, so it can't be matched to your usage. Anything that can
be seen in a screenshot is in it, so you get to cover client details first. What you cover is painted black in the picture
itself before it is sent. The picture without the boxes never leaves your computer.

If sending fails, the app says so and keeps what you wrote until you send it or quit Corso. It never tries again by
itself. Because there is no id, feedback is not in **See what's been shared** and **Delete all** can't find it. If you
left your email, write to us from it and we will delete it.

Corso keeps a screenshot for 30 days and the rest for 180. Only Corso's owner can open them.

In a browser, and on the page of a server you run yourself, **Send feedback** opens our help page instead.

## Deleting

A deletion sends only what is needed to delete: the install's id with its key, or each summary's id with its key.
