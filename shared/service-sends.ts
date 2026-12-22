// What counts as a send through a service the person added: an MCP server of their own, such as AgentMail, Vapi or
// Zapier. A message, call, post, invitation, order or payment that a bot starts through one waits on the person's OK at
// every access level, like one through a connected app (outbound.ts). Its other changes follow the bot's approval level:
// such a server can be anything (files, a database, a design tool), and most of what it does reaches nobody.
// Told from the tool's name, then from its arguments where the name leaves it open. The person is asked once too often
// rather than surprised.
import { APP_READ_VERBS, CREATE_VERBS, PLAIN_READ_VERBS, SEND_VERBS, SENT_NOUNS, writesDraft } from "./outbound.ts";

/** A tool with one of these in its name sends, pays or signs. */
const SENDS: ReadonlySet<string> = new Set([...SEND_VERBS, "NOTIFY", "WITHDRAW", "WIRE", "DONATE", "FUNDS", "TOPUP"]);
/** Doing one of these to one of SENT reaches the person it is for. */
const STARTS: ReadonlySet<string> = new Set([
  ...CREATE_VERBS, "ACCEPT", "BOOK", "DECLINE", "ENROLL", "FINALIZE", "INITIATE", "LAUNCH", "LEAVE", "PLACE", "REQUEST", "SCHEDULE", "START", "SUBMIT",
]);
const SENT: ReadonlySet<string> = new Set([
  ...SENT_NOUNS, "APPOINTMENT", "BID", "CAMPAIGN", "DONATION", "ENVELOPE", "FAX", "INVITATION", "INVITEE", "LETTER", "MMS", "NEWSLETTER", "OFFER",
  "ORDER", "POSTCARD", "SEQUENCE", "SHOWING", "SIGNATURE", "SMS", "SUBSCRIPTION", "TOUR", "VOICEMAIL",
]);
/** Doing one of these to a person is a send as well (text_lead, call_number), and so is a tool named nothing else. */
const CONTACTS: ReadonlySet<string> = new Set(["CALL", "DM", "EMAIL", "MESSAGE", "SMS", "TEXT"]);
const PEOPLE: ReadonlySet<string> = new Set(["BUYER", "CLIENT", "CONTACT", "CUSTOMER", "LEAD", "MEMBER", "NUMBER", "PERSON", "PHONE", "RECIPIENT", "SELLER", "TEAM", "USER"]);
const READS: ReadonlySet<string> = new Set([...APP_READ_VERBS, "PREVIEW"]);
/** Agentcard's reads, which put the word for buying first. */
const NAMED_READS: ReadonlySet<string> = new Set(["BUY_CONNECT_STATUS", "BUY_LIST_MERCHANTS", "BUY_ORDER_HISTORY", "BUY_RETURN_STATUS", "BUY_TRACK_ORDER"]);
/** Telnyx reaches its whole API through this one tool, and its card in Plugins says every action asks. */
const ALWAYS_ASKS = "INVOKE_API_ENDPOINT";

/** Postiz drafts, schedules and publishes posts through this one tool: each post's type says which. */
const POSTS_BY_TYPE = "SCHEDULE_POST_TOOL";

/** A tool that runs whatever its arguments name (Zapier's execute_zapier_write_action, a hub's call_tool). */
const RUNS: ReadonlySet<string> = new Set(["CALL", "DISPATCH", "EXECUTE", "INVOKE", "PERFORM", "RUN", "TRIGGER", "USE"]);
const RUNNABLE: ReadonlySet<string> = new Set(["ACTION", "API", "AUTOMATION", "ENDPOINT", "FUNCTION", "METHOD", "OPERATION", "RECIPE", "REQUEST", "SCENARIO", "TOOL", "WORKFLOW", "ZAP"]);
/** The arguments that name it, and the ones that only carry its own arguments. */
const NAMES_WHAT_RUNS = /^(?:(?:action|endpoint|function|method|operation|recipe|scenario|tool|workflow|zap)(?:id|key|name|slug)?|name|slug)$/;
const FOR_WHAT_RUNS: ReadonlySet<string> = new Set(["args", "arguments", "body", "data", "input", "inputs", "parameters", "params", "payload"]);
const RUN_DEPTH = 3;

/** A tool that makes the web request its arguments describe: the request's method says whether it can send. */
const REQUESTS: ReadonlySet<string> = new Set(["API", "ENDPOINT", "HTTP", "REQUEST"]);
const READ_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const singular = (word: string) => (word.endsWith("IES") ? `${word.slice(0, -3)}Y` : word.length > 3 && /[^S]S$/.test(word) ? word.slice(0, -1) : word);

/** A tool's name as upper-case words, however its server spells it: send_message, sendMessage, send-message, SMSSend. */
function wordsOf(name: string): string[] {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z])([A-Z][a-z])/g, "$1_$2").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  // Named after an API's web requests (Notion's API-post-search): POST there is the request's method, not a post.
  return words[0] === "API" && words[1] === "POST" ? ["CREATE", ...words.slice(2)] : words;
}

/** The first word that does something reads (slack_get_post), and nothing is joined to it (search_and_reply). Past the
 * front a LIST or a VIEW may be what is sent to (mailing_list_send). */
