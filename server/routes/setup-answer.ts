import { z } from "zod";

import { ANSWER_MAX_CHARS, isOnlineAi } from "../../shared/setup-answer.ts";
import { createAnswerWatch, saveAnswer, type AnswerHost } from "../setup-answers.ts";
import { thisMachine, type SetupMachine } from "../setup-import.ts";
import { PASS, type RouteHandler } from "./table.ts";

export const ANSWER_PATH = "/api/setup-import/answer";
export const ANSWER_WATCH_PATH = "/api/setup-import/answer/watch";
const LOCAL_ONLY = "Only the desktop app on the computer running Corso can bring in what another AI wrote.";
const bodySchema = z.object({
  text: z.string().min(1).max(ANSWER_MAX_CHARS),
  ai: z.string().nullable().optional(),
  keep: z.array(z.string().max(40)).min(1).max(400),
}).strict();

export interface SetupAnswerRouteDeps {
  /** As SetupImportRouteDeps.local: true only on the desktop app's own server. */
  local: boolean;
  host: AnswerHost;
  machine?: () => SetupMachine;
  now?: () => number;
}

/** POST /answer saves the ticked parts of an answer. /answer/watch: POST starts looking in Downloads, GET says what came,
 * DELETE stops. Only the owner's own loopback: what it hands out is personal (see mutatingPublicRoute). */
export function createSetupAnswerRoutes(deps: SetupAnswerRouteDeps): RouteHandler {
  const watch = createAnswerWatch(deps.machine ?? thisMachine, deps.now);
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== ANSWER_PATH && path !== ANSWER_WATCH_PATH) return PASS;
    const watched = path === ANSWER_WATCH_PATH;
    if (watched ? !["GET", "POST", "DELETE"].includes(method) : method !== "POST") return json(res, 405, { error: "method not allowed" });
    if (!deps.local || auth.kind !== "loopback" || auth.trust === "service") return json(res, 403, { error: LOCAL_ONLY });
    res.setHeader("Cache-Control", "no-store");
    // A page in a browser cannot send this type across origins.
    if (method === "POST" && !String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
      return json(res, 415, { error: "content-type must be application/json" });
    }
    if (watched) return json(res, 200, method === "POST" ? watch.start() : method === "DELETE" ? watch.stop() : watch.look());
    const parsed = bodySchema.safeParse(await readBody(req, 4 * ANSWER_MAX_CHARS));
    if (!parsed.success) return json(res, 400, { error: "Send the answer's text and the parts to keep." });
    const { text, ai, keep } = parsed.data;
    const saved = saveAnswer(deps.host, { text, ai: isOnlineAi(ai) ? ai : null, keep });
    return saved ? json(res, 200, saved) : json(res, 400, { error: "That text is not a Corso answer." });
  };
}
