// What an online AI wrote about the person (shared/setup-answer.ts), coming back: the Downloads watch that notices the
// file they asked for, and saving the parts they ticked. Saving reads the same text again here, so a client names items
// by key and never supplies what is saved.
import { join } from "node:path";

import {
  addressIdentity, ANSWER_FILE, ANSWER_FILE_MAX_BYTES, hasAnswerMarker, ONLINE_AIS, readAnswer,
  type AnswerGroup, type AnswerItem, type AnswerRoutine, type AnswerSaved, type AnswerWatch, type FoundAnswer, type OnlineAi,
} from "../shared/setup-answer.ts";
import { redactSecretsInText } from "./redact.ts";
import { deadlineSaveInput, dealSaveInput } from "./deals/inputs.ts";
import type { DealStore } from "./deals/store.ts";
import { addNotes, type NoteSection } from "./imported-notes.ts";
import { factIdentity } from "./memory-entries.ts";
import { appendAboutMe, isForgotten } from "./profile-learned.ts";
import type { RoutineInput } from "./routines.ts";
import { utf8, type SetupMachine } from "./setup-import.ts";

export interface AnswerHost {
  aboutMe(): string;
  saveAboutMe(text: string): void;
  /** The bot that keeps the notes and gets the paused routines; null while there is none. */
  notesBot(): string | null;
  deals: Pick<DealStore, "list" | "saveDeal" | "saveDeadline">;
  routines: { list(): ReadonlyArray<{ name: string; botId: string }>; create(input: RoutineInput): unknown };
  timeZone(): string;
}

type Of<G extends AnswerGroup> = Extract<AnswerItem, { group: G }>;

function schedule(routine: AnswerRoutine, timeZone: string): RoutineInput["schedule"] {
  const { when } = routine;
  if ("weekdays" in when) return { type: "daily", time: when.time, weekdays: when.weekdays };
  const [hours, minutes] = when.time.split(":").map(Number);
  return { type: "cron", expression: `${minutes} ${hours} ${when.monthDay} * *`, timeZone };
}

/** Saves the items named in `keep`. Each kind is saved on its own: one that fails is named and the rest go in. Null when
 * the text is not an answer. Saving the same answer again adds nothing. */