function reads(words: readonly string[]): boolean {
  const changes = (word: string) => SENDS.has(word) || STARTS.has(word);
  if (words.some((word, index) => changes(word) && ["AND", "OR", "THEN"].includes(words[index - 1] ?? ""))) return false;
  const at = words.findIndex((word) => READS.has(word) || changes(word));
  return at >= 0 && READS.has(words[at]!) && (at === 0 || PLAIN_READ_VERBS.has(words[at]!) || !words.includes("SEND"));
}

/** Every post POSTS_BY_TYPE is given stays a draft in Postiz. */
const onlyDrafts = (args: unknown): boolean =>
  isRecord(args) && Array.isArray(args.socialPost) && args.socialPost.length > 0 && args.socialPost.every((post) => isRecord(post) && post.type === "draft");

/** What a tool that runs others is told to run. An entry of a list that names nothing counts as unknown. */
function toldToRun(args: unknown, depth = 0): string[] {
  if (depth > RUN_DEPTH) return [];
  if (Array.isArray(args)) return args.flatMap((one) => { const named = toldToRun(one, depth + 1); return named.length ? named : [""]; });
  if (!isRecord(args)) return [];
  return Object.entries(args).flatMap(([key, value]) => {
    const name = key.replace(/[^A-Za-z]/g, "").toLowerCase();
    if (NAMES_WHAT_RUNS.test(name) && typeof value === "string") return [value];
    return FOR_WHAT_RUNS.has(name) ? [] : toldToRun(value, depth + 1);
  });
}

/** Arguments that make a tool send although its name doesn't say so: AgentMail's create_draft takes sendAt, and a
 * calendar's create_event invites its attendees. */
function toldToSend(args: unknown, depth = 0): boolean {
  if (!isRecord(args)) return false;
  return Object.entries(args).some(([key, value]) => {
    if (/^(?:send(?!er|grid)|notify)/i.test(key)) return Boolean(value) && !(typeof value === "string" && /^(?:false|never|no|none|off)$/i.test(value.trim()));
    if (/^(?:attendees|guests|invitees)$/i.test(key)) return (JSON.stringify(value) ?? "").includes("@");
    return depth < 2 && toldToSend(value, depth + 1);
  });
}

/** Does this call, through a service the person added, send something to someone, move money or sign for the person?
 * `tool` is the name the service gave it. */
export function sendsThroughService(tool: string, args?: unknown): boolean {
  const words = wordsOf(tool);
  const name = words.join("_");
  if (name === ALWAYS_ASKS) return true;
  if (NAMED_READS.has(name) || reads(words) || (name === POSTS_BY_TYPE && onlyDrafts(args))) return false;
  const has = (set: ReadonlySet<string>) => words.some((word) => set.has(singular(word)));
  const method = isRecord(args) && typeof args.method === "string" ? args.method.trim().toUpperCase() : "";
  if (/^[A-Z]{3,7}$/.test(method) && has(REQUESTS)) return !READ_METHODS.has(method);
  if ((words.some((word) => RUNS.has(word)) && has(RUNNABLE)) || (words.includes("MAKE") && has(REQUESTS))) {
    const told = toldToRun(args);
    return !told.length || !told.every((one) => reads(wordsOf(one)));
  }
  if (toldToSend(args)) return true;
  if (writesDraft(words) || (words.includes("DRAFT") && !["SEND", "PUBLISH", "SUBMIT", "SCHEDULE", "POST", "SHARE", "FORWARD"].some((word) => words.includes(word)))) return false;
  if (CONTACTS.has(words[0] ?? "") && (words.length === 1 || PEOPLE.has(singular(words[1]!)))) return true;
  return words.some((word, index) => SENDS.has(word) || /^SEND(?:E?MAIL|MESSAGE|SMS|TEXT)S?$/.test(word)
    || (word === "TOP" && words[index + 1] === "UP") || (word === "SIGN" && !["IN", "UP", "OUT", "OFF", "ON"].includes(words[index + 1] ?? "")))
    || (words.some((word) => STARTS.has(word)) && has(SENT));
}

const DELETES: ReadonlySet<string> = new Set(["DELETE", "REMOVE", "TRASH", "PURGE", "ERASE", "WIPE", "DESTROY", "DISCARD", "DROP", "EMPTY", "CLEAR", "VOID", "CANCEL"]);

/** Does this call, through a service the person added, delete something? It asks only under a daily sending limit. */
export function deletesThroughService(tool: string, args?: unknown): boolean {
  const words = wordsOf(tool);
  if (words.some((word) => DELETES.has(singular(word)))) return !reads(words) || DELETES.has(words[0]!);
  const method = isRecord(args) && typeof args.method === "string" ? args.method.trim().toUpperCase() : "";
  if (method === "DELETE") return true;
  if (!words.some((word) => RUNS.has(word)) || !words.some((word) => RUNNABLE.has(singular(word)))) return false;
  return toldToRun(args).some((one) => wordsOf(one).some((word) => DELETES.has(singular(word))));
}

/** The calls Corso's pass-through asks the app about before the service hears of them; the app knows the bot's rule. */
export const asksTheAppFirst = (tool: string, args?: unknown): boolean => sendsThroughService(tool, args) || deletesThroughService(tool, args);
