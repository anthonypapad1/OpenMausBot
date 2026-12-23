// The first run makes the Desks its path gets (desks/path-desks.ts) once the Chief of Staff is in place, the way the
// gallery's Add would: each from the New bot defaults with the Desk's instructions, notes, skills and paused routines.
// One that fails (an AI account still settling refuses new bots for a moment) stops none of the others: it is tried again
// shortly, and after that each time the app opens (WelcomeGate).
import type { ReadyBot } from "@/lib/ready-bots";
import { readyBotTemplate } from "@/lib/ready-bots";
import { api, type Action, type Bot } from "@/state/store";
import { BotCreationDraft } from "./bot-creation-draft";
import { isBotLimitRefusal } from "./bot-limit";
import type { IntakeAnswers } from "./corso-intake";
import { createConfiguredBot } from "./create-configured-bot";
import { holdBotCount } from "./default-bot";
import { pathDesks } from "./desks/path-desks";
import { activeLocale, t } from "./i18n";
import { announceNewBot, startingTemplate, type BotDefaultsAnswer } from "./new-bot";
import { readDesksOwed, saveDesksOwed } from "./welcome-draft";

/** The waits before each try. */
const TRY_AFTER_MS = [0, 3_000, 12_000];
/** The runs that try for a Desk, this first one included, before the person is told it won't come. */
const MAX_RUNS = 3;

type Dispatch = (action: Action) => void;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function makeDesk(desk: ReadyBot, defaults: ReturnType<typeof startingTemplate>, dispatch: Dispatch, request: typeof api): Promise<string> {
  const draft = new BotCreationDraft(readyBotTemplate(defaults, desk), () => {}, request);
  // Auto on this computer needs the person's own OK, which a Desk made for them has not had.
  if (draft.bot.approvalMode === "auto" && draft.bot.computer === "local") draft.patch({ approvalMode: "ask" });
  try {
    const { bot, warnings, paused } = await createConfiguredBot(draft, request);
    announceNewBot(dispatch, bot, warnings, { preserveSelection: true, showThreads: false, source: "template", role: desk.id, paused });
    return bot.id;
  } finally {
    draft.dispose();
  }
}

let making = false;

interface MadeDesk { desk: string; id: string }
const inOrder = (desks: readonly ReadyBot[], made: readonly MadeDesk[]) => desks.flatMap((desk) => made.filter((one) => one.desk === desk.id).map((one) => one.id));

/** Makes `desks`, except those a bot here is already named after, one after another and without leaving the chat. A
 * plan's bot limit stops the rest quietly (its own popup explains). */
async function makeDesks(answers: IntakeAnswers, desks: readonly ReadyBot[], runs: number, dispatch: Dispatch, request: typeof api, wait: typeof pause): Promise<string[]> {
  const made: MadeDesk[] = [];
  if (making) return [];
  making = true;
  const counted = holdBotCount();
  const done = async (): Promise<string[]> => {
    // A new Desk joins the list at the top, so the first one made would end up last: put them back in the path's order.
    if (made.length > 1) await request("/api/bots/order", { method: "PUT", body: JSON.stringify({ botIds: inOrder(desks, made) }) }).catch(() => {});
    return made.map((one) => one.id);
  };
  let left = [...desks];
  let cause: unknown;
  const stillLeft = (next: ReadyBot[]) => { left = next; saveDesksOwed(left.length ? { answers, ids: left.map((desk) => desk.id), runs } : null); };
  stillLeft(left);
  try {
    for (const delay of TRY_AFTER_MS) {
      if (delay) await wait(delay);
      try {
        // Read each time: an answer lost on its way here may have left the Desk made.
        const { bots } = await request<{ bots: Array<Pick<Bot, "name">> }>("/api/bots?messages=0");
        const taken = new Set(bots.map((bot) => bot.name.trim().toLowerCase()));
        stillLeft(left.filter((desk) => !taken.has(desk.name.toLowerCase())));
        if (!left.length) return await done();
        const defaults = startingTemplate(await request<BotDefaultsAnswer>("/api/bot-defaults"), true);
        for (const desk of left) {
          try {
            made.push({ desk: desk.id, id: await makeDesk(desk, defaults, dispatch, request) });
            stillLeft(left.filter((one) => one !== desk));
          } catch (error) {
            if (isBotLimitRefusal(error)) { stillLeft([]); return await done(); }
            cause = error;
          }
        }
      } catch (error) {
        cause = error;
      }
      // Corso counts the bots that came; one still to come doesn't hold up its first words.
      counted();
      if (!left.length) return await done();
    }
    const names = new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format(left.map((desk) => desk.name));
    const error = cause instanceof Error ? cause.message : String(cause);
    const last = runs >= MAX_RUNS;
    if (last) saveDesksOwed(null);
    dispatch({ type: "error", message: t(last ? "moveIn.desks.failed" : "moveIn.desks.later", { names, error }) });
    return made.map((one) => one.id);
  } finally {
    making = false;
    counted();
  }
}

/** The first run's Desks for `answers`. */
export const createFirstRunDesks = (answers: IntakeAnswers, dispatch: Dispatch, request: typeof api = api, wait = pause): Promise<string[]> =>
  makeDesks(answers, pathDesks(answers), 1, dispatch, request, wait);

/** The Desks an earlier run left to make, if any. */
export async function finishFirstRunDesks(dispatch: Dispatch, request: typeof api = api, wait = pause): Promise<string[]> {
  const owed = readDesksOwed();
  return owed ? makeDesks(owed.answers, pathDesks(owed.answers).filter((desk) => owed.ids.includes(desk.id)), owed.runs + 1, dispatch, request, wait) : [];
}
