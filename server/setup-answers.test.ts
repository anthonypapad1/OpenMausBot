import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readAnswer } from "../shared/setup-answer.ts";
import { DATA_DIR } from "./config.ts";
import { openDealStore, type DealStore } from "./deals/store.ts";
import { createAnswerWatch, saveAnswer, WATCH_MS, type AnswerHost } from "./setup-answers.ts";
import { sanitizeInput } from "./routine-input.ts";
import type { RoutineInput } from "./routines.ts";
import { thisMachine } from "./setup-import.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { readMemoryTopic, workspaceDir } from "./workspace.ts";

const BOT = "answer-bot";
const TEXT = `# Corso answer v1
## About me
- I'm with Harbor Realty.
- I cover Denver.
## Clients
- The Lees prefer texts.
## Templates
### Showing follow-up
Hi {name},

Thanks for coming.
## Deals
### 123 Main Street, Denver
- Side: buyer
- Price: 450000
- Contract date: 2026-11-02
- Closing date: 2026-12-15
- Deadline: Appraisal | 2026-11-28
### 9 Oak Ave, Denver
- Side: seller
## Regular tasks
### Monday review
- When: Mondays at 8:30 am
- Do: List what is due this week.
### Monthly numbers
- When: the 1st of each month at 9am
- Do: Add up my closings.
End of Corso answer
`;
const keys = (text = TEXT) => { const read = readAnswer(text); return read.ok ? read.answer.items.map(({ key }) => key) : []; };

let dir = "", deals: DealStore, aboutMe = "", made: RoutineInput[] = [];
const host = (): AnswerHost => ({
  aboutMe: () => aboutMe, saveAboutMe: (text) => { aboutMe = text; }, notesBot: () => BOT, deals,
  routines: { list: () => made.map(({ name, botId }) => ({ name, botId })), create: (input) => { sanitizeInput(input, Date.now()); made.push(input); } },
  timeZone: () => "America/Denver",
});
const clear = () => {
  rmSync(workspaceDir(BOT), { recursive: true, force: true });
  for (const name of ["imported-notes.json", "profile-learned.json"]) rmSync(join(DATA_DIR, name), { force: true });
};
beforeEach(() => {
  clear();
  dir = mkdtempSync(join(tmpdir(), "corso-answer-"));
  deals = openDealStore(dir);
  aboutMe = "Brokerage: Harbor\n- I cover Denver.";
  made = [];
});
afterEach(async () => {
  deals.close();
  clear();
  await removeTempDir(dir);
});