export function saveAnswer(host: AnswerHost, input: { text: string; ai: OnlineAi | null; keep: readonly string[] }): AnswerSaved | null {
  const reading = readAnswer(input.text);
  if (!reading.ok) return null;
  const keep = new Set(input.keep);
  const items = reading.answer.items.filter((item) => keep.has(item.key));
  const of = <G extends AnswerGroup>(group: G) => items.filter((item): item is Of<G> => item.group === group);
  const out: AnswerSaved = { saved: { about: 0, notes: 0, templates: 0, deals: 0, routines: 0 }, already: 0, failed: [] };

  const facts = of("about");
  if (facts.length) {
    const current = host.aboutMe();
    const known = new Set(current.split("\n").map((line) => factIdentity(line.replace(/^\s*[-*]\s+/, ""))));
    const fresh = facts.map((item) => redactSecretsInText(item.text)).filter((text) => {
      const identity = factIdentity(text);
      if (!identity || known.has(identity) || isForgotten(text)) return false;
      known.add(identity);
      return true;
    });
    const next = appendAboutMe(current, fresh.map((text) => `- ${text}`));
    if (next === null) out.failed.push("about");
    else {
      out.already += facts.length - fresh.length;
      try {
        if (fresh.length) host.saveAboutMe(next);
        out.saved.about = fresh.length;
      } catch { out.failed.push("about"); }
    }
  }

  const bot = host.notesBot();
  const ai = ONLINE_AIS.find((one) => one.id === input.ai);
  const topic = ai ? `from-${ai.id}.md` : "from-online-ai.md", name = ai?.name ?? "another AI";
  const addLines = (group: "notes" | "templates", sections: NoteSection[], count: number) => {
    if (!count) return;
    if (!bot) { out.failed.push(group); return; }
    try {
      const { added, leftOut } = addNotes(bot, topic, name, sections);
      if (leftOut) out.failed.push(group);
      if (!added && !leftOut) out.already += count;
      else if (added) out.saved[group] = count;
    } catch { out.failed.push(group); }
  };
  const notes = of("notes");
  addLines("notes", ([["clients", "Clients"], ["writing", "Writing"]] as const).map(([section, title]) =>
    ({ title, lines: notes.filter((item) => item.section === section).map((item) => item.text) })), notes.length);
  const templates = of("templates");
  addLines("templates", templates.map((item) => ({ title: `Template: ${item.name}`, lines: item.text.split("\n").filter((line) => line.trim()) })), templates.length);

  const addresses = new Set(of("deals").length ? host.deals.list("all").map((deal) => addressIdentity(deal.address)) : []);
  for (const { deal } of of("deals")) {
    const identity = addressIdentity(deal.address);
    if (addresses.has(identity)) { out.already += 1; continue; }
    const fields = dealSaveInput.safeParse({
      address: deal.address, side: deal.side, status: deal.status, price: deal.price, contract_date: deal.contractDate, closing_date: deal.closingDate,
      notes: [...deal.notes, `Brought in from ${name}. Check it against the contract.`].join("\n").slice(0, 4_000),
    });
    if (!fields.success) { out.failed.push(deal.address); continue; }
    try {
      const saved = host.deals.saveDeal(fields.data);
      addresses.add(identity);
      out.saved.deals += 1;
      let missed = false;
      for (const one of deal.deadlines) {
        const deadline = deadlineSaveInput.safeParse({ deal_id: saved.id, label: one.label, due_date: one.date, due_time: one.time, kind: one.kind });
        if (deadline.success) host.deals.saveDeadline(deadline.data);
        else missed = true;
      }
      if (missed) out.failed.push(deal.address);
    } catch { out.failed.push(deal.address); }
  }

  for (const { routine } of of("routines")) {
    if (!bot) { out.failed.push(routine.name); continue; }
    if (host.routines.list().some((one) => one.botId === bot && one.name.trim().toLowerCase() === routine.name.toLowerCase())) { out.already += 1; continue; }
    try {
      // Security: the task is another AI's text, so it starts off and can read and draft but not act until the person changes it.
      host.routines.create({ name: routine.name, prompt: routine.task, botId: bot, enabled: false, access: "read-and-draft", overlap: "skip", schedule: schedule(routine, host.timeZone()) });
      out.saved.routines += 1;
    } catch { out.failed.push(routine.name); }
  }
  return out;
}

export const WATCH_MS = 30 * 60_000;
/** A download may carry the second it started, a little before the watch did. */
const EARLY_MS = 5_000;
const MAX_FILES = 12;
const LISTED = 5_000;

/** Looks in Downloads for an answer, only while the person waits for one they asked for. Security: until `start` nothing
 * is listed, and it ends by itself; a file is handed over only when it is a small regular file saved since then whose
 * text carries the answer's marker. */
export function createAnswerWatch(machine: () => SetupMachine, now: () => number = Date.now) {
  let since = 0, until = 0;
  const watching = () => now() < until;
  function find(): FoundAnswer[] {
    const { fs, home } = machine();
    const folder = join(home, "Downloads");
    if (!fs.lstat(folder)?.isDirectory()) return [];
    const recent = (fs.readdir(folder) ?? []).slice(0, LISTED).filter((name) => ANSWER_FILE.test(name) && !name.startsWith(".")).flatMap((name) => {
      const info = fs.lstat(join(folder, name));
      return info?.isFile() && info.nlink === 1 && info.size > 0 && info.size <= ANSWER_FILE_MAX_BYTES && info.mtimeMs >= since - EARLY_MS && info.mtimeMs <= now() + EARLY_MS
        ? [{ name, modifiedAt: info.mtimeMs }] : [];
    }).sort((a, b) => b.modifiedAt - a.modifiedAt).slice(0, MAX_FILES);
    return recent.flatMap(({ name, modifiedAt }) => {
      const bytes = fs.read(join(folder, name), ANSWER_FILE_MAX_BYTES, false, true);
      const text = bytes ? utf8(bytes) : null;
      return text !== null && hasAnswerMarker(text) ? [{ name, modifiedAt, text }] : [];
    });
  }
  return {
    start(): AnswerWatch {
      if (!watching()) since = now();
      until = now() + WATCH_MS;
      return { watching: true, until, found: [] };
    },
    look(): AnswerWatch {
      return watching() ? { watching: true, until, found: find() } : { watching: false, until: 0, found: [] };
    },
    stop(): AnswerWatch {
      until = 0;
      return { watching: false, until: 0, found: [] };
    },
  };
}
