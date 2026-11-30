// "Corso answer": what a person's online AI (ChatGPT, Gemini, Grok, Claude) writes when they paste in answerPrompt(), and
// how it is read back. Readable markdown with a version marker; docs/setup-answer-format.md documents it. The text is
// untrusted: it is only ever read here, shown as plain text and, once the person confirms, saved as notes, facts, deals
// and paused routines. The renderer reads it for the preview and the server reads the same text again before saving, so
// the two must get the same items from the same text: nothing here may depend on the machine or the clock.
import { plainText, stripSecrets, widensAccess } from "./import-safety.ts";

export const ANSWER_VERSION = 1;
export const ANSWER_MAX_CHARS = 200_000;
/** Enough for ANSWER_MAX_CHARS of English; a file above it is not opened. */
export const ANSWER_FILE_MAX_BYTES = 400_000;
export const ANSWER_FILE = /\.(?:md|markdown|txt)$/i;

const MARKER = /^[ \t#>*_`-]*corso answer\s*[,:]?\s*v(?:ersion)?\s*(\d{1,3})\b/im;
const END = /^[ \t#>*_`-]*end of corso answer\b/im;

export const ANSWER_LIMITS = { about: 40, notes: 80, templates: 20, deals: 40, deadlines: 20, dealNotes: 10, routines: 15, line: 400, template: 4_000, task: 1_500 } as const;

/** Past this a line is not read: the patterns below are not run over more. */
const LINE_READ = 4_000;

export type OnlineAi = "chatgpt" | "claude" | "gemini" | "grok";
export const ONLINE_AIS: ReadonlyArray<{ id: OnlineAi; name: string; url: string }> = [
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/" },
  { id: "claude", name: "Claude", url: "https://claude.ai/new" },
  { id: "gemini", name: "Gemini", url: "https://gemini.google.com/app" },
  { id: "grok", name: "Grok", url: "https://grok.com/" },
];
export const isOnlineAi = (value: unknown): value is OnlineAi => ONLINE_AIS.some((ai) => ai.id === value);

export function answerPrompt(): string {
  return `I work in real estate and I am setting up a new assistant called Corso. Please write down what you already know about me and my business, so I don't have to explain it all again.

Use your saved memory and our past chats. Write only what you really know. If you don't know something, leave it out. Don't guess, and don't make up names, dates or prices.

Leave out every password, code, API key, account number, Social Security number and card number. For clients, keep to what helps me serve them: how they like to be contacted, what they are looking for and their timing. Leave out health, money troubles, family matters and anything about who they are that does not belong in a business file.

If you can make a file, save your answer as corso-answer.md and give me the file. Otherwise put the whole answer in one code block. Use exactly these headings and keep the first and last lines as they are:

# Corso answer v${ANSWER_VERSION}

## About me
- One fact per line: my name, brokerage, role, license state, market and specialties.

## How I work
- One fact per line: hours, tools, vendors I use, how I like to be told things, things I always or never do.

## Clients
- One line per client or kind of client: what they want and how they like to be contacted.

## Writing
- One fact per line about my tone and style.

## Templates
### A short name for the template
The full text of an email, text message, listing description or checklist I reuse.

## Deals
### The full street address
- Side: buyer, seller or both
- Status: before contract or under contract
- Price: 450000
- Contract date: YYYY-MM-DD
- Closing date: YYYY-MM-DD
- Deadline: Inspection objection | YYYY-MM-DD
- Note: one line about where it stands
(List only deals that are still active. Repeat the Deadline line for each date.)

## Regular tasks
### A short name for the task
- When: every weekday at 8:00 am
- Do: what I ask for, in one or two sentences

End of Corso answer
`;
}

export type AnswerGroup = "about" | "notes" | "templates" | "deals" | "routines";
export const ANSWER_GROUPS: readonly AnswerGroup[] = ["about", "notes", "templates", "deals", "routines"];

export interface AnswerDeadline { label: string; date: string; time?: string; kind: string }
export interface AnswerDeal {
  address: string;
  side?: "buyer" | "seller" | "both";
  status: "pre_contract" | "under_contract";
  price?: number;
  contractDate?: string;
  closingDate?: string;
  deadlines: AnswerDeadline[];
  notes: string[];
  /** Dates as written that could not be read: shown, never guessed. */
  unread: string[];
}
export type AnswerWhen = { time: string; weekdays: number[] } | { time: string; monthDay: number };
/** `timeGuessed`: the answer said no time or day this can read, so the default is shown for the person to change. */
export interface AnswerRoutine { name: string; task: string; when: AnswerWhen; said: string; timeGuessed: boolean }

export type AnswerItem = { key: string } & (
  | { group: "about"; text: string }
  | { group: "notes"; section: "clients" | "writing"; text: string }
  | { group: "templates"; name: string; text: string }
  | { group: "deals"; deal: AnswerDeal }
  | { group: "routines"; routine: AnswerRoutine }
);

export interface ParsedAnswer {
  items: AnswerItem[];
  /** The end line is there: without it the answer may have been cut off. */
  complete: boolean;
  /** Secret-looking values taken out, lines that asked for more access left out, and items past the limits. */
  removed: { secrets: number; access: number; over: number };
}

export type AnswerProblem = "empty" | "tooLarge" | "notAnswer" | "newer" | "nothing";
export type AnswerReading = { ok: true; answer: ParsedAnswer } | { ok: false; problem: AnswerProblem };

/** The text says it is one of ours, near its top: what a file must do before anything else about it is looked at. */
export function hasAnswerMarker(text: string): boolean {
  return MARKER.test(text.slice(0, 2_000));
}

type Section = "about" | "work" | "clients" | "writing" | "templates" | "deals" | "routines" | "other";
const SECTIONS: ReadonlyArray<[RegExp, Section]> = [
  [/^about (?:me|you)$/, "about"],
  [/^how (?:i|you) work$/, "work"],
  [/^clients?(?: preferences)?$/, "clients"],
  [/^(?:writing|tone|writing style|tone and style)$/, "writing"],
  [/^templates?$/, "templates"],
  [/^(?:active )?deals?$/, "deals"],
  [/^(?:regular tasks?|routines?)$/, "routines"],
];

const tidy = (line: string) => line.replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
const HEADING = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const BOLD_LINE = /^\s*(?:\*\*|__)(.+?)(?:\*\*|__)\s*:?\s*$/;
const BULLET = /^\s*(?:[-*•·–]|\d{1,3}[.)])\s+/;
const BLANK = /^(?:none|n\/?a|unknown|not (?:known|sure|applicable|available)|nothing(?: yet)?|no (?:active )?deals?|no (?:known )?\w+|tbd|-+)[.!]?$/i;
/** A line of answerPrompt()'s own that an AI left in place of an answer. */
const ECHOED = /^(?:one (?:fact|line) per|list only deals|the full (?:text|street)|a short name for the|what i ask for, in one|what they want and how)/i;

function sectionOf(title: string): Section | null {
  const name = tidy(title).replace(/[:.]+$/, "").toLowerCase();
  return SECTIONS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

function isDate(year: number, month: number, day: number): string | null {
  const at = new Date(Date.UTC(year, month - 1, day));
  if (year < 2000 || year > 2100 || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A date with its year, as YYYY-MM-DD; null for anything that would have to be guessed. */
export function readDate(text: string): string | null {
  const iso = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(text);
  if (iso) return isDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const slashed = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(text);
  if (slashed) return isDate(Number(slashed[3]), Number(slashed[1]), Number(slashed[2]));
  const worded = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(text);
  const month = worded ? MONTHS.indexOf(worded[1]!.slice(0, 3).toLowerCase()) : -1;
  return worded && month >= 0 ? isDate(Number(worded[3]), month + 1, Number(worded[2])) : null;
}

/** "8:00 am", "8am", "17:30", "noon" as HH:MM. */
export function readTime(text: string): string | null {
  if (/\bnoon\b/i.test(text)) return "12:00";
  const match = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b/i.exec(text) ?? /\b(\d{1,2}):(\d{2})\b/.exec(text);
  if (!match) return null;
  const half = match[3]?.toLowerCase(), minutes = Number(match[2] ?? "0");
  let hours = Number(match[1]);
  if (half && (hours < 1 || hours > 12)) return null;
  if (half === "p" && hours < 12) hours += 12;
  if (half === "a" && hours === 12) hours = 0;
  return hours > 23 || minutes > 59 ? null : `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export function readWhen(text: string): { when: AnswerWhen; guessed: boolean } {
  const time = readTime(text), at = time ?? "08:00";
  const monthly = /\b(?:month|monthly)\b/i.test(text) ? /\b(\d{1,2})(?:st|nd|rd|th)\b/.exec(text) ?? (/\bfirst\b/i.test(text) ? ["", "1"] : null) : null;
  if (monthly && Number(monthly[1]) >= 1 && Number(monthly[1]) <= 28) return { when: { time: at, monthDay: Number(monthly[1]) }, guessed: time === null };
  const named = DAYS.flatMap((day, index) => (new RegExp(`\\b${day}(?:s|nes|rs|ur)?(?:days?)?\\b`, "i").test(text) ? [index] : []));
  const weekdays = named.length ? named
    : /\bweekdays?\b|\bworkdays?\b|\bbusiness days?\b/i.test(text) ? [1, 2, 3, 4, 5]
      : /\b(?:every ?day|daily|each day|every (?:morning|evening|night|afternoon)|each (?:morning|evening))\b/i.test(text) ? [0, 1, 2, 3, 4, 5, 6] : null;
  return { when: { time: at, weekdays: weekdays ?? [1, 2, 3, 4, 5] }, guessed: time === null || weekdays === null };
}

const KINDS: ReadonlyArray<[RegExp, string]> = [
  [/inspection.*resol/i, "inspection_resolution"], [/inspection/i, "inspection_objection"], [/apprais/i, "appraisal"],
  [/loan|financ|mortgage/i, "loan"], [/title/i, "title"], [/earnest/i, "earnest_money"], [/clos|settle/i, "closing"],
];
const DATE_AT_END = /[\s|,:;(–—-]*((?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})(?:\s*(?:at|,|@)?\s*\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?)?)\s*\)?\s*$/;

export function readAnswer(raw: unknown): AnswerReading {
  if (typeof raw !== "string" || !raw.trim()) return { ok: false, problem: "empty" };
  if (raw.length > ANSWER_MAX_CHARS) return { ok: false, problem: "tooLarge" };
  const marker = MARKER.exec(raw.slice(0, 2_000));
  if (marker && Number(marker[1]) > ANSWER_VERSION) return { ok: false, problem: "newer" };
  const complete = END.test(raw);
  const { text, removed: secrets } = stripSecrets(plainText(raw));
  const removed = { secrets, access: 0, over: 0 };

  const items: AnswerItem[] = [];
  const counts: Record<AnswerGroup, number> = { about: 0, notes: 0, templates: 0, deals: 0, routines: 0 };
  const seen = new Set<string>();
  const add = (group: AnswerGroup, identity: string, item: (key: string) => AnswerItem) => {
    const same = `${group}\n${identity.toLowerCase()}`;
    if (seen.has(same)) return;
    if (counts[group] >= ANSWER_LIMITS[group]) { removed.over += 1; return; }
    seen.add(same);
    items.push(item(`${group}-${counts[group]}`));
    counts[group] += 1;
  };
  const asks = (line: string) => { if (!widensAccess(line)) return false; removed.access += 1; return true; };
  const clip = (value: string, max: number) => (value.length <= max ? value : `${value.slice(0, max - 1).trimEnd()}…`);

  let section: Section | null = null as Section | null, sections = 0;
  // What is being read now; at most one is set.
  const at: { template: { name: string; lines: string[] } | null; deal: DraftDeal | null; routine: { name: string; when: string; task: string } | null } =
    { template: null, deal: null, routine: null };

  const closeOpen = () => {
    const { template, deal, routine } = at;
    at.template = at.deal = at.routine = null;
    if (template) {
      const body = clip(template.lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(), ANSWER_LIMITS.template);
      if (body && !ECHOED.test(body)) add("templates", template.name, (key) => ({ key, group: "templates", name: template.name, text: body }));
    }
    // A deal that is over is not one to work.
    if (deal && deal.said !== "over") {
      const { said, ...rest } = deal;
      const kept: AnswerDeal = { ...rest, status: said ?? (rest.contractDate ? "under_contract" : "pre_contract") };
      add("deals", addressIdentity(kept.address), (key) => ({ key, group: "deals", deal: kept }));
    }
    if (routine?.task && !ECHOED.test(routine.task)) {
      const { name, task, when: said } = routine;
      const read = readWhen(said);
      add("routines", name, (key) => ({ key, group: "routines", routine: { name, task, when: read.when, said, timeGuessed: read.guessed } }));
    }
  };
  const open = (title: string) => {
    closeOpen();
    const name = clip(tidy(title).replace(/:$/, ""), 120);
    if (!name || BLANK.test(name) || ECHOED.test(name) || asks(name)) return;
    if (section === "templates") at.template = { name, lines: [] };
    else if (section === "deals" && /\d/.test(name)) at.deal = { address: name, status: "pre_contract", deadlines: [], notes: [], unread: [] };
    else if (section === "routines") at.routine = { name: clip(name, 80), when: "", task: "" };
  };

  for (const whole of text.split("\n")) {
    const line = whole.slice(0, LINE_READ);
    if (END.test(line)) break;
    if (MARKER.test(line) || /^\s*(?:```|~~~)/.test(line)) continue;
    const heading = HEADING.exec(line), bold = heading ? null : BOLD_LINE.exec(line);
    const title = heading?.[2] ?? bold?.[1];
    const named = title === undefined ? null : sectionOf(title);
    if (title !== undefined && named) {
      closeOpen();
      section = named;
      sections += 1;
      continue;
    }
    if (title !== undefined && (section === "templates" || section === "deals" || section === "routines")) {
      open(title);
      continue;
    }
    if (heading) {
      // An unknown section's lines belong to nothing here.
      if (heading[1]!.length <= 2) { closeOpen(); section = "other"; }
      continue;
    }
    if (at.template) {
      if (at.template.lines.join("\n").length < ANSWER_LIMITS.template && !asks(line)) at.template.lines.push(line.trimEnd());
      continue;
    }
    if (section === null || section === "other") continue;
    const value = tidy(line.replace(BULLET, ""));
    if (!value || BLANK.test(value) || ECHOED.test(value) || /^\(.*\)$/.test(value) || asks(value)) continue;
    if (section === "about" || section === "work") {
      add("about", value, (key) => ({ key, group: "about", text: clip(value, ANSWER_LIMITS.line) }));
      continue;
    }
    if (section === "clients" || section === "writing") {
      const kind = section;
      add("notes", value, (key) => ({ key, group: "notes", section: kind, text: clip(value, ANSWER_LIMITS.line) }));
      continue;
    }
    const field = /^([A-Za-z][A-Za-z ]{1,24}?)\s*:\s*(.*)$/.exec(value);
    const fieldName = field?.[1]?.toLowerCase().trim() ?? "", said = field?.[2]?.trim() ?? "";
    if (section === "deals") {
      if (/^(?:address|property)$/.test(fieldName)) open(said);
      else if (at.deal) readDealLine(at.deal, fieldName, said, value, clip);
      continue;
    }
    if (section === "routines" && at.routine) {
      if (fieldName === "when") at.routine.when = clip(said, 120);
      else at.routine.task = clip([at.routine.task, fieldName === "do" ? said : value].filter(Boolean).join(" "), ANSWER_LIMITS.task);
    }
  }
  closeOpen();

  // Without the first line, only an answer whose own sections came along is one of ours.
  if (!marker && sections < 2) return { ok: false, problem: "notAnswer" };
  if (!items.length) return { ok: false, problem: marker || sections ? "nothing" : "notAnswer" };
  return { ok: true, answer: { items, complete, removed } };
}

/** `said`: the status the answer gave, when it gave one. */
type DraftDeal = AnswerDeal & { said?: AnswerDeal["status"] | "over" };

function readDealLine(deal: DraftDeal, field: string, said: string, line: string, clip: (value: string, max: number) => string): void {
  if (!said && field) return;
  if (field && BLANK.test(said)) return;
  const dated = (set: (date: string) => void) => {
    const date = readDate(said);
    if (date) set(date);
    else if (!/YYYY/i.test(said) && deal.unread.length < 5) deal.unread.push(clip(line, 120));
  };
  if (field === "side") {
    const side = said.toLowerCase();
    if (/both|dual/.test(side)) deal.side = "both";
    else if (/sell|list/.test(side) && !/buy/.test(side)) deal.side = "seller";
    else if (/buy/.test(side) && !/sell/.test(side)) deal.side = "buyer";
  } else if (field === "status") deal.said = /clos(?:ed|ing is done)|cancel|terminat|fell through|withdrawn|expired/i.test(said) ? "over" : /under|pending|escrow/i.test(said) ? "under_contract" : "pre_contract";
  else if (field === "price") {
    const price = /^\$?\s*([\d,]+(?:\.\d+)?)\s*(k|m)?\b/i.exec(said);
    const amount = price ? Number(price[1]!.replace(/,/g, "")) * (price[2]?.toLowerCase() === "m" ? 1_000_000 : price[2] ? 1_000 : 1) : NaN;
    if (Number.isFinite(amount) && amount > 0 && amount <= 1_000_000_000) deal.price = Math.round(amount);
  } else if (/^contract date$|^(?:mutual )?acceptance(?: date)?$/.test(field)) dated((date) => { deal.contractDate = date; });
  else if (/^clos(?:ing|e)(?: date)?$/.test(field)) dated((date) => { deal.closingDate = date; });
  else if (/deadline/.test(field)) {
    const end = DATE_AT_END.exec(said);
    const date = end ? readDate(end[1]!) : null;
    const label = end ? tidy(said.slice(0, end.index)).replace(/[\s|,:;(–—-]+$/, "") : "";
    if (!date || !label) { if (!/YYYY/i.test(said) && deal.unread.length < 5) deal.unread.push(clip(line, 120)); }
    else if (deal.deadlines.length < ANSWER_LIMITS.deadlines && !deal.deadlines.some((one) => one.date === date && one.label === label)) {
      const time = readTime(end![1]!.replace(/\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4}/, ""));
      deal.deadlines.push({ label: clip(label, 200), date, ...(time ? { time } : {}), kind: KINDS.find(([pattern]) => pattern.test(label))?.[1] ?? "other" });
    }
  } else if (deal.notes.length < ANSWER_LIMITS.dealNotes) {
    const note = /^notes?$/.test(field) ? said : line;
    if (note) deal.notes.push(clip(note, ANSWER_LIMITS.line));
  }
}

/** The same address however it was typed: case, punctuation and the usual short words. */
export function addressIdentity(address: string): string {
  const SHORT: Record<string, string> = { street: "st", avenue: "ave", drive: "dr", road: "rd", lane: "ln", court: "ct", boulevard: "blvd", circle: "cir", place: "pl", north: "n", south: "s", east: "e", west: "w", apartment: "apt", suite: "ste" };
  return address.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").map((word) => SHORT[word] ?? word).join(" ");
}

/** What one save did: how many of each were kept, how many were already here, and what could not be saved. */
export interface AnswerSaved {
  saved: Record<AnswerGroup, number>;
  already: number;
  /** Names of deals, routines or groups that were not saved, in the person's own words. */
  failed: string[];
}

/** A file an online AI made, found in Downloads while the person was waiting for it. */
export interface FoundAnswer { name: string; modifiedAt: number; text: string }
export interface AnswerWatch { watching: boolean; until: number; found: FoundAnswer[] }