describe("saving an answer", () => {
  it("puts each part where it belongs, with routines off and unable to act", () => {
    const done = saveAnswer(host(), { text: TEXT, ai: "chatgpt", keep: keys() })!;
    expect(done).toEqual({ saved: { about: 1, notes: 1, templates: 1, deals: 2, routines: 2 }, already: 1, failed: [] });
    expect(aboutMe).toBe("Brokerage: Harbor\n- I cover Denver.\n- I'm with Harbor Realty.");
    expect(readMemoryTopic(BOT, "from-chatgpt.md")).toContain("## Clients\n> The Lees prefer texts.");
    expect(readMemoryTopic(BOT, "from-chatgpt.md")).toContain("## Template: Showing follow-up\n> Hi {name},\n> Thanks for coming.");
    const saved = deals.list("open").find((deal) => deal.address.startsWith("123"))!;
    expect(saved).toMatchObject({ side: "buyer", price: 450000, status: "under_contract", contractDate: "2026-11-02", closingDate: "2026-12-15" });
    expect(deals.get(saved.id)!.deadlines).toEqual([expect.objectContaining({ label: "Appraisal", dueDate: "2026-11-28", kind: "appraisal" })]);
    expect(deals.list("pre_contract").map((deal) => deal.address)).toEqual(["9 Oak Ave, Denver"]);
    expect(made).toEqual([
      expect.objectContaining({ name: "Monday review", enabled: false, access: "read-and-draft", botId: BOT, schedule: { type: "daily", time: "08:30", weekdays: [1] } }),
      expect.objectContaining({ name: "Monthly numbers", enabled: false, schedule: { type: "cron", expression: "0 9 1 * *", timeZone: "America/Denver" } }),
    ]);
  });

  it("adds nothing the second time", () => {
    saveAnswer(host(), { text: TEXT, ai: "chatgpt", keep: keys() });
    const before = { aboutMe, notes: readMemoryTopic(BOT, "from-chatgpt.md") };
    const again = saveAnswer(host(), { text: TEXT.replace("123 Main Street", "123 main st."), ai: "chatgpt", keep: keys() })!;
    expect(again.saved).toEqual({ about: 0, notes: 0, templates: 0, deals: 0, routines: 0 });
    expect({ aboutMe, notes: readMemoryTopic(BOT, "from-chatgpt.md") }).toEqual(before);
    expect(deals.list("all")).toHaveLength(2);
    expect(made).toHaveLength(2);
  });

  it("saves only what was ticked, and nothing from text that is no answer", () => {
    const done = saveAnswer(host(), { text: TEXT, ai: "grok", keep: ["deals-1", "about-99", "__proto__"] })!;
    expect(done.saved).toEqual({ about: 0, notes: 0, templates: 0, deals: 1, routines: 0 });
    expect(deals.list("all").map((deal) => deal.address)).toEqual(["9 Oak Ave, Denver"]);
    expect(saveAnswer(host(), { text: "hello", ai: null, keep: ["about-0"] })).toBeNull();
  });

  it("names what could not be saved and saves the rest", () => {
    const broken = { ...host(), notesBot: () => null, saveAboutMe: () => { throw new Error("disk"); } };
    const done = saveAnswer(broken, { text: TEXT, ai: "claude", keep: keys() })!;
    expect(done.failed).toEqual(["about", "notes", "templates", "Monday review", "Monthly numbers"]);
    expect(done.saved.deals).toBe(2);
  });
});

describe("watching Downloads for an answer", () => {
  let now = 0;
  const open = () => {
    const real = thisMachine();
    const listed: string[] = [], read: string[] = [];
    const machine = () => ({ ...real, home: dir, fs: { ...real.fs, readdir: (path: string) => { listed.push(path); return real.fs.readdir(path); },
      read: (path: string, ...rest: [number, boolean?, boolean?]) => { read.push(basename(path)); return real.fs.read(path, ...rest); } } });
    return { watch: createAnswerWatch(machine, () => now), listed, read };
  };
  const put = (name: string, text: string, at = now) => {
    writeFileSync(join(dir, "Downloads", name), text);
    utimesSync(join(dir, "Downloads", name), at / 1_000, at / 1_000);
  };
  beforeEach(() => {
    now = Date.parse("2026-11-30T12:00:00Z");
    mkdirSync(join(dir, "Downloads"));
  });

  it("looks at nothing until asked, and stops when told or after a while", () => {
    const { watch, listed } = open();
    put("corso-answer.md", TEXT);
    expect(watch.look()).toEqual({ watching: false, until: 0, found: [] });
    expect(listed).toEqual([]);
    watch.start();
    expect(watch.look().found).toEqual([{ name: "corso-answer.md", modifiedAt: now, text: TEXT }]);
    watch.stop();
    expect(watch.look().found).toEqual([]);
    watch.start();
    now += WATCH_MS + 1;
    const before = listed.length;
    expect(watch.look().watching).toBe(false);
    expect(listed).toHaveLength(before);
  });

  it("hands over only a recent, small, real file that carries the marker", () => {
    const { watch, read } = open();
    watch.start();
    put("old.md", TEXT, now - 60_000);
    put("statement.pdf", TEXT);
    put("notes.md", "# My diary\nCorso is fun");
    put("huge.md", `# Corso answer v1\n${"x".repeat(400_001)}`);
    put(".hidden.md", TEXT);
    writeFileSync(join(dir, "elsewhere.md"), TEXT);
    symlinkSync(join(dir, "elsewhere.md"), join(dir, "Downloads", "linked.md"));
    put("answer (1).md", TEXT, now + 1_000);
    expect(watch.look().found.map(({ name }) => name)).toEqual(["answer (1).md"]);
    expect(read.sort()).toEqual(["answer (1).md", "notes.md"]);
  });
});
