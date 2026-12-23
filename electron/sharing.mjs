// What this install shares with Corso, and nothing else that leaves it: the choices, what waits to be sent, the exact
// contents sent in the last 30 days, and the deletions Corso still owes. The one address is Corso's own website.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { sharedEvent } from "./sharing-events.mjs";
import { shareableNote } from "./sharing-note.mjs";
import { scrubCrash } from "./sharing-scrub.mjs";

export const SHARING_URL = "https://runcorso.ai/api/app/";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const USAGE_EVERY_MS = 15 * MINUTE;
export const RETRY_MS = 15 * MINUTE;
export const CRASH_AFTER_MS = 15_000;
export const LOG_DAYS = 30;
/** The website drops notes after this, so their delete keys are not needed longer. */
const NOTE_KEPT_DAYS = 31;
const SEND_TIMEOUT_MS = 10_000;
export const QUIT_WAIT_MS = 1_500;
export const LIMITS = Object.freeze({ events: 200, eventsADay: 400, batch: 50, crashes: 10, crashesADay: 20, crashBatch: 5, notes: 3, notesADay: 3, body: 60 * 1024 });
const ASK_AFTER = Object.freeze({ replies: 10, days: 2 });

/** EU, EEA, UK and Switzerland, with the territories whose own region codes fall under the same rules. */
const ASKS_FIRST = new Set(("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH "
  + "AX GF GP MF MQ RE YT IC EA GI GG JE IM UK EL").split(" "));
/** Usage and crash sharing starts on only where the computer's region is known and outside those. */
export const sharesByDefault = region => typeof region === "string" && /^[A-Z]{2}$/.test(region) && !ASKS_FIRST.has(region);

