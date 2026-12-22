import { FIRST_JOB_IDS, PATH_FIRST_JOBS, pathOf, DEAL_VOLUMES, DETAILS, EMPTY_INTAKE, VOICE_IDS, WORK_PATHS, type DetailId, type FirstJobId, type IntakeAnswers } from "./corso-intake";
import { BEAT_ORDER, WELCOME_VERSION, type BeatId } from "./onboarding";

/** The first run in progress: the screen it is on, and the questions answered so far, so a reload resumes there. */
export interface WelcomeDraft {
  beat: BeatId;
  answers?: IntakeAnswers;
  job?: FirstJobId;
}

/** Kept in this browser beside the email gate (analytics). */
export const WELCOME_DRAFT_KEY = "omb.onboarding.welcomeDraft";

const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 20_000) : "");
const oneOf = <T extends string>(list: readonly T[], value: unknown): T | null => (list.includes(value as T) ? value as T : null);

function readAnswers(value: unknown): IntakeAnswers | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const saved = value as Record<string, unknown>;
  const details = saved.details && typeof saved.details === "object" ? Object.entries(saved.details)
    .filter((entry): entry is [DetailId, string] => Object.hasOwn(DETAILS, entry[0]) && typeof entry[1] === "string") : [];
  return { ...EMPTY_INTAKE, brokerage: text(saved.brokerage), market: text(saved.market), checklist: text(saved.checklist),
    volume: oneOf(DEAL_VOLUMES, saved.volume), voice: oneOf(VOICE_IDS, saved.voice), path: oneOf(WORK_PATHS, saved.path), details: Object.fromEntries(details) };
}

/** A draft from an earlier welcome (its steps, a typed name) is no draft of this one. */
export function readWelcomeDraft(): WelcomeDraft | null {
  try {
    const raw = localStorage.getItem(WELCOME_DRAFT_KEY);
    const draft = raw ? (JSON.parse(raw) as (Partial<WelcomeDraft> & { version?: unknown }) | null) : null;
    if (!draft || typeof draft !== "object" || draft.version !== WELCOME_VERSION) return null;
    if (!BEAT_ORDER.includes(draft.beat as BeatId)) return null;
    const answers = readAnswers(draft.answers);
    const job = oneOf(answers ? PATH_FIRST_JOBS[pathOf(answers)] : FIRST_JOB_IDS, draft.job);
    return { beat: draft.beat as BeatId, ...(answers ? { answers } : {}), ...(job ? { job } : {}) };
  } catch {
    return null;
  }
}

export function saveWelcomeDraft(draft: WelcomeDraft): void {
  try {
    localStorage.setItem(WELCOME_DRAFT_KEY, JSON.stringify({ version: WELCOME_VERSION, ...draft }));
  } catch {
  }
}

export function clearWelcomeDraft(): void {
  try {
    localStorage.removeItem(WELCOME_DRAFT_KEY);
  } catch {
  }
}

/** The first run's Desks still to make (first-run-desks.ts), by id, with the answers that picked them and how many runs
 * of the app have tried. Kept in this browser until each is made, so closing the app halfway leaves nobody without them. */
export interface DesksOwed { answers: IntakeAnswers; ids: string[]; runs: number }
const DESKS_OWED_KEY = "omb.onboarding.desksOwed";

export function readDesksOwed(): DesksOwed | null {
  try {
    const owed = JSON.parse(localStorage.getItem(DESKS_OWED_KEY) ?? "null") as Partial<DesksOwed> | null;
    const answers = readAnswers(owed?.answers);
    const ids = Array.isArray(owed?.ids) ? owed.ids.filter((id) => typeof id === "string") : [];
    return answers && ids.length ? { answers, ids, runs: Number(owed?.runs) || 0 } : null;
  } catch {
    return null;
  }
}

export function saveDesksOwed(owed: DesksOwed | null): void {
  try {
    if (owed) localStorage.setItem(DESKS_OWED_KEY, JSON.stringify(owed));
    else localStorage.removeItem(DESKS_OWED_KEY);
  } catch {
  }
}
