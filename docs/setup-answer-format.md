# The Corso answer format

A Corso answer is what a person's online AI writes when they paste in Corso's
prompt (`answerPrompt()` in `shared/setup-answer.ts`). It is plain Markdown a
person can read and edit. Version 1:

```markdown
# Corso answer v1

## About me
- One fact per line.

## How I work
- One fact per line.

## Clients
- One line per client or kind of client.

## Writing
- One fact per line about tone and style.

## Templates
### A short name
The full text.

## Deals
### 123 Main Street, Denver, CO 80202
- Side: buyer, seller or both
- Status: before contract or under contract
- Price: 450000
- Contract date: 2026-11-02
- Closing date: 2026-12-15
- Deadline: Inspection objection | 2026-11-20
- Note: one line

## Regular tasks
### A short name
- When: every Monday at 8:30 am
- Do: what to do, in one or two sentences

End of Corso answer
```

## Rules

- **Marker.** `Corso answer v1` near the top. A higher number is refused. A
  file in Downloads without the marker is never handed over. Pasted text
  without it is read only when at least two of the sections above are there.
- **End line.** Without `End of Corso answer` the answer may be cut off: it can
  still be used, and the preview says so.
- **Any section may be missing**, and unknown ones are ignored. Headings may be
  bold lines, and the whole answer may sit in a code block.
- **Size.** 200,000 characters of text, 400 KB for a file, and a limit for each
  kind of item (`ANSWER_LIMITS`).
- **Dates** need a year: `2026-11-20`, `11/20/2026` or `November 20, 2026`. One
  that can't be read is shown, never guessed.
- **Untrusted.** HTML and hidden characters are removed, secret-looking values
  become `[removed]`, and lines that ask for more access are left out.
- **Nothing is saved until the person ticks it and confirms.** About me and How
  I work become lines of About me; Clients, Writing and Templates become a
  memory note; Deals go through the deal list's own checks; Regular tasks become
  routines that are off and can only read and draft.