const UUID = /^[0-9a-f-]{36}$/;
const KEY = /^[A-Za-z0-9_-]{43}$/;
const newKey = () => randomBytes(32).toString("base64url");
const hashOf = key => createHash("sha256").update(key).digest("hex");
const list = value => (Array.isArray(value) ? value : []);
const number = value => (Number.isFinite(value) ? value : 0);
const dayOf = ms => { const at = new Date(ms); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`; };

const parseBatch = value => (value && typeof value === "object" && UUID.test(value.id) && typeof value.body === "string" ? { id: value.id, body: value.body } : null);
const parseNoteKeys = value => list(value).filter(note => UUID.test(note?.id) && KEY.test(note?.deleteKey)).map(({ id, deleteKey, at }) => ({ id, deleteKey, at: number(at) }));

function parseState(raw) {
  const saved = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const install = UUID.test(saved.install?.id) && KEY.test(saved.install?.deleteKey) ? { id: saved.install.id, deleteKey: saved.install.deleteKey } : null;
  return {
    usage: saved.noticed === true && typeof saved.usage === "boolean" ? saved.usage : null,
    noticed: saved.noticed === true && typeof saved.usage === "boolean",
    notes: saved.notes === true,
    notesAsked: saved.notesAsked === true || saved.notes === true,
    newInstall: typeof saved.newInstall === "boolean" ? saved.newInstall : null,
    install,
    activeDay: typeof saved.activeDay === "string" ? saved.activeDay : "",
    updateSeen: typeof saved.updateSeen === "string" ? saved.updateSeen : "",
    lastUsageAt: number(saved.lastUsageAt),
    replies: { count: number(saved.replies?.count), days: list(saved.replies?.days).filter(day => typeof day === "string").slice(0, ASK_AFTER.days) },
    today: { day: typeof saved.today?.day === "string" ? saved.today.day : "", events: number(saved.today?.events), crashes: number(saved.today?.crashes), notes: number(saved.today?.notes) },
    waiting: { events: list(saved.waiting?.events).slice(-LIMITS.events), crashes: list(saved.waiting?.crashes).slice(-LIMITS.crashes), notes: list(saved.waiting?.notes).slice(-LIMITS.notes) },
    sending: { usage: parseBatch(saved.sending?.usage), crash: parseBatch(saved.sending?.crash), note: parseBatch(saved.sending?.note) },
    noteKeys: parseNoteKeys(saved.noteKeys),
    deletions: list(saved.deletions).flatMap(owed => {
      if (UUID.test(owed?.install) && KEY.test(owed?.deleteKey)) return [{ install: owed.install, deleteKey: owed.deleteKey }];
      const notes = parseNoteKeys(owed?.notes).map(({ id, deleteKey }) => ({ id, deleteKey }));
      return notes.length ? [{ notes }] : [];
    }),
  };
}

const parseLog = raw => list(raw?.sent).filter(entry => UUID.test(entry?.id) && ["usage", "crash", "note"].includes(entry.kind) && typeof entry.body === "string" && Number.isFinite(entry.at))
  .map(({ id, kind, at, body, arrived }) => ({ id, kind, at, body, arrived: arrived === true }));

/**
 * `state`, `log`: `{ read, write }` JSON files; write throws when it can't. `fetch`: the app's own, with no cookies.
 * `allowed`: false in development builds and tests, where choices are kept but nothing is recorded or sent.
 * `region()`: the computer's region code, "" when unknown. `optedOut`: an older version's switch was turned off here.
 * `keepChoice(on)`: also keeps the usage choice outside `state`, so a lost state file can't undo an opt-out.
 * `newInstall`: this computer never ran the app before. `updatedFrom`: the version it ran last, when it was another.
 */
export function createSharing({
  state: stateFile, log: logFile, fetch, allowed, app, region, optedOut = false, keepChoice = () => {}, newInstall = false, updatedFrom = null,
  now = Date.now, onChange = () => {}, onNotes = () => {}, setTimer = setTimeout, clearTimer = clearTimeout,
}) {
  let raw = null;
  try { raw = stateFile.read(); } catch {}
  const state = parseState(raw);
  state.newInstall ??= newInstall;
  if (state.usage === null && optedOut) Object.assign(state, { usage: false, noticed: true });
  let started = false;
  let openCounted = false;
  let quitting = false;
  const crashesSeen = new Set();
  const timers = new Map();
  let aborter = null;
  let chain = Promise.resolve();

  const save = () => { try { stateFile.write(state); return true; } catch { return false; } };
  const readLog = () => { try { return parseLog(logFile.read()).filter(entry => entry.at > now() - LOG_DAYS * DAY); } catch { return []; } };
  const writeLog = sent => logFile.write({ sent });
  const usageOn = () => allowed && state.noticed && state.usage === true;
  const notesOn = () => allowed && state.notes;

  const view = () => ({
    sends: allowed,
    noticed: state.noticed,
    usage: state.usage ?? sharesByDefault(region()),
    notes: state.notes,
    askNotes: usageOn() && !state.notesAsked && state.replies.count >= ASK_AFTER.replies && state.replies.days.length >= ASK_AFTER.days,
    deleting: state.deletions.length > 0,
  });
  const changed = () => { save(); try { onChange(view()); } catch {} };

  function plan(kind, delay) {
    if (!allowed || !started || quitting || timers.has(kind)) return;
    const timer = setTimer(() => { timers.delete(kind); void run(kind); }, Math.max(0, delay));
    timer?.unref?.();
    timers.set(kind, timer);
  }
  const planUsage = () => plan("usage", Math.max(MINUTE, state.lastUsageAt + USAGE_EVERY_MS - now()));

  function countToday(kind, limit) {
    const day = dayOf(now());
    if (state.today.day !== day) state.today = { day, events: 0, crashes: 0, notes: 0 };
    if (state.today[kind] >= limit) return false;
    state.today[kind]++;
    return true;
  }

  function record(name, props) {
    if (!usageOn()) return;
    const event = sharedEvent(name, props);
    if (!event || !countToday("events", LIMITS.eventsADay)) return;
    state.waiting.events = [...state.waiting.events, { id: randomUUID(), name: event.name, at: new Date(now()).toISOString(), props: event.props }].slice(-LIMITS.events);
    save();
    planUsage();
  }

  function crash(where, { type, message, stack } = {}) {
    if (!usageOn()) return;
    const found = scrubCrash({ where, type, message, stack });
    const same = JSON.stringify([found.where, found.type, found.message, found.frames[0] ?? ""]);
    if (crashesSeen.has(same) || !countToday("crashes", LIMITS.crashesADay)) return;
    crashesSeen.add(same);
    state.waiting.crashes = [...state.waiting.crashes, { id: randomUUID(), at: new Date(now()).toISOString(), ...found }].slice(-LIMITS.crashes);
    save();
    plan("crash", CRASH_AFTER_MS);
  }

  /** What this launch counts once sharing is on: at its start, or the moment the person agrees. */
  function countLaunch() {
    if (!usageOn() || !started) return;
    if (state.newInstall) { state.newInstall = false; record("install_first_open"); }
    if (openCounted) return;
    openCounted = true;
    record("app_open");
    if (updatedFrom) record("update_installed", { from: updatedFrom });
  }

  function active() {
    const day = dayOf(now());
    if (!usageOn() || !started || state.activeDay === day) return;
    state.activeDay = day;
    record("app_active_day");
  }

  /** The next batch, kept word for word until it is answered, so a retry and the log are the same bytes. */
  function nextBatch(kind) {
    if (state.sending[kind]) return state.sending[kind];
    let body = null;
    if (kind === "note") {
      const [note, ...rest] = state.waiting.notes;
      if (!note) return null;
      state.waiting.notes = rest;
      body = JSON.stringify({ app, notes: [note] });
    } else {
      const [queue, limit] = kind === "usage" ? ["events", LIMITS.batch] : ["crashes", LIMITS.crashBatch];
      let batch = state.waiting[queue].slice(0, limit);
      if (!batch.length) return null;
      state.install ??= { id: randomUUID(), deleteKey: newKey() };
      const write = () => JSON.stringify({ install: state.install.id, deleteHash: hashOf(state.install.deleteKey), app, [queue]: batch });
      for (body = write(); Buffer.byteLength(body) > LIMITS.body && batch.length > 1; body = write()) batch = batch.slice(0, Math.ceil(batch.length / 2));
      state.waiting[queue] = state.waiting[queue].slice(batch.length);
    }
    return (state.sending[kind] = { id: randomUUID(), body });
  }

  async function post(path, body, timeoutMs = SEND_TIMEOUT_MS) {
    aborter = new AbortController();
    const timer = setTimer(() => aborter?.abort(), timeoutMs);
    timer?.unref?.();
    try {
      const response = await fetch(`${SHARING_URL}${path}`, {
        method: "POST", headers: { "content-type": "application/json" }, body, credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal: aborter.signal,
      });
      return response.status;
    } catch {
      return 0;
    } finally {
      clearTimer(timer);
      aborter = null;
    }
  }

  const on = kind => (kind === "note" ? notesOn() : usageOn());

  async function send(kind) {
    if (!on(kind)) return;
    const batch = nextBatch(kind);
    if (!batch) return;
    if (kind === "usage") state.lastUsageAt = now();
    // The state keeps the delete key and the log the contents; without both on disk, nothing may leave.
    if (!save()) return plan(kind, RETRY_MS);
    const sent = readLog();
    if (!sent.some(entry => entry.id === batch.id)) {
      try { writeLog([...sent, { id: batch.id, kind, at: now(), body: batch.body, arrived: false }]); } catch { return plan(kind, RETRY_MS); }
    }
    const status = await post(kind, batch.body);
    if (state.sending[kind]?.id !== batch.id) return;
    const arrived = status >= 200 && status < 300;
    if (arrived || status === 400 || status === 413) {
      state.sending[kind] = null;
      if (arrived) try { writeLog(readLog().map(entry => (entry.id === batch.id ? { ...entry, arrived } : entry))); } catch {}
      changed();
      if (kind === "usage" && state.waiting.events.length) planUsage();
      if (kind === "crash" && state.waiting.crashes.length) plan("crash", MINUTE);
      if (kind === "note" && state.waiting.notes.length) plan("note", USAGE_EVERY_MS);
      return;
    }
    plan(kind, RETRY_MS);
  }

  async function forget() {
    for (const owed of state.deletions) {
      const status = await post("forget", JSON.stringify(owed));
      if (status < 200 || status >= 300) return plan("forget", RETRY_MS);
      state.deletions = state.deletions.filter(entry => entry !== owed);
      changed();
    }
  }

  function run(kind) {
    return (chain = chain.then(() => (kind === "forget" ? forget() : send(kind))).catch(() => {}));
  }

  function clearTimers(...kinds) {
    for (const kind of kinds) { clearTimer(timers.get(kind)); timers.delete(kind); }
  }

  /** Drops what waits, stops a request under way, clears the list here and asks Corso to delete its copy until it has. */
  function erase({ usage, notes }) {
    const kinds = [...(usage ? ["usage", "crash"] : []), ...(notes ? ["note"] : [])];
    clearTimers(...kinds, "forget");
    for (const kind of kinds) state.sending[kind] = null;
    aborter?.abort();
    if (usage) {
      Object.assign(state.waiting, { events: [], crashes: [] });
      if (state.install) state.deletions.push({ install: state.install.id, deleteKey: state.install.deleteKey });
      state.install = null;
    }
    if (notes) {
      state.waiting.notes = [];
      if (state.noteKeys.length) state.deletions.push({ notes: state.noteKeys.map(({ id, deleteKey }) => ({ id, deleteKey })) });
      state.noteKeys = [];
    }
    try { writeLog(readLog().filter(entry => !kinds.includes(entry.kind))); } catch {}
    changed();
    if (allowed && started && state.deletions.length) void run("forget");
  }

  function chooseUsage(value) {
    const next = value === true;
    const before = usageOn();
    Object.assign(state, { usage: next, noticed: true });
    try { keepChoice(next); } catch {}
    if (!next) return erase({ usage: true, notes: false });
    changed();
    if (!before) { countLaunch(); active(); }
  }

  function chooseNotes(value) {
    const next = value === true;
    Object.assign(state, { notes: next, notesAsked: true });
    if (next) changed(); else erase({ usage: false, notes: true });
    try { onNotes(notesOn()); } catch {}
  }

  return {
    view,
    record,
    crash,
    active,
    chooseUsage,
    chooseNotes,
    notesOn,
    /** An older version's opt-out found in the page's own storage: it holds only while nothing was chosen here. */
    keepOptOut() { if (!state.noticed) chooseUsage(false); },
    /** The one question about session notes was shown; no answer means no. */
    notesAsked() { if (!state.notesAsked) { state.notesAsked = true; changed(); } },
    start() {
      if (started) return;
      started = true;
      state.noteKeys = state.noteKeys.filter(note => note.at > now() - NOTE_KEPT_DAYS * DAY);
      save();
      countLaunch();
      if (state.deletions.length) plan("forget", 5_000);
      if (state.sending.crash || state.waiting.crashes.length) plan("crash", CRASH_AFTER_MS);
      if (state.sending.usage || state.waiting.events.length) planUsage();
      if (state.sending.note || state.waiting.notes.length) plan("note", MINUTE);
    },
    updateSeen(version) {
      if (!usageOn() || typeof version !== "string" || state.updateSeen === version) return;
      state.updateSeen = version;
      record("update_seen", { to: version });
    },
    replyDone({ engine, result, reason, seconds }) {
      record("reply_done", { engine, result, ...(result === "ok" ? {} : { reason }), seconds });
      if (!allowed || result !== "ok" || state.notesAsked) return;
      const day = dayOf(now()), { count, days } = state.replies;
      state.replies = { count: Math.min(count + 1, ASK_AFTER.replies), days: days.includes(day) ? days : [...days, day].slice(0, ASK_AFTER.days) };
      changed();
    },
    note(written, names) {
      if (!notesOn()) return false;
      const note = shareableNote(written, names);
      if (!note || !countToday("notes", LIMITS.notesADay)) return false;
      const id = randomUUID(), deleteKey = newKey();
      state.noteKeys.push({ id, deleteKey, at: now() });
      // Security: its day only, since an exact time could match a note with this install's usage.
      state.waiting.notes = [...state.waiting.notes, { id, deleteHash: hashOf(deleteKey), at: `${new Date(now()).toISOString().slice(0, 10)}T00:00:00.000Z`, ...note }].slice(-LIMITS.notes);
      save();
      plan("note", USAGE_EVERY_MS);
      return true;
    },
    shared: () => readLog().reverse(),
    deleteAll: () => erase({ usage: true, notes: true }),
    /** The last try before the app closes; it never holds the app longer than QUIT_WAIT_MS. */
    async quit() {
      if (quitting) return;
      quitting = true;
      clearTimers(...timers.keys());
      if (!allowed || !started) return;
      const last = (async () => {
        if (state.deletions.length) await run("forget");
        await run("crash");
        await run("usage");
      })();
      await Promise.race([last, new Promise(done => setTimer(done, QUIT_WAIT_MS))]);
      aborter?.abort();
    },
  };
}
